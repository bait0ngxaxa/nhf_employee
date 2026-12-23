import { createHash } from "node:crypto";

import type { ITTicketCommentKind, ITTicketStatus } from "@prisma/client";
import { IT_TICKET_COMMENTABLE_STATUSES } from "../contracts";

export interface CanonicalITTicketCommentInput {
    readonly ticketId: number;
    readonly authorSide: ITTicketCommentKind;
    readonly body: string;
    readonly attachments?: readonly {
        readonly originalName: string;
        readonly contentSha256: string;
    }[];
    /** Hashed only when true, so requests without it keep their existing hash. */
    readonly waitForRequester?: boolean;
    /** Hashed only when true, like `waitForRequester`. */
    readonly reopen?: boolean;
}

export function isITTicketCommentableStatus(status: ITTicketStatus): boolean {
    return IT_TICKET_COMMENTABLE_STATUSES.some((candidate) => candidate === status);
}

/**
 * The status a new comment moves its Ticket to, or `null` when the comment
 * leaves the status alone. A requester's answer ends the wait by itself, and
 * reopens a resolved Ticket only when they ask for it; an operator changes the
 * status only by asking and waiting.
 */
export function getITTicketStatusAfterComment(input: {
    readonly authorSide: ITTicketCommentKind;
    readonly status: ITTicketStatus;
    readonly waitForRequester: boolean;
    readonly reopen: boolean;
}): ITTicketStatus | null {
    if (input.authorSide === "OPERATOR") {
        return input.waitForRequester ? "WAITING_REQUESTER" : null;
    }
    const resumes = input.reopen ? input.status === "RESOLVED" : input.status === "WAITING_REQUESTER";
    return resumes ? "IN_PROGRESS" : null;
}

export function createITTicketCommentRequestHash(
    input: CanonicalITTicketCommentInput,
): string {
    const flags = {
        ...(input.waitForRequester ? { waitForRequester: true } : {}),
        ...(input.reopen ? { reopen: true } : {}),
    };
    const canonicalPayload = input.attachments?.length
        ? JSON.stringify({
            version: 2,
            ticketId: input.ticketId,
            authorSide: input.authorSide,
            body: input.body,
            attachments: input.attachments.map((attachment, position) => ({
                position,
                originalName: attachment.originalName,
                contentSha256: attachment.contentSha256,
            })),
            ...flags,
        })
        : JSON.stringify({
            ticketId: input.ticketId,
            authorSide: input.authorSide,
            body: input.body,
            ...flags,
        });
    return createHash("sha256").update(canonicalPayload).digest("hex");
}

/** Rejects unpaired UTF-16 surrogates without normalizing or changing Unicode. */
export function isWellFormedITCommentText(value: string): boolean {
    for (let index = 0; index < value.length; index += 1) {
        const codeUnit = value.charCodeAt(index);
        if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
            const next = value.charCodeAt(index + 1);
            if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
            index += 1;
        } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
            return false;
        }
    }
    return true;
}
