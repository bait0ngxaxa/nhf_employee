import { describe, expect, it } from "vitest";

import { needsITTicketAssignee, resolveITTicketOperatorAudience } from "./ticket-assignee";

const ELIGIBLE = new Set([51, 52]);

describe("IT Ticket working assignee", () => {
    it.each([
        ["an eligible assignee", 51, "ASSIGNEE"],
        ["an assignee who is no longer eligible", 77, "OPERATOR_QUEUE"],
        ["no assignee", null, "OPERATOR_QUEUE"],
    ] as const)("resolves who hears about a Ticket with %s", (_label, assignedToUserId, audience) => {
        expect(resolveITTicketOperatorAudience(assignedToUserId, ELIGIBLE)).toBe(audience);
    });

    it.each(["OPEN", "IN_PROGRESS", "WAITING_REQUESTER"] as const)("needs an assignee while %s", (status) => {
        expect(needsITTicketAssignee({ status, assignedToUserId: null }, ELIGIBLE)).toBe(true);
        expect(needsITTicketAssignee({ status, assignedToUserId: 77 }, ELIGIBLE)).toBe(true);
        expect(needsITTicketAssignee({ status, assignedToUserId: 51 }, ELIGIBLE)).toBe(false);
    });

    it.each(["RESOLVED", "CLOSED", "CANCELLED"] as const)("needs nobody once %s", (status) => {
        for (const assignedToUserId of [null, 77, 51]) {
            expect(needsITTicketAssignee({ status, assignedToUserId }, ELIGIBLE)).toBe(false);
        }
    });

    it("gives the Ticket back when the person is eligible again", () => {
        const ticket = { status: "IN_PROGRESS", assignedToUserId: 77 } as const;
        expect(needsITTicketAssignee(ticket, ELIGIBLE)).toBe(true);
        expect(needsITTicketAssignee(ticket, new Set([...ELIGIBLE, 77]))).toBe(false);
    });
});
