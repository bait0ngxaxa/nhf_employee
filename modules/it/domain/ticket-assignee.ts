import type { ITTicketStatus } from "@prisma/client";

import { isActiveWorkITTicketStatus } from "./ticket-workflow";

/** Who in IT hears about a Ticket: its assignee, or every eligible operator. */
export type ITTicketOperatorAudience = "ASSIGNEE" | "OPERATOR_QUEUE";

/**
 * The stored assignee counts only while that person is an eligible operator;
 * otherwise the Ticket belongs to the whole queue. This is calculated on every
 * read and the stored assignee is never cleared, so a person who gets the
 * authority back also gets the Ticket back.
 */
export function resolveITTicketOperatorAudience(
    assignedToUserId: number | null,
    eligibleOperatorUserIds: ReadonlySet<number>,
): ITTicketOperatorAudience {
    return assignedToUserId !== null && eligibleOperatorUserIds.has(assignedToUserId)
        ? "ASSIGNEE"
        : "OPERATOR_QUEUE";
}

/**
 * Whether an operator can take this Ticket: it is active work and nobody who can
 * work on it is assigned. `createITTicketNeedsAssigneeWhere` is the same rule in SQL.
 */
export function needsITTicketAssignee(
    ticket: { readonly status: ITTicketStatus; readonly assignedToUserId: number | null },
    eligibleOperatorUserIds: ReadonlySet<number>,
): boolean {
    return isActiveWorkITTicketStatus(ticket.status)
        && resolveITTicketOperatorAudience(ticket.assignedToUserId, eligibleOperatorUserIds)
            === "OPERATOR_QUEUE";
}
