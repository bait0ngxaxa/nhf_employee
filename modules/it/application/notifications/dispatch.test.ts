import type { NotificationOutbox } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    createInbox: vi.fn(),
    currentWorkforce: vi.fn(),
    commentSource: vi.fn(),
    eventSource: vi.fn(),
    ticketResource: vi.fn(),
    operatorAudience: vi.fn(),
}));

vi.mock("@/modules/employee", () => ({
    getCurrentWorkforceDepartmentSnapshotInTransaction: mocks.currentWorkforce,
}));
vi.mock("@/modules/notification", () => ({
    createForUserOnce: mocks.createInbox,
}));
vi.mock("@/lib/db/transaction", () => ({
    hasPrismaErrorCode: vi.fn(() => false),
    runSerializableTransaction: vi.fn(async (
        operation: (tx: object) => Promise<unknown>,
    ) => operation({})),
}));
vi.mock("../operator-audience", () => ({
    findITOperatorAudience: mocks.operatorAudience,
}));
vi.mock("../../infrastructure/persistence/ticket-notification-repository", () => ({
    findITTicketNotificationCommentSource: mocks.commentSource,
    findITTicketNotificationEventSource: mocks.eventSource,
    findITTicketNotificationResource: mocks.ticketResource,
    findLatestITTicketAssignmentGeneration: vi.fn(),
    findLatestITTicketStatusGeneration: vi.fn(),
}));

import { dispatchITTicketNotificationOutbox } from "./dispatch";

function buildOutbox(payload: string): NotificationOutbox {
    const now = new Date("2026-09-25T00:00:00.000Z");
    return {
        id: 91,
        type: "IT_TICKET_IN_APP",
        eventKey: "it:ticket:123:comment:cmr-comment:user:42:in-app",
        payload,
        status: "PENDING",
        attempts: 0,
        nextAttemptAt: now,
        lastError: null,
        createdAt: now,
        updatedAt: now,
    };
}

describe("IT Ticket notification dispatch payload boundary", () => {
    it("rejects malformed JSON without entering persistence", async () => {
        await expect(dispatchITTicketNotificationOutbox(
            buildOutbox("{"),
        )).rejects.toThrow("Invalid IT_TICKET_IN_APP payload JSON");
    });

    it("rejects extra comment or authorization state before delivery", async () => {
        await expect(dispatchITTicketNotificationOutbox(buildOutbox(JSON.stringify({
            version: 1,
            event: "OPERATOR_COMMENTED",
            ticketId: 123,
            recipientUserId: 42,
            audience: "REQUESTER",
            source: { kind: "COMMENT", id: "cmr-comment" },
            body: "ข้อความส่วนตัว",
        })))).rejects.toThrow("Invalid IT Ticket notification payload");
    });

    it("rejects an event key that does not identify the parsed business fact", async () => {
        const row = {
            ...buildOutbox(JSON.stringify({
                version: 1,
                event: "OPERATOR_COMMENTED",
                ticketId: 123,
                recipientUserId: 42,
                audience: "REQUESTER",
                source: { kind: "COMMENT", id: "cmr-comment" },
            })),
            eventKey: "it:ticket:123:comment:another-comment:user:42:in-app",
        };

        await expect(dispatchITTicketNotificationOutbox(row)).rejects.toThrow(
            "IT_TICKET_IN_APP event identity mismatch",
        );
    });

    it("keeps requester Inbox actions on Dashboard Ticket detail", async () => {
        mocks.commentSource.mockResolvedValueOnce({
            ticketId: 123,
            kind: "OPERATOR",
            authorUserId: 7,
        });
        mocks.ticketResource.mockResolvedValueOnce({
            requesterUserId: 42,
            assignedToUserId: null,
            status: "OPEN",
        });
        mocks.currentWorkforce.mockResolvedValueOnce({ userId: 42 });

        const payload = {
            version: 1,
            event: "OPERATOR_COMMENTED",
            ticketId: 123,
            recipientUserId: 42,
            audience: "REQUESTER",
            source: { kind: "COMMENT", id: "cmr-comment" },
        };

        await expect(dispatchITTicketNotificationOutbox(
            buildOutbox(JSON.stringify(payload)),
        )).resolves.toBe("SENT");

        expect(mocks.createInbox.mock.calls[0]?.[0]).toMatchObject({
            userId: 42,
            type: "IT_TICKET",
            actionUrl: "/dashboard/it/123",
        });
    });

    it.each([
        ["excludes nobody as the actor", "RESOLVED", "SENT"],
        ["never delivers an automatic closure", "CLOSED", "SUPERSEDED"],
    ])("reads a source event of the system: %s", async (_rule, toStatus, outcome) => {
        mocks.createInbox.mockClear();
        mocks.eventSource.mockResolvedValueOnce({
            id: 88, ticketId: 123, kind: "STATUS_CHANGED", toStatus, actorUserId: null,
        });
        mocks.ticketResource.mockResolvedValueOnce({
            requesterUserId: 42, assignedToUserId: null, status: toStatus,
        });
        mocks.currentWorkforce.mockResolvedValueOnce({ userId: 42 });

        await expect(dispatchITTicketNotificationOutbox({
            ...buildOutbox(JSON.stringify({
                version: 1,
                event: "RESOLVED",
                ticketId: 123,
                recipientUserId: 42,
                audience: "REQUESTER",
                source: { kind: "EVENT", id: 88 },
            })),
            eventKey: "it:ticket:123:event:88:user:42:in-app",
        })).resolves.toBe(outcome);
        expect(mocks.createInbox).toHaveBeenCalledTimes(outcome === "SENT" ? 1 : 0);
    });

    it.each([
        ["sends the queue row for an empty assignee", "OPERATOR_QUEUE", null, "SENT"],
        ["sends the queue row for an ineligible assignee", "OPERATOR_QUEUE", 77, "SENT"],
        ["drops the queue row once an eligible colleague took the Ticket", "OPERATOR_QUEUE", 43, "SUPERSEDED"],
        ["drops the queue row once the recipient took the Ticket", "OPERATOR_QUEUE", 42, "SUPERSEDED"],
        ["sends the assignee row while eligible", "ASSIGNEE", 42, "SENT"],
        ["drops the assignee row after reassignment", "ASSIGNEE", 43, "SUPERSEDED"],
        // Never re-routed to the queue: dispatch only sends to the stored recipient or drops.
        ["drops the assignee row of a person who lost eligibility", "ASSIGNEE", 42, "SUPERSEDED", [43]],
    ] as const)("%s", async (_rule, audience, assignedToUserId, outcome, eligible: readonly number[] = [42, 43]) => {
        mocks.createInbox.mockClear();
        mocks.commentSource.mockResolvedValueOnce({ ticketId: 123, kind: "REQUESTER", authorUserId: 7 });
        mocks.ticketResource.mockReset().mockResolvedValueOnce({
            requesterUserId: 7, assignedToUserId, status: "IN_PROGRESS",
        });
        mocks.operatorAudience.mockResolvedValueOnce(eligible.map((userId) => ({ userId })));

        await expect(dispatchITTicketNotificationOutbox(buildOutbox(JSON.stringify({
            version: 1,
            event: "REQUESTER_COMMENTED",
            ticketId: 123,
            recipientUserId: 42,
            audience,
            source: { kind: "COMMENT", id: "cmr-comment" },
        })))).resolves.toBe(outcome);
        expect(mocks.createInbox.mock.calls.map(([inbox]) => inbox.userId))
            .toEqual(outcome === "SENT" ? [42] : []);
    });
});
