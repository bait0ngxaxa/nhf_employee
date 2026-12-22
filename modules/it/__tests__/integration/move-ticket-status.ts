import type { ITTicketStatus } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import {
    postITOperatorTicketComment,
    transitionITTicketStatus,
    type ITAuthorizationContext,
} from "@/modules/it";

let sequence = 0;

/**
 * Moves a Ticket through the command that owns each target status: waiting asks
 * the requester a question and cancelling sends a reason, so both need operator
 * read ALL and comment ALL besides manage ALL.
 */
export async function moveITTicketStatus(
    context: ITAuthorizationContext,
    { ticketId, targetStatus, expectedVersion }: {
        readonly ticketId: number;
        readonly targetStatus: ITTicketStatus;
        readonly expectedVersion: number;
    },
) {
    if (targetStatus !== "WAITING_REQUESTER") {
        return transitionITTicketStatus(context, {
            ticketId,
            targetStatus,
            expectedVersion,
            ...(targetStatus === "CANCELLED" ? { message: "ยกเลิกเพื่อการทดสอบ" } : {}),
        });
    }

    sequence += 1;
    const { replayed } = await postITOperatorTicketComment(
        context,
        { ticketId, body: "ขอข้อมูลเพิ่มเติมเพื่อการทดสอบ", waitForRequester: true },
        { idempotencyKey: `move-ticket-status-${process.pid}-${Date.now()}-${sequence}` },
    );
    const ticket = await prisma.iTTicket.findUniqueOrThrow({ where: { id: ticketId } });
    if (replayed || ticket.version !== expectedVersion + 1) {
        throw new Error("Asking the requester did not advance the expected Ticket version once");
    }
    return { changed: true, ticket };
}
