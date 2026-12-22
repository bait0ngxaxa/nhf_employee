import { Prisma, type ITTicket as PrismaITTicket } from "@prisma/client";

import type { ITAuthorizationContext } from "./authorization";
import {
    assertITCapabilityScope,
    assertITOperatorCommentAuthority,
} from "./operator-authority";
import { findITOperatorAudience } from "./operator-audience";
import type { ITTicketNotificationPayloadV1 } from "../domain/ticket-notification";
import { enqueueITTicketNotificationIntents } from "../infrastructure/notifications/outbox";
import { assertITActorCurrentWorkforce } from "./workforce";
import {
    ITTicketAlreadyAssignedError,
    ITTicketIdempotencyConflictError,
    ITTicketInputValidationError,
    ITTicketInvalidTransitionError,
    ITTicketMutationConflictError,
    ITTicketNotFoundError,
} from "./ticket-errors";
import {
    assignITTicketInputSchema,
    claimITTicketInputSchema,
    createITTicketInputSchema,
    setITTicketCategoryInputSchema,
    setITTicketPriorityInputSchema,
    transitionITTicketStatusInputSchema,
    triageITTicketInputSchema,
    type CreateITTicketInput,
} from "./ticket-schemas";
import type {
    CreateITTicketResult,
    ITCommandRequestMetadata,
    ITTicketMutationResult,
} from "./types";
import { createITTicketCommentAudit, createITTicketCreationAudit } from "./ticket-audit";
import {
    applyITTicketMutationFacts,
    prepareITTicketAssignment,
    prepareITTicketCategory,
    prepareITTicketPriority,
    prepareITTicketStatus,
    toITTicketRecord,
    type ITTicketMutationFact,
    type ITTicketMutationScope,
} from "./ticket-mutation-facts";
import { createITTicketRequestHash } from "../domain/ticket-idempotency";
import { getInitialITTicketPriority } from "../domain/ticket-priority";
import { isActiveWorkITTicketStatus } from "../domain/ticket-workflow";
import {
    deleteITTicketAttachmentFiles,
    writeITTicketAttachments,
} from "../infrastructure/attachments/storage";
import {
    prepareITTicketAttachments,
    type ITTicketAttachmentSource,
} from "../infrastructure/attachments/validation";
import type { StoredITTicketAttachment } from "../infrastructure/attachments/storage";
import { createITTicketAttachmentRows } from "../infrastructure/persistence/ticket-attachment-repository";
import {
    hasPrismaErrorCode,
    runSerializableTransaction,
} from "@/lib/db/transaction";
import { prisma } from "@/lib/db/prisma";
import { idempotencyKeySchema } from "@/lib/validations/idempotency";
import {
    createITTicketCreationIdempotency,
    createITTicketEvent,
    createITTicketRecord,
    findITTicketCreationReplay,
    findITTicketForMutation,
    type ITTicketPersistenceContext,
} from "../infrastructure/persistence/ticket-repository";
import {
    claimITTicketFirstResponse,
    createITTicketComment,
} from "../infrastructure/persistence/ticket-conversation-repository";

class ITTicketCreateIdempotencyRaceError extends Error {}

async function assertITTicketCreationAuthority(
    tx: Prisma.TransactionClient,
    context: ITAuthorizationContext,
) {
    const workforce = await assertITActorCurrentWorkforce(tx, context);
    await assertITCapabilityScope(tx, context, "it.ticket.create", "OWN");
    return workforce;
}

function parseCreateInput(input: unknown): CreateITTicketInput {
    const parsed = createITTicketInputSchema.safeParse(input);
    if (!parsed.success) throw new ITTicketInputValidationError();
    return parsed.data;
}

function parseInput<T>(
    schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
    input: unknown,
): T {
    const parsed = schema.safeParse(input);
    if (!parsed.success) throw new ITTicketInputValidationError();
    return parsed.data;
}

async function findReplay(
    persistenceContext: ITTicketPersistenceContext,
    requesterUserId: number,
    idempotencyKey: string,
    requestHash: string,
): Promise<CreateITTicketResult | null> {
    const existing = await findITTicketCreationReplay(
        persistenceContext,
        requesterUserId,
        idempotencyKey,
    );
    if (existing === null) return null;
    if (existing.requestHash !== requestHash) {
        throw new ITTicketIdempotencyConflictError();
    }
    return { ticket: toITTicketRecord(existing.ticket), replayed: true };
}

/** Creates an OPEN Ticket, its CREATED event, and its idempotency record atomically. */
export async function createITTicket(
    context: ITAuthorizationContext,
    input: unknown,
    options: {
        readonly idempotencyKey: string;
        readonly attachments?: readonly ITTicketAttachmentSource[];
        readonly requestMetadata?: ITCommandRequestMetadata;
    },
): Promise<CreateITTicketResult> {
    const canonicalInput = parseCreateInput(input);
    const parsedKey = idempotencyKeySchema.safeParse(options.idempotencyKey);
    if (!parsedKey.success) throw new ITTicketInputValidationError();
    const idempotencyKey = parsedKey.data;
    const requesterUserId = context.authorizationActor.userId;
    const attachmentSources = options.attachments ?? [];

    if (attachmentSources.length > 0) {
        await prisma.$transaction(async (tx) => {
            await assertITTicketCreationAuthority(tx, context);
        });
    }

    const preparedAttachments = await prepareITTicketAttachments(attachmentSources);
    const requestHash = createITTicketRequestHash({
        ...canonicalInput,
        attachments: preparedAttachments.map((attachment) => ({
            originalName: attachment.originalName,
            contentSha256: attachment.contentSha256,
        })),
    });

    if (preparedAttachments.length > 0) {
        const replay = await prisma.$transaction(async (tx) => {
            await assertITTicketCreationAuthority(tx, context);
            return findReplay(tx, requesterUserId, idempotencyKey, requestHash);
        });
        if (replay !== null) return replay;
    }

    let storedAttachments: StoredITTicketAttachment[] = [];
    let transactionCallbackCompleted = false;

    const createWithinTransaction = async (
        tx: Prisma.TransactionClient,
    ): Promise<CreateITTicketResult> => {
        const workforce = await assertITTicketCreationAuthority(tx, context);

        const replay = await findReplay(
            tx,
            requesterUserId,
            idempotencyKey,
            requestHash,
        );
        if (replay !== null) return replay;

        const occurredAt = new Date();
        const ticket = await createITTicketRecord(tx, {
            type: canonicalInput.type,
            priority: getInitialITTicketPriority(canonicalInput.type),
            triagedAt: null,
            triagedByUserId: null,
            title: canonicalInput.title,
            description: canonicalInput.description,
            status: "OPEN",
            requesterUserId,
            assignedToUserId: null,
            categoryId: null,
            requesterDepartmentId: workforce.departmentId,
            requesterDepartmentNameSnapshot: workforce.departmentName,
            version: 1,
            resolvedAt: null,
            createdAt: occurredAt,
            updatedAt: occurredAt,
        });

        const eventId = await createITTicketEvent(tx, {
            ticketId: ticket.id,
            actorUserId: requesterUserId,
            kind: "CREATED",
            occurredAt,
        });

        if (preparedAttachments.length > 0) {
            storedAttachments = await writeITTicketAttachments(ticket.id, preparedAttachments);
            if (storedAttachments.length !== preparedAttachments.length) {
                throw new Error("IT Ticket attachment storage returned an incomplete result");
            }
            await createITTicketAttachmentRows(tx, storedAttachments.map((attachment) => ({
                id: attachment.id,
                ticketId: ticket.id,
                commentId: null,
                uploaderUserId: requesterUserId,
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

        try {
            await createITTicketCreationIdempotency(tx, {
                requesterUserId,
                idempotencyKey,
                requestHash,
                ticketId: ticket.id,
                createdAt: occurredAt,
            });
        } catch (error) {
            if (hasPrismaErrorCode(error, "P2002")) {
                throw new ITTicketCreateIdempotencyRaceError();
            }
            throw error;
        }

        const operatorAudience = await findITOperatorAudience(tx);
        const notifications: ITTicketNotificationPayloadV1[] = operatorAudience
            .filter((operator) => operator.userId !== requesterUserId)
            .map((operator) => ({
                version: 1,
                event: "CREATED",
                ticketId: ticket.id,
                recipientUserId: operator.userId,
                audience: "OPERATOR_QUEUE",
                source: { kind: "EVENT", id: eventId },
            }));
        await enqueueITTicketNotificationIntents(tx, notifications);

        await createITTicketCreationAudit(
            tx,
            context,
            options.requestMetadata,
            toITTicketRecord(ticket),
            preparedAttachments.length,
        );

        return { ticket: toITTicketRecord(ticket), replayed: false };
    };

    try {
        if (preparedAttachments.length === 0) {
            return await runSerializableTransaction(createWithinTransaction);
        }

        return await prisma.$transaction(async (tx) => {
            const result = await createWithinTransaction(tx);
            transactionCallbackCompleted = true;
            return result;
        }, {
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
            maxWait: 10_000,
            timeout: 30_000,
        });
    } catch (error) {
        if (storedAttachments.length > 0) {
            if (transactionCallbackCompleted) {
                let committedRows: readonly { readonly storageKey: string }[] | null = null;
                try {
                    committedRows = await prisma.iTTicketAttachment.findMany({
                        where: {
                            storageKey: { in: storedAttachments.map((attachment) => attachment.storageKey) },
                        },
                        select: { storageKey: true },
                    });
                } catch {
                    console.error("Could not verify IT Ticket creation attachment commit");
                    throw error;
                }

                const committedKeys = new Set(committedRows.map((row) => row.storageKey));
                const uncommittedKeys = storedAttachments
                    .filter((attachment) => !committedKeys.has(attachment.storageKey))
                    .map((attachment) => attachment.storageKey);

                if (committedRows.length > 0) {
                    if (uncommittedKeys.length > 0) {
                        await deleteITTicketAttachmentFiles(uncommittedKeys);
                    }
                    if (uncommittedKeys.length === 0) {
                        const replay = await findReplay(
                            prisma,
                            requesterUserId,
                            idempotencyKey,
                            requestHash,
                        );
                        if (replay !== null) return replay;
                    }
                    throw error;
                }
            }
            await deleteITTicketAttachmentFiles(
                storedAttachments.map((attachment) => attachment.storageKey),
            );
        }

        const creationRace = error instanceof ITTicketCreateIdempotencyRaceError
            || hasPrismaErrorCode(error, "P2034");
        if (!creationRace) throw error;

        const replay = await findReplay(
            prisma,
            requesterUserId,
            idempotencyKey,
            requestHash,
        );
        if (replay !== null) return replay;
        throw new ITTicketMutationConflictError("CONCURRENT_WRITE");
    }
}

async function assertOperatorAuthority(
    tx: Prisma.TransactionClient,
    context: ITAuthorizationContext,
): Promise<void> {
    await assertITActorCurrentWorkforce(tx, context);
    await assertITCapabilityScope(
        tx,
        context,
        "it.ticket.manage",
        "ALL",
    );
}

async function runOperatorMutation<T>(
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
    try {
        return await runSerializableTransaction(callback);
    } catch (error) {
        if (hasPrismaErrorCode(error, "P2034")) {
            throw new ITTicketMutationConflictError("CONCURRENT_WRITE");
        }
        throw error;
    }
}

async function loadTicketAtVersion(
    tx: ITTicketPersistenceContext,
    ticketId: number,
    expectedVersion: number,
): Promise<PrismaITTicket> {
    const ticket = await findITTicketForMutation(tx, ticketId);
    if (ticket === null) throw new ITTicketNotFoundError();
    if (ticket.version !== expectedVersion) {
        throw new ITTicketMutationConflictError("STALE_VERSION");
    }
    return ticket;
}

/** Runs one operator command: authority, version-checked load, then its changed facts. */
async function runTicketFactsMutation(
    context: ITAuthorizationContext,
    command: { readonly ticketId: number; readonly expectedVersion: number },
    requestMetadata: ITCommandRequestMetadata | undefined,
    prepareFacts: (
        scope: ITTicketMutationScope,
    ) => Promise<readonly (ITTicketMutationFact | null)[]>,
    options: { readonly postsComment?: boolean } = {},
): Promise<ITTicketMutationResult> {
    return runOperatorMutation(async (tx) => {
        await assertOperatorAuthority(tx, context);
        if (options.postsComment) await assertITOperatorCommentAuthority(tx, context);
        const ticket = await loadTicketAtVersion(
            tx,
            command.ticketId,
            command.expectedVersion,
        );
        const scope: ITTicketMutationScope = {
            tx,
            context,
            requestMetadata,
            ticket,
            occurredAt: new Date(),
        };
        return applyITTicketMutationFacts(scope, await prepareFacts(scope));
    });
}

/** Stores the reason as an operator message while the Ticket still accepts comments. */
async function prepareITTicketCancellation(
    scope: ITTicketMutationScope,
    message: string,
): Promise<ITTicketMutationFact> {
    const { tx, context, requestMetadata, ticket, occurredAt } = scope;
    const cancellation = prepareITTicketStatus(scope, "CANCELLED");
    const comment = await createITTicketComment(tx, {
        ticketId: ticket.id,
        authorUserId: context.authorizationActor.userId,
        kind: "OPERATOR",
        body: message,
        createdAt: occurredAt,
    });
    await claimITTicketFirstResponse(tx, ticket.id, occurredAt);
    return {
        ...cancellation,
        audit: async (updated) => {
            await cancellation.audit(updated);
            await createITTicketCommentAudit(
                tx, context, requestMetadata, ticket.id, comment.id, "OPERATOR", 0,
            );
        },
    };
}

/**
 * Executes only an IT2-approved status transition under current manage authority.
 * Cancelling carries a message to the requester; waiting is only reachable by
 * posting a question through the operator comment command.
 */
export async function transitionITTicketStatus(
    context: ITAuthorizationContext,
    input: unknown,
    requestMetadata?: ITCommandRequestMetadata,
): Promise<ITTicketMutationResult> {
    const { message, targetStatus, ...command } =
        parseInput(transitionITTicketStatusInputSchema, input);
    return runTicketFactsMutation(context, command, requestMetadata, async (scope) => [
        message === undefined
            ? prepareITTicketStatus(scope, targetStatus)
            : await prepareITTicketCancellation(scope, message),
    ], { postsComment: message !== undefined });
}

/** Assigns, reassigns, or unassigns a Ticket with version protection. */
export async function assignITTicket(
    context: ITAuthorizationContext,
    input: unknown,
    requestMetadata?: ITCommandRequestMetadata,
): Promise<ITTicketMutationResult> {
    const command = parseInput(assignITTicketInputSchema, input);
    return runTicketFactsMutation(context, command, requestMetadata, async (scope) => [
        await prepareITTicketAssignment(scope, command.assigneeUserId),
    ]);
}

/** Sets or clears an active category with version protection and an event. */
export async function setITTicketCategory(
    context: ITAuthorizationContext,
    input: unknown,
    requestMetadata?: ITCommandRequestMetadata,
): Promise<ITTicketMutationResult> {
    const command = parseInput(setITTicketCategoryInputSchema, input);
    return runTicketFactsMutation(context, command, requestMetadata, async (scope) => [
        await prepareITTicketCategory(scope, command.categoryId),
    ]);
}

/** Reviews or changes priority with the existing operator transaction and Audit guarantees. */
export async function setITTicketPriority(
    context: ITAuthorizationContext,
    input: unknown,
    requestMetadata?: ITCommandRequestMetadata,
): Promise<ITTicketMutationResult> {
    const command = parseInput(setITTicketPriorityInputSchema, input);
    return runTicketFactsMutation(context, command, requestMetadata, async (scope) => [
        prepareITTicketPriority(scope, {
            priority: command.priority,
            reason: command.reason,
            assigneeUserId: scope.ticket.assignedToUserId,
        }),
    ]);
}

/** Assigns an unassigned active Ticket to the actor and starts it when it is still OPEN. */
export async function claimITTicket(
    context: ITAuthorizationContext,
    input: unknown,
    requestMetadata?: ITCommandRequestMetadata,
): Promise<ITTicketMutationResult> {
    const command = parseInput(claimITTicketInputSchema, input);
    return runTicketFactsMutation(context, command, requestMetadata, async (scope) => {
        const { ticket } = scope;
        if (!isActiveWorkITTicketStatus(ticket.status)) {
            throw new ITTicketInvalidTransitionError();
        }
        if (ticket.assignedToUserId !== null) throw new ITTicketAlreadyAssignedError();
        return [
            await prepareITTicketAssignment(scope, context.authorizationActor.userId),
            ticket.status === "OPEN" ? prepareITTicketStatus(scope, "IN_PROGRESS") : null,
        ];
    });
}

/** Saves priority, category, and assignee together; omitted fields stay unchanged. */
export async function triageITTicket(
    context: ITAuthorizationContext,
    input: unknown,
    requestMetadata?: ITCommandRequestMetadata,
): Promise<ITTicketMutationResult> {
    const { priority, reason, categoryId, assigneeUserId, ...command } =
        parseInput(triageITTicketInputSchema, input);
    return runTicketFactsMutation(context, command, requestMetadata, async (scope) => [
        priority === undefined ? null : prepareITTicketPriority(scope, {
            priority,
            reason,
            assigneeUserId: assigneeUserId === undefined
                ? scope.ticket.assignedToUserId
                : assigneeUserId,
        }),
        categoryId === undefined ? null : await prepareITTicketCategory(scope, categoryId),
        assigneeUserId === undefined
            ? null
            : await prepareITTicketAssignment(scope, assigneeUserId),
    ]);
}
