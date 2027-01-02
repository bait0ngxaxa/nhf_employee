import { ITTicketCommentKind, type ITTicketStatus, type Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { runSerializableTransaction, hasPrismaErrorCode } from "@/lib/db/transaction";
import { getUserDisplayName } from "@/shared/identity/display";
import { idempotencyKeySchema } from "@/lib/validations/idempotency";

import {
    ITCapabilityDeniedError,
    resolveITCapabilityInTransaction,
    type ITAuthorizationContext,
} from "./authorization";
import { assertITCapabilityScope, assertITOperatorCommentAuthority } from "./operator-authority";
import { assertITActorCurrentWorkforce } from "./workforce";
import { findITOperatorAudience } from "./operator-audience";
import type { ITTicketNotificationPayloadV1 } from "../domain/ticket-notification";
import { enqueueITTicketNotificationIntents } from "../infrastructure/notifications/outbox";
import {
    ITTicketIdempotencyConflictError,
    ITTicketInputValidationError,
    ITTicketInvalidTransitionError,
    ITTicketMutationConflictError,
    ITTicketNotCommentableError,
    ITTicketNotFoundError,
} from "./ticket-errors";
import {
    createITOperatorTicketCommentInputSchema,
    createITTicketCommentInputSchema,
} from "./ticket-schemas";
import { applyITTicketMutationFacts, prepareITTicketStatus } from "./ticket-mutation-facts";
import {
    createITTicketCommentRequestHash,
    getITTicketStatusAfterComment,
    isITTicketCommentableStatus,
} from "../domain/ticket-conversation";
import { resolveITTicketOperatorAudience } from "../domain/ticket-assignee";
import { isAllowedITTicketTransition } from "../domain/ticket-workflow";
import {
    ITTicketAttachmentValidationError,
    prepareITTicketAttachments,
    type ITTicketAttachmentSource,
} from "../infrastructure/attachments/validation";
import {
    deleteITTicketAttachmentFiles,
    writeITTicketAttachments,
} from "../infrastructure/attachments/storage";
import {
    claimITTicketFirstResponse,
    createITTicketComment,
    createITTicketCommentIdempotency,
    findITTicketCommentById,
    findITTicketCommentReplay,
    findOperatorITTicketReadState,
    findRequesterITTicketReadState,
    type ITTicketCommentRecord,
    type ITTicketReadState,
    type ITTicketConversationPersistenceContext,
} from "../infrastructure/persistence/ticket-conversation-repository";
import { createITTicketAttachmentRows } from "../infrastructure/persistence/ticket-attachment-repository";
import { findITTicketForMutation } from "../infrastructure/persistence/ticket-repository";
import type { ITTicketCommentSubmission } from "../contracts";
import type { ITCommandRequestMetadata } from "./types";
import { createITTicketCommentAudit } from "./ticket-audit";

interface PostCommentOptions {
    readonly idempotencyKey: string;
    readonly attachments?: readonly ITTicketAttachmentSource[];
    readonly requestMetadata?: ITCommandRequestMetadata;
}

type ITTicketCommentSide = typeof ITTicketCommentKind[keyof typeof ITTicketCommentKind];

class ITTicketCommentIdempotencyRaceError extends Error {}

function toSubmission(
    comment: ITTicketCommentRecord,
    replayed: boolean,
): ITTicketCommentSubmission {
    return {
        comment: {
            id: comment.id,
            createdAt: comment.createdAt.toISOString(),
            authorDisplayName: getUserDisplayName(comment.author, "ไม่ระบุชื่อ"),
            authorSide: comment.kind,
            body: comment.body,
            attachments: comment.attachments.map((attachment) => {
                if (attachment.contentType !== "image/webp") {
                    throw new Error("Invalid IT Ticket attachment content type");
                }
                return {
                    id: attachment.id,
                    originalName: attachment.originalName,
                    contentType: "image/webp" as const,
                    sizeBytes: attachment.sizeBytes,
                    width: attachment.width,
                    height: attachment.height,
                    position: attachment.position,
                };
            }),
        },
        replayed,
    };
}

async function assertCommentAuthority(
    tx: Prisma.TransactionClient,
    context: ITAuthorizationContext,
    side: ITTicketCommentSide,
    waitForRequester: boolean,
): Promise<void> {
    if (side === ITTicketCommentKind.OPERATOR) {
        await assertITOperatorCommentAuthority(tx, context);
        if (waitForRequester) {
            await assertITCapabilityScope(tx, context, "it.ticket.manage", "ALL");
        }
        return;
    }

    const comment = await resolveITCapabilityInTransaction(
        context,
        "it.ticket.comment",
        tx,
    );
    if (!comment.scopes.includes("OWN") && !comment.scopes.includes("ALL")) {
        throw new ITCapabilityDeniedError(
            "it.ticket.comment",
            comment.decision.reason ?? "NO_APPLICABLE_GRANT",
        );
    }
}

function assertITTicketAcceptsComment(
    status: ITTicketStatus,
    waitForRequester: boolean,
    reopen: boolean,
): void {
    if (reopen) {
        // The transition table also allows IN_PROGRESS from OPEN and WAITING_REQUESTER.
        if (status !== "RESOLVED") throw new ITTicketInvalidTransitionError();
        return;
    }
    if (waitForRequester && !isAllowedITTicketTransition(status, "WAITING_REQUESTER")) {
        throw new ITTicketInvalidTransitionError();
    }
    if (!isITTicketCommentableStatus(status)) throw new ITTicketNotCommentableError();
}

/**
 * Moves the Ticket with the comment just posted: to WAITING_REQUESTER with an
 * operator's question, or back to IN_PROGRESS with the requester's answer or
 * reopen message. There is no client version: the status read in this Serializable transaction is the
 * precondition, so an unrelated concurrent edit does not reject the comment.
 * The actor needs no manage authority of its own here; the caller decides which
 * target a comment may have.
 */
async function moveITTicketWithComment(
    tx: Prisma.TransactionClient,
    context: ITAuthorizationContext,
    requestMetadata: ITCommandRequestMetadata | undefined,
    ticketId: number,
    targetStatus: ITTicketStatus,
    occurredAt: Date,
): Promise<void> {
    const ticket = await findITTicketForMutation(tx, ticketId);
    if (ticket === null) throw new ITTicketNotFoundError();
    const scope = { tx, context, requestMetadata, ticket, occurredAt };
    await applyITTicketMutationFacts(scope, [prepareITTicketStatus(scope, targetStatus)]);
}

async function findConversationTicket(
    tx: ITTicketConversationPersistenceContext,
    ticketId: number,
    requesterUserId: number,
    side: ITTicketCommentSide,
) {
    const ticket = side === ITTicketCommentKind.REQUESTER
        ? await findRequesterITTicketReadState(tx, ticketId, requesterUserId)
        : await findOperatorITTicketReadState(tx, ticketId);
    if (ticket === null) throw new ITTicketNotFoundError();
    return ticket;
}

async function readReplay(
    tx: Prisma.TransactionClient,
    context: ITAuthorizationContext,
    ticketId: number,
    side: ITTicketCommentSide,
    idempotencyKey: string,
    requestHash: string,
    waitForRequester: boolean,
): Promise<ITTicketCommentSubmission | null> {
    await assertITActorCurrentWorkforce(tx, context);
    await assertCommentAuthority(tx, context, side, waitForRequester);
    await findConversationTicket(
        tx,
        ticketId,
        context.authorizationActor.userId,
        side,
    );

    const existing = await findITTicketCommentReplay(
        tx,
        context.authorizationActor.userId,
        idempotencyKey,
    );
    if (existing === null) return null;
    if (existing.requestHash !== requestHash) {
        throw new ITTicketIdempotencyConflictError();
    }
    return toSubmission(existing.comment, true);
}

interface CommentNotificationRecipient {
    readonly userId: number;
    readonly audience: "REQUESTER" | "ASSIGNEE" | "OPERATOR_QUEUE";
}

/** A requester's message reaches whoever can work on it now, not only the stored assignee. */
async function findRequesterCommentRecipients(
    tx: Prisma.TransactionClient,
    assignedToUserId: number | null,
): Promise<readonly CommentNotificationRecipient[]> {
    const operatorUserIds = (await findITOperatorAudience(tx)).map(({ userId }) => userId);
    const audience = resolveITTicketOperatorAudience(assignedToUserId, new Set(operatorUserIds));
    return operatorUserIds
        .filter((userId) => audience === "OPERATOR_QUEUE" || userId === assignedToUserId)
        .map((userId) => ({ userId, audience }));
}

async function enqueueCommentNotificationIntents(
    tx: Prisma.TransactionClient,
    ticket: ITTicketReadState,
    commentId: string,
    authorUserId: number,
    side: ITTicketCommentSide,
): Promise<void> {
    const audience: readonly CommentNotificationRecipient[] = side === ITTicketCommentKind.OPERATOR
        ? [{ userId: ticket.requesterUserId, audience: "REQUESTER" }]
        : await findRequesterCommentRecipients(tx, ticket.assignedToUserId);
    const recipients = audience.filter(({ userId }) => userId !== authorUserId);

    const event = side === ITTicketCommentKind.OPERATOR
        ? "OPERATOR_COMMENTED"
        : "REQUESTER_COMMENTED";
    const payloads: ITTicketNotificationPayloadV1[] = recipients.map(
        (recipient) => ({
            version: 1,
            event,
            ticketId: ticket.id,
            recipientUserId: recipient.userId,
            audience: recipient.audience,
            source: { kind: "COMMENT", id: commentId },
        }),
    );
    await enqueueITTicketNotificationIntents(tx, payloads);
}

async function postITTicketComment(
    context: ITAuthorizationContext,
    input: unknown,
    options: PostCommentOptions,
    side: ITTicketCommentSide,
): Promise<ITTicketCommentSubmission> {
    const parsedInput = (side === ITTicketCommentKind.OPERATOR
        ? createITOperatorTicketCommentInputSchema
        : createITTicketCommentInputSchema).safeParse(input);
    if (!parsedInput.success) throw new ITTicketInputValidationError();
    const parsedKey = idempotencyKeySchema.safeParse(options.idempotencyKey);
    if (!parsedKey.success) throw new ITTicketInputValidationError();

    const { ticketId, body } = parsedInput.data;
    const waitForRequester = "waitForRequester" in parsedInput.data
        && parsedInput.data.waitForRequester === true;
    const reopen = "reopen" in parsedInput.data && parsedInput.data.reopen === true;
    const idempotencyKey = parsedKey.data;
    const authorUserId = context.authorizationActor.userId;
    const preparedAttachments = await prepareITTicketAttachments(options.attachments ?? []);
    const requestHash = createITTicketCommentRequestHash({
        ticketId,
        authorSide: side,
        body,
        attachments: preparedAttachments.map((attachment) => ({
            originalName: attachment.originalName,
            contentSha256: attachment.contentSha256,
        })),
        waitForRequester,
        reopen,
    });

    if (preparedAttachments.length > 0) {
        const replay = await prisma.$transaction(async (tx) => {
            await assertITActorCurrentWorkforce(tx, context);
            await assertCommentAuthority(tx, context, side, waitForRequester);
            const ticket = await findConversationTicket(
                tx,
                ticketId,
                authorUserId,
                side,
            );
            const existing = await findITTicketCommentReplay(
                tx,
                authorUserId,
                idempotencyKey,
            );
            if (existing !== null) {
                if (existing.requestHash !== requestHash) {
                    throw new ITTicketIdempotencyConflictError();
                }
                return toSubmission(existing.comment, true);
            }
            assertITTicketAcceptsComment(ticket.status, waitForRequester, reopen);
            return null;
        });
        if (replay !== null) return replay;
    }

    const storedAttachments = preparedAttachments.length === 0
        ? []
        : await writeITTicketAttachments(ticketId, preparedAttachments);

    try {
        const result = await runSerializableTransaction(async (tx) => {
            await assertITActorCurrentWorkforce(tx, context);
            await assertCommentAuthority(tx, context, side, waitForRequester);
            const ticket = await findConversationTicket(
                tx,
                ticketId,
                authorUserId,
                side,
            );

            const existing = await findITTicketCommentReplay(
                tx,
                authorUserId,
                idempotencyKey,
            );
            if (existing !== null) {
                if (existing.requestHash !== requestHash) {
                    throw new ITTicketIdempotencyConflictError();
                }
                return toSubmission(existing.comment, true);
            }

            assertITTicketAcceptsComment(ticket.status, waitForRequester, reopen);

            const comment = await createITTicketComment(tx, {
                ticketId,
                authorUserId,
                kind: side,
                body,
            });

            if (storedAttachments.length > 0) {
                await createITTicketAttachmentRows(tx, storedAttachments.map((attachment) => ({
                    id: attachment.id,
                    ticketId,
                    commentId: comment.id,
                    uploaderUserId: authorUserId,
                    position: attachment.position,
                    storageKey: attachment.storageKey,
                    originalName: attachment.originalName,
                    contentType: attachment.contentType,
                    contentSha256: attachment.contentSha256,
                    sizeBytes: attachment.sizeBytes,
                    width: attachment.width,
                    height: attachment.height,
                })));
            }
            const persistedComment = storedAttachments.length === 0
                ? comment
                : await findITTicketCommentById(tx, comment.id);

            if (side === ITTicketCommentKind.OPERATOR) {
                await claimITTicketFirstResponse(tx, ticketId, comment.createdAt);
            }

            try {
                await createITTicketCommentIdempotency(tx, {
                    authorUserId,
                    idempotencyKey,
                    requestHash,
                    commentId: comment.id,
                });
            } catch (error) {
                if (hasPrismaErrorCode(error, "P2002")) {
                    throw new ITTicketCommentIdempotencyRaceError();
                }
                throw error;
            }

            const targetStatus = getITTicketStatusAfterComment({
                authorSide: side,
                status: ticket.status,
                waitForRequester,
                reopen,
            });
            if (targetStatus !== null) {
                await moveITTicketWithComment(
                    tx,
                    context,
                    options.requestMetadata,
                    ticketId,
                    targetStatus,
                    comment.createdAt,
                );
            }
            // Waiting sends its own notification, so the question is not announced twice.
            if (!waitForRequester) {
                await enqueueCommentNotificationIntents(
                    tx,
                    ticket,
                    comment.id,
                    authorUserId,
                    side,
                );
            }
            await createITTicketCommentAudit(
                tx,
                context,
                options.requestMetadata,
                ticketId,
                comment.id,
                side,
                storedAttachments.length,
            );

            return toSubmission(persistedComment, false);
        });
        if (result.replayed && storedAttachments.length > 0) {
            await deleteITTicketAttachmentFiles(
                storedAttachments.map((attachment) => attachment.storageKey),
            );
        }
        return result;
    } catch (error) {
        if (storedAttachments.length > 0) {
            await deleteITTicketAttachmentFiles(
                storedAttachments.map((attachment) => attachment.storageKey),
            );
        }
        const idempotencyRace = error instanceof ITTicketCommentIdempotencyRaceError;
        const serializationRace = hasPrismaErrorCode(error, "P2034");
        if (!idempotencyRace && !serializationRace) throw error;

        const replay = await prisma.$transaction((tx) => readReplay(
            tx,
            context,
            ticketId,
            side,
            idempotencyKey,
            requestHash,
            waitForRequester,
        ));
        if (replay !== null) return replay;
        if (idempotencyRace) throw new ITTicketIdempotencyConflictError();
        throw new ITTicketMutationConflictError("CONCURRENT_WRITE");
    }
}

/**
 * Requester entry point always enforces requester ownership, even with comment
 * ALL. A reply also resumes a Ticket that waits for the requester, and `reopen`
 * returns a resolved one to work; both are server rules, not workflow authority
 * of the requester.
 */
export function postITRequesterTicketComment(
    context: ITAuthorizationContext,
    input: unknown,
    options: PostCommentOptions,
): Promise<ITTicketCommentSubmission> {
    return postITTicketComment(context, input, options, ITTicketCommentKind.REQUESTER);
}

/**
 * Operator entry point independently requires read ALL and comment ALL, plus
 * manage ALL when `waitForRequester` also moves the Ticket to WAITING_REQUESTER.
 */
export function postITOperatorTicketComment(
    context: ITAuthorizationContext,
    input: unknown,
    options: PostCommentOptions,
): Promise<ITTicketCommentSubmission> {
    return postITTicketComment(context, input, options, ITTicketCommentKind.OPERATOR);
}

export { ITTicketAttachmentValidationError };
