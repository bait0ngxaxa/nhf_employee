import type {
    ITRequesterTicket,
    ITRequesterTicketDetail,
    ITTicketAttachmentSummary,
} from "../contracts";
import type { ITOperatorTicket, ITOperatorTicketDetail } from "../contracts";
import { needsITTicketAssignee } from "../domain/ticket-assignee";
import { isActiveWorkITTicketStatus } from "../domain/ticket-workflow";
import { getUserDisplayName } from "@/shared/identity/display";
import type {
    ITOperatorTicketDetailRecord,
    ITOperatorTicketRecord,
    ITRequesterTicketDetailRecord,
} from "../infrastructure/persistence/ticket-query-repository";
import type { ITTicketRecord } from "./types";

export function toITRequesterTicket(
    ticket: Pick<ITTicketRecord,
        "id" | "type" | "title" | "description" | "status"
        | "createdAt" | "updatedAt" | "resolvedAt"
    >,
): ITRequesterTicket {
    return Object.freeze({
        id: ticket.id,
        type: ticket.type,
        title: ticket.title,
        description: ticket.description,
        status: ticket.status,
        createdAt: ticket.createdAt.toISOString(),
        updatedAt: ticket.updatedAt.toISOString(),
        resolvedAt: ticket.resolvedAt?.toISOString() ?? null,
    });
}

function toInitialAttachmentSummaries(
    attachments: readonly {
        readonly id: string;
        readonly originalName: string;
        readonly contentType: string;
        readonly sizeBytes: number;
        readonly width: number;
        readonly height: number;
        readonly position: number;
    }[],
): readonly ITTicketAttachmentSummary[] {
    return attachments.map((attachment) => {
        if (attachment.contentType !== "image/webp") {
            throw new Error("Invalid IT Ticket attachment content type");
        }
        return {
            id: attachment.id,
            originalName: attachment.originalName,
            contentType: "image/webp",
            sizeBytes: attachment.sizeBytes,
            width: attachment.width,
            height: attachment.height,
            position: attachment.position,
        };
    });
}

export function toITRequesterTicketDetail(
    ticket: ITRequesterTicketDetailRecord,
): ITRequesterTicketDetail {
    return {
        ...toITRequesterTicket(ticket),
        initialAttachments: toInitialAttachmentSummaries(ticket.attachments),
    };
}

/** Derived on read, so a requester's message never has to touch the Ticket row. */
function toLatestRequesterMessage(
    ticket: Pick<ITOperatorTicketRecord, "status" | "firstRespondedAt" | "comments">,
): ITOperatorTicket["latestRequesterMessage"] {
    const newest = ticket.comments.at(0);
    if (newest?.kind !== "REQUESTER" || !isActiveWorkITTicketStatus(ticket.status)) return null;
    return Object.freeze({
        createdAt: newest.createdAt.toISOString(),
        isReply: ticket.firstRespondedAt !== null,
    });
}

/** Projects only the operator fields needed to process a Ticket. */
export function toITOperatorTicket(
    ticket: ITOperatorTicketRecord,
    eligibleOperatorUserIds: ReadonlySet<number>,
): ITOperatorTicket {
    const displayIdentity = (user: ITOperatorTicketRecord["requester"]): {
        readonly userId: number;
        readonly displayName: string;
    } => ({
        userId: user.id,
        displayName: getUserDisplayName(user, `ผู้ใช้งาน #${user.id}`),
    });

    return Object.freeze({
        id: ticket.id,
        type: ticket.type,
        title: ticket.title,
        description: ticket.description,
        status: ticket.status,
        priority: ticket.priority,
        triagedAt: ticket.triagedAt?.toISOString() ?? null,
        isTriaged: ticket.triagedAt !== null,
        requester: Object.freeze({
            ...displayIdentity(ticket.requester),
            departmentId: ticket.requesterDepartmentId,
            departmentNameSnapshot: ticket.requesterDepartmentNameSnapshot,
        }),
        assignee: ticket.assignedTo === null
            ? null
            : Object.freeze(displayIdentity(ticket.assignedTo)),
        needsAssignee: needsITTicketAssignee(ticket, eligibleOperatorUserIds),
        triagedBy: ticket.triagedBy === null
            ? null
            : Object.freeze(displayIdentity(ticket.triagedBy)),
        category: ticket.category === null
            ? null
            : Object.freeze({
                id: ticket.category.id,
                key: ticket.category.key,
                name: ticket.category.name,
                isActive: ticket.category.isActive,
            }),
        version: ticket.version,
        createdAt: ticket.createdAt.toISOString(),
        updatedAt: ticket.updatedAt.toISOString(),
        resolvedAt: ticket.resolvedAt?.toISOString() ?? null,
        latestRequesterMessage: toLatestRequesterMessage(ticket),
    });
}

export function toITOperatorTicketDetail(
    ticket: ITOperatorTicketDetailRecord,
    eligibleOperatorUserIds: ReadonlySet<number>,
): ITOperatorTicketDetail {
    return {
        ...toITOperatorTicket(ticket, eligibleOperatorUserIds),
        initialAttachments: toInitialAttachmentSummaries(ticket.attachments),
    };
}
