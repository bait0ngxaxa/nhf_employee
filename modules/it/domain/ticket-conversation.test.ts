import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";

import {
    createITTicketCommentRequestHash,
    getITTicketStatusAfterComment,
    isITTicketCommentableStatus,
} from "./ticket-conversation";

describe("IT Ticket conversation policy", () => {
    it.each(["OPEN", "IN_PROGRESS", "WAITING_REQUESTER"] as const)(
        "allows comments while %s",
        (status) => expect(isITTicketCommentableStatus(status)).toBe(true),
    );

    it.each(["RESOLVED", "CLOSED", "CANCELLED"] as const)(
        "rejects comments while %s",
        (status) => expect(isITTicketCommentableStatus(status)).toBe(false),
    );

    it.each([
        ["REQUESTER", "OPEN", null],
        ["REQUESTER", "IN_PROGRESS", null],
        ["REQUESTER", "WAITING_REQUESTER", "IN_PROGRESS"],
        ["REQUESTER", "RESOLVED", null],
        ["OPERATOR", "OPEN", null],
        ["OPERATOR", "IN_PROGRESS", null],
        ["OPERATOR", "WAITING_REQUESTER", null],
    ] as const)("moves a Ticket after a %s comment while %s to %s", (authorSide, status, expected) => {
        expect(getITTicketStatusAfterComment({ authorSide, status, waitForRequester: false, reopen: false })).toBe(expected);
    });

    it("waits for the requester only when an operator asks", () => {
        expect(getITTicketStatusAfterComment({
            authorSide: "OPERATOR", status: "IN_PROGRESS", waitForRequester: true, reopen: false,
        })).toBe("WAITING_REQUESTER");
    });

    it("reopens only a resolved Ticket, and only for the requester", () => {
        const statuses = ["OPEN", "IN_PROGRESS", "WAITING_REQUESTER", "RESOLVED", "CLOSED", "CANCELLED"] as const;
        for (const authorSide of ["REQUESTER", "OPERATOR"] as const) {
            for (const status of statuses) {
                expect(getITTicketStatusAfterComment({ authorSide, status, waitForRequester: false, reopen: true }))
                    .toBe(authorSide === "REQUESTER" && status === "RESOLVED" ? "IN_PROGRESS" : null);
            }
        }
    });

    it("hashes canonical comment context including Ticket and author side", () => {
        const canonical = {
            ticketId: 19,
            authorSide: "REQUESTER" as const,
            body: "ขอความช่วยเหลือค่ะ",
        };
        const hash = createITTicketCommentRequestHash(canonical);

        expect(hash).toMatch(/^[a-f0-9]{64}$/);
        expect(hash).toBe(createHash("sha256").update(JSON.stringify({
            ticketId: canonical.ticketId,
            authorSide: canonical.authorSide,
            body: canonical.body,
        })).digest("hex"));
        expect(createITTicketCommentRequestHash(canonical)).toBe(hash);
        expect(createITTicketCommentRequestHash({ ...canonical, ticketId: 20 })).not.toBe(hash);
        expect(createITTicketCommentRequestHash({ ...canonical, authorSide: "OPERATOR" }))
            .not.toBe(hash);
        expect(createITTicketCommentRequestHash({ ...canonical, body: "ข้อความอื่น" }))
            .not.toBe(hash);
    });

    it("hashes a flag only when it is true, with and without images", () => {
        const base = { ticketId: 19, authorSide: "OPERATOR" as const, body: "ขอรุ่นเครื่องพิมพ์ค่ะ" };
        const attachments = [{ originalName: "หลักฐาน.jpg", contentSha256: "a".repeat(64) }];
        for (const input of [base, { ...base, attachments }]) {
            const plain = createITTicketCommentRequestHash(input);
            expect(createITTicketCommentRequestHash({ ...input, waitForRequester: false })).toBe(plain);
            expect(createITTicketCommentRequestHash({ ...input, waitForRequester: true })).not.toBe(plain);
            expect(createITTicketCommentRequestHash({ ...input, reopen: false })).toBe(plain);
            expect(createITTicketCommentRequestHash({ ...input, reopen: true })).not.toBe(plain);
            expect(createITTicketCommentRequestHash({ ...input, reopen: true }))
                .not.toBe(createITTicketCommentRequestHash({ ...input, waitForRequester: true }));
        }
        // Recorded before the flag existed; a deploy must keep replaying these requests.
        expect(createITTicketCommentRequestHash({ ...base, attachments })).toBe(
            createHash("sha256").update(JSON.stringify({
                version: 2,
                ...base,
                attachments: [{ position: 0, ...attachments[0] }],
            })).digest("hex"),
        );
    });

    it("uses versioned normalized facts only for attachment-bearing requests", () => {
        const base = {
            ticketId: 19,
            authorSide: "REQUESTER" as const,
            body: "ขอความช่วยเหลือค่ะ",
        };
        const first = createITTicketCommentRequestHash({
            ...base,
            attachments: [{ originalName: "หลักฐาน.jpg", contentSha256: "a".repeat(64) }],
        });
        expect(first).not.toBe(createITTicketCommentRequestHash(base));
        expect(createITTicketCommentRequestHash({
            ...base,
            attachments: [{ originalName: "หลักฐาน.jpg", contentSha256: "a".repeat(64) }],
        })).toBe(first);
        expect(createITTicketCommentRequestHash({
            ...base,
            attachments: [{ originalName: "อีกชื่อ.jpg", contentSha256: "a".repeat(64) }],
        })).not.toBe(first);
        expect(createITTicketCommentRequestHash({
            ...base,
            attachments: [{ originalName: "หลักฐาน.jpg", contentSha256: "b".repeat(64) }],
        })).not.toBe(first);
        expect(createITTicketCommentRequestHash({
            ...base,
            attachments: [
                { originalName: "แรก.jpg", contentSha256: "a".repeat(64) },
                { originalName: "สอง.jpg", contentSha256: "b".repeat(64) },
            ],
        })).not.toBe(createITTicketCommentRequestHash({
            ...base,
            attachments: [
                { originalName: "สอง.jpg", contentSha256: "b".repeat(64) },
                { originalName: "แรก.jpg", contentSha256: "a".repeat(64) },
            ],
        }));
    });
});
