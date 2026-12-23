import type {
    ITTicketEventKind,
    ITTicketPriority,
    ITTicketStatus,
    Prisma,
} from "@prisma/client";

type ITTicketNotificationReadContext = Pick<
    Prisma.TransactionClient,
    "iTTicket" | "iTTicketEvent" | "iTTicketComment" | "user"
>;

export interface ITTicketNotificationEventSource {
    readonly id: number;
    readonly ticketId: number;
    readonly actorUserId: number | null;
    readonly kind: ITTicketEventKind;
    readonly fromPriority: ITTicketPriority | null;
    readonly toPriority: ITTicketPriority | null;
    readonly toStatus: ITTicketStatus | null;
    readonly toAssigneeUserId: number | null;
}

export interface ITTicketNotificationCommentSource {
    readonly id: string;
    readonly ticketId: number;
    readonly authorUserId: number;
    readonly kind: "REQUESTER" | "OPERATOR";
}

export interface ITTicketNotificationResourceState {
    readonly id: number;
    readonly requesterUserId: number;
    readonly assignedToUserId: number | null;
    readonly status: ITTicketStatus;
    readonly priority: ITTicketPriority;
}

export function findITTicketNotificationEventSource(
    tx: ITTicketNotificationReadContext,
    eventId: number,
): Promise<ITTicketNotificationEventSource | null> {
    return tx.iTTicketEvent.findUnique({
        where: { id: eventId },
        select: {
            id: true,
            ticketId: true,
            actorUserId: true,
            kind: true,
            fromPriority: true,
            toPriority: true,
            toStatus: true,
            toAssigneeUserId: true,
        },
    });
}

export function findLatestITTicketAssignmentGeneration(
    tx: ITTicketNotificationReadContext,
    ticketId: number,
): Promise<{ readonly id: number } | null> {
    return tx.iTTicketEvent.findFirst({
        where: {
            ticketId,
            kind: { in: ["ASSIGNED", "UNASSIGNED"] },
        },
        orderBy: { id: "desc" },
        select: { id: true },
    });
}

export function findLatestITTicketStatusGeneration(
    tx: ITTicketNotificationReadContext,
    ticketId: number,
): Promise<{ readonly id: number } | null> {
    return tx.iTTicketEvent.findFirst({
        where: { ticketId, kind: "STATUS_CHANGED" },
        orderBy: { id: "desc" },
        select: { id: true },
    });
}

/**
 * The latest durable priority fact for a Ticket. Its event ID is the priority
 * generation: any later triage or change supersedes earlier escalation alerts.
 */
export function findLatestITTicketPriorityGeneration(
    tx: ITTicketNotificationReadContext,
    ticketId: number,
): Promise<{ readonly id: number } | null> {
    return tx.iTTicketEvent.findFirst({
        where: {
            ticketId,
            kind: { in: ["PRIORITY_TRIAGED", "PRIORITY_CHANGED"] },
        },
        orderBy: { id: "desc" },
        select: { id: true },
    });
}

export function findITTicketNotificationCommentSource(
    tx: ITTicketNotificationReadContext,
    commentId: string,
): Promise<ITTicketNotificationCommentSource | null> {
    return tx.iTTicketComment.findUnique({
        where: { id: commentId },
        select: {
            id: true,
            ticketId: true,
            authorUserId: true,
            kind: true,
        },
    });
}

export function findITTicketNotificationResource(
    tx: ITTicketNotificationReadContext,
    ticketId: number,
): Promise<ITTicketNotificationResourceState | null> {
    return tx.iTTicket.findUnique({
        where: { id: ticketId },
        select: {
            id: true,
            requesterUserId: true,
            assignedToUserId: true,
            status: true,
            priority: true,
        },
    });
}

export async function findITTicketNotificationRecipientEmail(
    tx: ITTicketNotificationReadContext,
    userId: number,
): Promise<string | null> {
    const recipient = await tx.user.findUnique({
        where: { id: userId },
        select: { email: true, isActive: true, deletedAt: true },
    });
    if (!recipient || !recipient.isActive || recipient.deletedAt !== null) {
        return null;
    }
    return recipient.email;
}
