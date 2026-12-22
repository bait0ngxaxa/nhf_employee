import { ITTicketType } from "@prisma/client";
import { describe, expect, it } from "vitest";

import {
    claimITTicketBodySchema,
    createITTicketInputSchema,
    createITTicketCommentBodySchema,
    IT_TICKET_COMMENT_MAX_LENGTH,
    IT_TICKET_DESCRIPTION_MAX_LENGTH,
    IT_TICKET_TITLE_MAX_LENGTH,
    triageITTicketBodySchema,
} from "./ticket-schemas";

describe("IT Ticket creation input", () => {
    it("trims surrounding whitespace and preserves Thai text", () => {
        expect(createITTicketInputSchema.parse({
            type: ITTicketType.INCIDENT,
            title: "  เครื่องพิมพ์ใช้งานไม่ได้  ",
            description: "  ขอความช่วยเหลือตรวจสอบเครื่องพิมพ์  ",
        })).toEqual({
            type: "INCIDENT",
            title: "เครื่องพิมพ์ใช้งานไม่ได้",
            description: "ขอความช่วยเหลือตรวจสอบเครื่องพิมพ์",
        });
    });

    it("rejects missing, whitespace-only, unapproved, and oversized values", () => {
        expect(createITTicketInputSchema.safeParse({
            type: "INCIDENT",
            title: "  ",
            description: "รายละเอียด",
        }).success).toBe(false);
        expect(createITTicketInputSchema.safeParse({
            type: "ACCESS_REQUEST",
            title: "หัวข้อ",
            description: "รายละเอียด",
        }).success).toBe(false);
        expect(createITTicketInputSchema.safeParse({
            type: "SUGGESTION",
            title: "x".repeat(IT_TICKET_TITLE_MAX_LENGTH + 1),
            description: "รายละเอียด",
        }).success).toBe(false);
        expect(createITTicketInputSchema.safeParse({
            type: "SERVICE_REQUEST",
            title: "หัวข้อ",
            description: "x".repeat(IT_TICKET_DESCRIPTION_MAX_LENGTH + 1),
        }).success).toBe(false);
        expect(createITTicketInputSchema.safeParse({
            type: "SERVICE_REQUEST",
            title: "หัวข้อ",
            description: "รายละเอียด",
            requesterUserId: 42,
        }).success).toBe(false);
    });
});

describe("IT Ticket comment input", () => {
    it("trims surrounding whitespace while preserving Thai and valid Unicode exactly", () => {
        const body = "  ช่วยตรวจสอบเครื่องพิมพ์ค่ะ 🖨️  ";
        expect(createITTicketCommentBodySchema.parse({ body })).toEqual({
            body: "ช่วยตรวจสอบเครื่องพิมพ์ค่ะ 🖨️",
        });
    });

    it("rejects empty, malformed, oversized, and client-authority bodies", () => {
        expect(createITTicketCommentBodySchema.safeParse({ body: "  \n " }).success)
            .toBe(false);
        expect(createITTicketCommentBodySchema.safeParse({ body: "\uD800" }).success)
            .toBe(false);
        expect(createITTicketCommentBodySchema.safeParse({
            body: "x".repeat(IT_TICKET_COMMENT_MAX_LENGTH + 1),
        }).success).toBe(false);
        expect(createITTicketCommentBodySchema.safeParse({
            body: "ข้อความ",
            authorType: "OPERATOR",
        }).success).toBe(false);
    });
});

describe("IT Ticket claim and triage input", () => {
    it("accepts only a version for a claim", () => {
        expect(claimITTicketBodySchema.safeParse({ expectedVersion: 2 }).success).toBe(true);
        expect(claimITTicketBodySchema.safeParse({}).success).toBe(false);
        expect(claimITTicketBodySchema.safeParse({ expectedVersion: 2, assigneeUserId: 5 }).success)
            .toBe(false);
    });

    it("keeps omitted triage fields absent and accepts null for category and assignee", () => {
        expect(triageITTicketBodySchema.parse({ expectedVersion: 2, categoryId: null }))
            .toEqual({ expectedVersion: 2, categoryId: null });
        expect(triageITTicketBodySchema.parse({
            expectedVersion: 2, priority: "P1", reason: "  กระทบหลายหน่วยงาน  ", assigneeUserId: null,
        })).toEqual({
            expectedVersion: 2, priority: "P1", reason: "กระทบหลายหน่วยงาน", assigneeUserId: null,
        });
    });

    it.each([
        ["no triage field", {}],
        ["a reason without a priority", { reason: "เหตุผล", categoryId: 3 }],
        ["a null priority", { priority: null }],
        ["a blank reason", { priority: "P1", reason: "  " }],
        ["an oversized reason", { priority: "P1", reason: "ก".repeat(501) }],
        ["an unknown field", { categoryId: 3, status: "CLOSED" }],
        ["a non-positive identity", { assigneeUserId: 0 }],
    ])("rejects %s", (_label, input) => {
        expect(triageITTicketBodySchema.safeParse({ expectedVersion: 2, ...input }).success).toBe(false);
    });
});
