import { prisma } from "@/lib/db/prisma";
import { hasPrismaErrorCode, runSerializableTransaction } from "@/lib/db/transaction";

import { getITTicketAutoCloseAt, getITTicketAutoCloseCutoff } from "../contracts";
import {
    findExpiredResolvedITTicketIds,
    findITTicketForMutation,
} from "../infrastructure/persistence/ticket-repository";
import { createITTicketAutoCloseAudit } from "./ticket-audit";
import { ITTicketMutationConflictError } from "./ticket-errors";
import { saveMutationAndEvent } from "./ticket-mutation-facts";

/** Bounds one run; the next run continues with the rest. */
const AUTO_CLOSE_BATCH_SIZE = 200;

export interface ITTicketAutoCloseResult {
    readonly considered: number;
    readonly closed: number;
    /** Reopened, closed, or changed by someone else since it was selected. */
    readonly skipped: number;
    readonly errors: number;
}

/** Closes the Ticket if it is still resolved and due; notifies nobody. */
async function closeExpiredITTicket(ticketId: number, now: Date): Promise<boolean> {
    return runSerializableTransaction(async (tx) => {
        const ticket = await findITTicketForMutation(tx, ticketId);
        if (ticket?.status !== "RESOLVED"
            || ticket.resolvedAt === null
            || getITTicketAutoCloseAt(ticket.resolvedAt) > now) {
            return false;
        }
        const result = await saveMutationAndEvent(tx, ticket, null, now, { status: "CLOSED" }, [{
            event: { kind: "STATUS_CHANGED", fromStatus: "RESOLVED", toStatus: "CLOSED" },
        }]);
        await createITTicketAutoCloseAudit(tx, ticket, result.ticket);
        return true;
    });
}

function isLostRace(error: unknown): boolean {
    return error instanceof ITTicketMutationConflictError || hasPrismaErrorCode(error, "P2034");
}

/**
 * Closes Tickets that nobody reopened within the approved period. The system has
 * no user, authority, or request: it runs from the scheduler, not for an actor.
 */
export async function closeExpiredResolvedITTickets(
    now: Date = new Date(),
): Promise<ITTicketAutoCloseResult> {
    const ticketIds = await findExpiredResolvedITTicketIds(
        prisma,
        getITTicketAutoCloseCutoff(now),
        AUTO_CLOSE_BATCH_SIZE,
    );
    let closed = 0;
    let skipped = 0;
    let errors = 0;
    for (const ticketId of ticketIds) {
        try {
            if (await closeExpiredITTicket(ticketId, now)) closed += 1;
            else skipped += 1;
        } catch (error) {
            if (isLostRace(error)) {
                skipped += 1;
                continue;
            }
            errors += 1;
            console.error("IT Ticket automatic closure failed", {
                ticketId,
                errorType: error instanceof Error ? error.name : "UnknownError",
            });
        }
    }
    return { considered: ticketIds.length, closed, skipped, errors };
}
