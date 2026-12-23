import type { Prisma, ITTicket as PrismaITTicket, ITTicketPriority, ITTicketStatus } from "@prisma/client";

import type { ITAuthorizationContext } from "./authorization";
import { findITOperatorAudience } from "./operator-audience";
import {
    createITTicketAssignmentAudit,
    createITTicketCategoryAudit,
    createITTicketPriorityAudit,
    createITTicketStatusAudit,
} from "./ticket-audit";
import {
    ITTicketAssigneeNotEligibleError,
    ITTicketAssignmentTerminalError,
    ITTicketCategoryInactiveError,
    ITTicketCategoryNotFoundError,
    ITTicketInputValidationError,
    ITTicketInvalidTransitionError,
    ITTicketMutationConflictError,
    ITTicketNotFoundError,
    ITTicketPriorityTerminalError,
} from "./ticket-errors";
import type {
    ITCommandRequestMetadata,
    ITTicketMutationResult,
    ITTicketRecord,
} from "./types";
import type { ITTicketNotificationPayloadV1 } from "../domain/ticket-notification";
import {
    isITTicketPriorityEscalation,
    isITTicketPriorityEscalationAlertableStatus,
    selectITTicketPriorityEscalationRecipients,
} from "../domain/ticket-priority";
import { isAllowedITTicketTransition, isTerminalITTicketStatus } from "../domain/ticket-workflow";
import { enqueueITTicketNotificationIntents } from "../infrastructure/notifications/outbox";
import {
    createITTicketEvent,
    findITTicketCategoryState,
    findITTicketForMutation,
    updateITTicketIfVersionMatches,
    type ITTicketPersistenceContext,
} from "../infrastructure/persistence/ticket-repository";

/** What one Ticket command works on inside its transaction. */
export interface ITTicketMutationScope {
    readonly tx: Prisma.TransactionClient;
    readonly context: ITAuthorizationContext;
    readonly requestMetadata: ITCommandRequestMetadata | undefined;
    /** The Ticket as loaded in this transaction; its version guards the update. */
    readonly ticket: PrismaITTicket;
    readonly occurredAt: Date;
}

interface ITTicketMutationEvent {
    readonly event: Omit<
        Prisma.ITTicketEventUncheckedCreateInput,
        "ticketId" | "actorUserId" | "occurredAt"
    >;
    /** Enqueues notifications for the stored event; returns the inserted intent count. */
    readonly afterEvent?: (eventId: number) => Promise<number>;
}

/** One changed fact: its Ticket fields, its event, and its Audit record. */
export interface ITTicketMutationFact extends ITTicketMutationEvent {
    readonly update: Prisma.ITTicketUncheckedUpdateManyInput;
    readonly audit: (updated: ITTicketRecord) => Promise<void>;
}

export function toITTicketRecord(ticket: PrismaITTicket): ITTicketRecord {
    return Object.freeze({
        id: ticket.id,
        type: ticket.type,
        priority: ticket.priority,
        triagedAt: ticket.triagedAt,
        triagedByUserId: ticket.triagedByUserId,
        title: ticket.title,
        description: ticket.description,
        status: ticket.status,
        requesterUserId: ticket.requesterUserId,
        assignedToUserId: ticket.assignedToUserId,
        categoryId: ticket.categoryId,
        requesterDepartmentId: ticket.requesterDepartmentId,
        requesterDepartmentNameSnapshot:
            ticket.requesterDepartmentNameSnapshot,
        version: ticket.version,
        resolvedAt: ticket.resolvedAt,
        createdAt: ticket.createdAt,
        updatedAt: ticket.updatedAt,
    });
}

/**
 * Writes ordered events behind one version-checked Ticket update. Commands pass
 * their own actor; only automatic closure passes null, which records the system.
 */
export async function saveMutationAndEvent(
    tx: ITTicketPersistenceContext,
    ticket: PrismaITTicket,
    actorUserId: number | null,
    occurredAt: Date,
    update: Prisma.ITTicketUncheckedUpdateManyInput,
    events: readonly ITTicketMutationEvent[],
): Promise<ITTicketMutationResult> {
    const updated = await updateITTicketIfVersionMatches(
        tx,
        ticket.id,
        ticket.version,
        { ...update, updatedAt: occurredAt, version: { increment: 1 } },
    );
    if (!updated) throw new ITTicketMutationConflictError("CONCURRENT_WRITE");

    let enqueuedIntentCount = 0;
    for (const { event, afterEvent } of events) {
        const eventId = await createITTicketEvent(tx, {
            ...event,
            ticketId: ticket.id,
            actorUserId,
            occurredAt,
        });
        if (afterEvent) enqueuedIntentCount += await afterEvent(eventId);
    }
    const updatedTicket = await findITTicketForMutation(tx, ticket.id);
    if (updatedTicket === null) throw new ITTicketNotFoundError();

    return {
        ticket: toITTicketRecord(updatedTicket),
        changed: true,
        notificationIntentsEnqueued: enqueuedIntentCount > 0,
    };
}

/** Commits the changed facts as one version step; no facts means nothing is written. */
export async function applyITTicketMutationFacts(
    scope: ITTicketMutationScope,
    facts: readonly (ITTicketMutationFact | null)[],
): Promise<ITTicketMutationResult> {
    const changed = facts.filter((fact): fact is ITTicketMutationFact => fact !== null);
    if (changed.length === 0) {
        return { ticket: toITTicketRecord(scope.ticket), changed: false };
    }

    const result = await saveMutationAndEvent(
        scope.tx,
        scope.ticket,
        scope.context.authorizationActor.userId,
        scope.occurredAt,
        Object.assign({}, ...changed.map((fact) => fact.update)),
        changed,
    );
    for (const fact of changed) await fact.audit(result.ticket);
    return result;
}

/** Applies an approved transition; requester-facing outcomes notify the requester. */
export function prepareITTicketStatus(
    { tx, context, requestMetadata, ticket, occurredAt }: ITTicketMutationScope,
    targetStatus: ITTicketStatus,
): ITTicketMutationFact {
    if (!isAllowedITTicketTransition(ticket.status, targetStatus)) {
        throw new ITTicketInvalidTransitionError();
    }

    const requesterEvent = ticket.requesterUserId !== context.authorizationActor.userId
        && (targetStatus === "WAITING_REQUESTER"
            || targetStatus === "RESOLVED"
            || targetStatus === "CANCELLED")
        ? targetStatus
        : null;
    return {
        update: {
            status: targetStatus,
            ...(targetStatus === "RESOLVED"
                ? { resolvedAt: occurredAt }
                : ticket.status === "RESOLVED" && targetStatus === "IN_PROGRESS"
                    ? { resolvedAt: null }
                    : {}),
        },
        event: {
            kind: "STATUS_CHANGED",
            fromStatus: ticket.status,
            toStatus: targetStatus,
        },
        afterEvent: requesterEvent === null
            ? undefined
            : (eventId) => enqueueITTicketNotificationIntents(tx, [{
                version: 1,
                event: requesterEvent,
                ticketId: ticket.id,
                recipientUserId: ticket.requesterUserId,
                audience: "REQUESTER",
                source: { kind: "EVENT", id: eventId },
            }]),
        audit: (updated) => createITTicketStatusAudit(
            tx,
            context,
            requestMetadata,
            ticket,
            updated,
        ),
    };
}

async function assertEligibleAssignee(
    tx: Prisma.TransactionClient,
    assigneeUserId: number,
): Promise<void> {
    const eligible = (await findITOperatorAudience(tx)).some(
        (operator) => operator.userId === assigneeUserId,
    );
    if (!eligible) throw new ITTicketAssigneeNotEligibleError();
}

export async function prepareITTicketAssignment(
    { tx, context, requestMetadata, ticket }: ITTicketMutationScope,
    assigneeUserId: number | null,
): Promise<ITTicketMutationFact | null> {
    if (ticket.assignedToUserId === assigneeUserId) return null;
    if (isTerminalITTicketStatus(ticket.status)) {
        throw new ITTicketAssignmentTerminalError();
    }
    if (assigneeUserId !== null) await assertEligibleAssignee(tx, assigneeUserId);

    const notifyNewAssignee = assigneeUserId !== null
        && assigneeUserId !== context.authorizationActor.userId;
    return {
        update: { assignedToUserId: assigneeUserId },
        event: {
            kind: assigneeUserId === null ? "UNASSIGNED" : "ASSIGNED",
            fromAssigneeUserId: ticket.assignedToUserId,
            toAssigneeUserId: assigneeUserId,
        },
        afterEvent: notifyNewAssignee
            ? (eventId) => enqueueITTicketNotificationIntents(tx, [{
                version: 1,
                event: "ASSIGNED",
                ticketId: ticket.id,
                recipientUserId: assigneeUserId,
                audience: "ASSIGNEE",
                source: { kind: "EVENT", id: eventId },
            }])
            : undefined,
        audit: (updated) => createITTicketAssignmentAudit(
            tx,
            context,
            requestMetadata,
            ticket.id,
            ticket.assignedToUserId,
            updated.assignedToUserId,
        ),
    };
}

export async function prepareITTicketCategory(
    { tx, context, requestMetadata, ticket }: ITTicketMutationScope,
    categoryId: number | null,
): Promise<ITTicketMutationFact | null> {
    if (ticket.categoryId === categoryId) return null;
    if (categoryId !== null) {
        const category = await findITTicketCategoryState(tx, categoryId);
        if (category === null) throw new ITTicketCategoryNotFoundError();
        if (!category.isActive) throw new ITTicketCategoryInactiveError();
    }

    return {
        update: { categoryId },
        event: {
            kind: "CATEGORY_CHANGED",
            fromCategoryId: ticket.categoryId,
            toCategoryId: categoryId,
        },
        audit: (updated) => createITTicketCategoryAudit(
            tx,
            context,
            requestMetadata,
            ticket.id,
            ticket.categoryId,
            updated.categoryId,
        ),
    };
}

async function enqueuePriorityEscalation(
    { tx, context, ticket }: ITTicketMutationScope,
    priority: "P0" | "P1",
    assigneeUserId: number | null,
    eventId: number,
): Promise<number> {
    const newAssigneeUserId = assigneeUserId === ticket.assignedToUserId
        ? null
        : assigneeUserId;
    const operatorAudience = await findITOperatorAudience(tx);
    const selection = selectITTicketPriorityEscalationRecipients({
        priority,
        assignedToUserId: assigneeUserId,
        actorUserId: context.authorizationActor.userId,
        eligibleOperatorUserIds: operatorAudience.map((operator) => operator.userId),
        newAssigneeUserId,
    });
    if (selection.recipientUserIds.length === 0) {
        const alertedByAssignment = selection.audience === "ASSIGNEE"
            && newAssigneeUserId !== null
            && newAssigneeUserId !== context.authorizationActor.userId;
        if (alertedByAssignment) return 0;
        // Valid outcome; the Ticket change still commits. Identifiers only.
        console.warn("IT Ticket priority escalation has no eligible recipient", {
            ticketId: ticket.id,
            priority,
            audience: selection.audience,
        });
        return 0;
    }
    const notifications: ITTicketNotificationPayloadV1[] =
        selection.recipientUserIds.map((recipientUserId) => ({
            version: 1,
            event: "PRIORITY_ESCALATED",
            priority,
            ticketId: ticket.id,
            recipientUserId,
            audience: selection.audience,
            source: { kind: "EVENT", id: eventId },
        }));
    return enqueueITTicketNotificationIntents(tx, notifications);
}

/** `assigneeUserId` is the assignee once this save commits; it selects P1 recipients. */
export function prepareITTicketPriority(
    scope: ITTicketMutationScope,
    input: {
        readonly priority: ITTicketPriority;
        readonly reason: string | undefined;
        readonly assigneeUserId: number | null;
    },
): ITTicketMutationFact | null {
    const { tx, context, requestMetadata, ticket, occurredAt } = scope;
    const { priority } = input;
    const changedPriority = ticket.priority !== priority;
    if (!changedPriority && ticket.triagedAt !== null) return null;
    if (isTerminalITTicketStatus(ticket.status)) {
        throw new ITTicketPriorityTerminalError();
    }

    const changeReason = changedPriority ? input.reason : undefined;
    if (changedPriority && changeReason === undefined) {
        throw new ITTicketInputValidationError();
    }

    const escalationPriority = (priority === "P0" || priority === "P1")
        && isITTicketPriorityEscalation(ticket.priority, priority)
        && isITTicketPriorityEscalationAlertableStatus(ticket.status)
        ? priority
        : null;
    return {
        update: {
            priority,
            ...(ticket.triagedAt === null
                ? {
                    triagedAt: occurredAt,
                    triagedByUserId: context.authorizationActor.userId,
                }
                : {}),
        },
        event: {
            kind: changedPriority ? "PRIORITY_CHANGED" : "PRIORITY_TRIAGED",
            fromPriority: ticket.priority,
            toPriority: priority,
            priorityReason: changeReason ?? null,
        },
        afterEvent: escalationPriority === null
            ? undefined
            : (eventId) => enqueuePriorityEscalation(
                scope,
                escalationPriority,
                input.assigneeUserId,
                eventId,
            ),
        audit: (updated) => createITTicketPriorityAudit(
            tx,
            context,
            requestMetadata,
            ticket,
            updated,
            changeReason,
        ),
    };
}
