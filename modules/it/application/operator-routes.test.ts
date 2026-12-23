// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type NextRequest, NextResponse } from "next/server";
import type * as ITModule from "@/modules/it";

const mocks = vi.hoisted(() => ({
    requireApiSession: vi.fn(),
    buildContext: vi.fn(),
    listTickets: vi.fn(),
    getTicket: vi.fn(),
    getReference: vi.fn(),
    claim: vi.fn(),
    triage: vi.fn(),
    transition: vi.fn(),
    wakeOutbox: vi.fn(),
}));

vi.mock("@/lib/auth/api", () => ({ requireApiSession: mocks.requireApiSession }));
vi.mock("@/lib/server/it-ticket-outbox-wakeup", () => ({
    scheduleITTicketOutboxWakeup: mocks.wakeOutbox,
}));

vi.mock("@/modules/it", async (importOriginal) => {
    const actual = await importOriginal<typeof ITModule>();
    return {
        ...actual,
        buildCurrentITAuthorizationContext: mocks.buildContext,
        listITOperatorTickets: mocks.listTickets,
        getITOperatorTicket: mocks.getTicket,
        getITOperatorReferenceData: mocks.getReference,
        claimITTicket: mocks.claim,
        triageITTicket: mocks.triage,
        transitionITTicketStatus: mocks.transition,
    };
});

import { GET as getOperatorQueue } from "@/app/api/it/operator/tickets/route";
import { GET as getOperatorTicket } from "@/app/api/it/operator/tickets/[ticketId]/route";
import { GET as getOperatorReference } from "@/app/api/it/operator/reference/route";
import { PATCH as patchStatus } from "@/app/api/it/operator/tickets/[ticketId]/status/route";
import { PATCH as patchClaim } from "@/app/api/it/operator/tickets/[ticketId]/claim/route";
import { PATCH as patchTriage } from "@/app/api/it/operator/tickets/[ticketId]/triage/route";
import {
    ITCapabilityDeniedError,
    ITTicketAlreadyAssignedError,
    ITTicketAssignmentTerminalError,
    ITTicketAssigneeNotEligibleError,
    ITTicketCategoryInactiveError,
    ITTicketCategoryNotFoundError,
    ITTicketInvalidTransitionError,
    ITTicketMutationConflictError,
    ITTicketInputValidationError,
    ITTicketNotFoundError,
    ITTicketPriorityTerminalError,
    ITTicketQueueCursorStaleError,
    ITWorkforceDeniedError,
} from "@/modules/it";
import { trustedNextRequest } from "@/__tests__/helpers/trusted-mutation";

const user = { id: 41, role: "USER", email: "staff@example.test", name: "Staff" };
const actorContext = {
    authorizationActor: { userId: 41, employeeId: 84, systemRole: "USER", channel: "DASHBOARD" },
};
const ticketRecord = {
    id: 19,
    type: "INCIDENT" as const,
    title: "เข้าใช้งานระบบไม่ได้",
    description: "หน้าเข้าสู่ระบบแสดงข้อผิดพลาด",
    status: "OPEN" as const,
    requesterUserId: 41,
    assignedToUserId: null,
    categoryId: null,
    requesterDepartmentId: 9,
    requesterDepartmentNameSnapshot: "แผนกตัวอย่าง",
    version: 5,
    resolvedAt: null,
    createdAt: new Date("2026-09-01T01:00:00.000Z"),
    updatedAt: new Date("2026-09-02T02:00:00.000Z"),
};

function authenticated(): void {
    mocks.requireApiSession.mockResolvedValue({ ok: true, user, session: { user } });
    mocks.buildContext.mockResolvedValue(actorContext);
}

function patchRequest(url: string, body: unknown): NextRequest {
    return trustedNextRequest(url, {
        method: "PATCH",
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
    });
}

function ticketParams(ticketId: string): { params: Promise<{ ticketId: string }> } {
    return { params: Promise.resolve({ ticketId }) };
}

describe("IT operator API adapters", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        authenticated();
        mocks.listTickets.mockResolvedValue({ tickets: [], nextCursor: null, limit: 25 });
        mocks.getTicket.mockResolvedValue({ id: 19, version: 1 });
        mocks.getReference.mockResolvedValue({ categories: [], assignableOperators: [] });
        mocks.triage.mockResolvedValue({ ticket: ticketRecord, changed: true });
        mocks.transition.mockResolvedValue({ ticket: ticketRecord, changed: true });
    });

    it("requires a session for queue, detail, reference, and mutations", async () => {
        mocks.requireApiSession.mockResolvedValue({
            ok: false,
            response: NextResponse.json({ success: false }, { status: 401 }),
        });

        const queue = await getOperatorQueue(trustedNextRequest("http://localhost/api/it/operator/tickets"));
        const detail = await getOperatorTicket(
            trustedNextRequest("http://localhost/api/it/operator/tickets/19"),
            ticketParams("19"),
        );
        const reference = await getOperatorReference(
            trustedNextRequest("http://localhost/api/it/operator/reference"),
        );
        const mutation = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                assigneeUserId: null,
                expectedVersion: 1,
            }),
            ticketParams("19"),
        );

        expect([queue.status, detail.status, reference.status, mutation.status])
            .toEqual([401, 401, 401, 401]);
        expect(mocks.listTickets).not.toHaveBeenCalled();
        expect(mocks.getTicket).not.toHaveBeenCalled();
        expect(mocks.getReference).not.toHaveBeenCalled();
        expect(mocks.triage).not.toHaveBeenCalled();
    });

    it("maps denied broad reads to 403 and malformed identifiers to 400", async () => {
        mocks.listTickets.mockRejectedValueOnce(new ITCapabilityDeniedError(
            "it.ticket.read",
            "NO_APPLICABLE_GRANT",
        ));
        mocks.getTicket.mockRejectedValueOnce(new ITCapabilityDeniedError(
            "it.ticket.read",
            "NO_APPLICABLE_GRANT",
        ));
        const queueDenied = await getOperatorQueue(
            trustedNextRequest("http://localhost/api/it/operator/tickets"),
        );
        const detailDenied = await getOperatorTicket(
            trustedNextRequest("http://localhost/api/it/operator/tickets/19"),
            ticketParams("19"),
        );
        const invalidId = await getOperatorTicket(
            trustedNextRequest("http://localhost/api/it/operator/tickets/019"),
            ticketParams("019"),
        );

        expect(queueDenied.status).toBe(403);
        expect(detailDenied.status).toBe(403);
        expect(invalidId.status).toBe(400);
        expect(mocks.getTicket).toHaveBeenCalledTimes(1);
    });

    it("propagates only filters and never uses a caller scope as authority", async () => {
        await getOperatorQueue(trustedNextRequest(
            "http://localhost/api/it/operator/tickets?status=OPEN&scope=all",
        ));

        expect(mocks.listTickets).toHaveBeenCalledWith(actorContext, {
            status: "OPEN",
            scope: "all",
        });
    });

    it("keeps reference data behind read ALL", async () => {
        mocks.getReference.mockRejectedValueOnce(new ITCapabilityDeniedError(
            "it.ticket.read",
            "NO_APPLICABLE_GRANT",
        ));

        const response = await getOperatorReference(
            trustedNextRequest("http://localhost/api/it/operator/reference"),
        );

        expect(response.status).toBe(403);
    });

    it("maps a stale queue cursor to an explicit 409 outcome and a malformed cursor to 400", async () => {
        mocks.listTickets.mockRejectedValueOnce(new ITTicketQueueCursorStaleError());
        const stale = await getOperatorQueue(trustedNextRequest(
            "http://localhost/api/it/operator/tickets?status=ACTIVE&cursor=abc",
        ));
        expect(stale.status).toBe(409);
        expect(await stale.json()).toEqual({
            success: false,
            error: "ลำดับคิวมีการเปลี่ยนแปลงระหว่างโหลด กรุณาโหลดคิวใหม่",
            code: "QUEUE_CURSOR_STALE",
        });

        mocks.listTickets.mockRejectedValueOnce(new ITTicketInputValidationError());
        const malformed = await getOperatorQueue(trustedNextRequest(
            "http://localhost/api/it/operator/tickets?cursor=not-valid",
        ));
        expect(malformed.status).toBe(400);
    });

    it("returns a generic 500 without exposing unexpected error details", async () => {
        mocks.listTickets.mockRejectedValueOnce(new Error("database-secret-detail"));

        const response = await getOperatorQueue(
            trustedNextRequest("http://localhost/api/it/operator/tickets"),
        );
        const payload: unknown = await response.json();

        expect(response.status).toBe(500);
        expect(payload).toMatchObject({ success: false });
        expect(JSON.stringify(payload)).not.toContain("database-secret-detail");
    });

    it("maps current-workforce and manage denials to 403", async () => {
        mocks.buildContext.mockRejectedValueOnce(new ITWorkforceDeniedError());
        const inactive = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                assigneeUserId: 51,
                expectedVersion: 1,
            }),
            ticketParams("19"),
        );

        mocks.triage.mockRejectedValueOnce(new ITCapabilityDeniedError(
            "it.ticket.manage",
            "NO_APPLICABLE_GRANT",
        ));
        const noManage = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                assigneeUserId: 51,
                expectedVersion: 1,
            }),
            ticketParams("19"),
        );

        expect(inactive.status).toBe(403);
        expect(noManage.status).toBe(403);
    });

    it("rejects malformed mutation bodies and client-supplied actor or Ticket fields", async () => {
        const missingVersion = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                assigneeUserId: 51,
            }),
            ticketParams("19"),
        );
        const clientActor = await patchStatus(
            patchRequest("http://localhost/api/it/operator/tickets/19/status", {
                targetStatus: "IN_PROGRESS",
                expectedVersion: 1,
                actorUserId: 999,
            }),
            ticketParams("19"),
        );
        const bodyTicketId = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                categoryId: 4,
                expectedVersion: 1,
                ticketId: 999,
            }),
            ticketParams("19"),
        );

        expect([missingVersion.status, clientActor.status, bodyTicketId.status])
            .toEqual([400, 400, 400]);
        expect(mocks.triage).not.toHaveBeenCalled();
        expect(mocks.transition).not.toHaveBeenCalled();
    });

    it("supports assignment, reassignment, and unassignment through the triage command", async () => {
        const notified = { ticket: ticketRecord, changed: true, notificationIntentsEnqueued: true };
        mocks.triage.mockResolvedValueOnce(notified).mockResolvedValueOnce(notified);
        const assign = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                assigneeUserId: 51,
                expectedVersion: 4,
            }),
            ticketParams("19"),
        );
        const reassign = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                assigneeUserId: 52,
                expectedVersion: 5,
            }),
            ticketParams("19"),
        );
        const unassign = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                assigneeUserId: null,
                expectedVersion: 6,
            }),
            ticketParams("19"),
        );

        expect([assign.status, reassign.status, unassign.status]).toEqual([200, 200, 200]);
        expect(mocks.triage).toHaveBeenNthCalledWith(1, actorContext, {
            ticketId: 19,
            assigneeUserId: 51,
            expectedVersion: 4,
        }, expect.objectContaining({
            userEmail: user.email,
            requestId: expect.any(String),
            correlationId: expect.any(String),
        }));
        expect(mocks.triage).toHaveBeenNthCalledWith(2, actorContext, {
            ticketId: 19,
            assigneeUserId: 52,
            expectedVersion: 5,
        }, expect.objectContaining({
            userEmail: user.email,
            requestId: expect.any(String),
            correlationId: expect.any(String),
        }));
        expect(mocks.triage).toHaveBeenNthCalledWith(3, actorContext, {
            ticketId: 19,
            assigneeUserId: null,
            expectedVersion: 6,
        }, expect.objectContaining({
            userEmail: user.email,
            requestId: expect.any(String),
            correlationId: expect.any(String),
        }));
        expect((await assign.json()).ticket).toMatchObject({ id: 19, version: 5 });
        expect(mocks.wakeOutbox).toHaveBeenCalledTimes(2);
    });

    it("supports category set and clear through the triage command", async () => {
        const set = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                categoryId: 4,
                expectedVersion: 4,
            }),
            ticketParams("19"),
        );
        const clear = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                categoryId: null,
                expectedVersion: 5,
            }),
            ticketParams("19"),
        );

        expect([set.status, clear.status]).toEqual([200, 200]);
        expect(mocks.triage).toHaveBeenNthCalledWith(1, actorContext, {
            ticketId: 19,
            categoryId: 4,
            expectedVersion: 4,
        }, expect.objectContaining({
            userEmail: user.email,
            requestId: expect.any(String),
            correlationId: expect.any(String),
        }));
        expect(mocks.triage).toHaveBeenNthCalledWith(2, actorContext, {
            ticketId: 19,
            categoryId: null,
            expectedVersion: 5,
        }, expect.objectContaining({
            userEmail: user.email,
            requestId: expect.any(String),
            correlationId: expect.any(String),
        }));
    });

    it("maps domain-rejected transitions and stale or competing writes to conflict", async () => {
        const changed = await patchStatus(
            patchRequest("http://localhost/api/it/operator/tickets/19/status", {
                targetStatus: "IN_PROGRESS",
                expectedVersion: 4,
            }),
            ticketParams("19"),
        );
        mocks.transition.mockRejectedValueOnce(new ITTicketInvalidTransitionError());
        const closed = await patchStatus(
            patchRequest("http://localhost/api/it/operator/tickets/19/status", {
                targetStatus: "CLOSED",
                expectedVersion: 5,
            }),
            ticketParams("19"),
        );
        mocks.triage.mockRejectedValueOnce(new ITTicketMutationConflictError("STALE_VERSION"));
        const stale = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                assigneeUserId: 51,
                expectedVersion: 4,
            }),
            ticketParams("19"),
        );
        mocks.transition.mockRejectedValueOnce(new ITTicketMutationConflictError("CONCURRENT_WRITE"));
        const competing = await patchStatus(
            patchRequest("http://localhost/api/it/operator/tickets/19/status", {
                targetStatus: "RESOLVED",
                expectedVersion: 4,
            }),
            ticketParams("19"),
        );

        expect([changed.status, closed.status, stale.status, competing.status])
            .toEqual([200, 409, 409, 409]);
        expect(await stale.json()).toMatchObject({
            code: "MUTATION_CONFLICT",
            reason: "STALE_VERSION",
        });
        expect(await competing.json()).toMatchObject({
            code: "MUTATION_CONFLICT",
            reason: "CONCURRENT_WRITE",
        });
        expect(mocks.transition).toHaveBeenCalledWith(actorContext, {
            ticketId: 19,
            targetStatus: "IN_PROGRESS",
            expectedVersion: 4,
        }, expect.objectContaining({
            userEmail: user.email,
            requestId: expect.any(String),
            correlationId: expect.any(String),
        }));
    });

    it("wakes requester notification delivery for cancel, but not for reopen or close actions", async () => {
        for (const targetStatus of ["CANCELLED", "IN_PROGRESS", "CLOSED"] as const) {
            const response = await patchStatus(
                patchRequest("http://localhost/api/it/operator/tickets/19/status", {
                    targetStatus,
                    ...(targetStatus === "CANCELLED" ? { message: "แจ้งซ้ำ" } : {}),
                    expectedVersion: 5,
                }),
                ticketParams("19"),
            );
            expect(response.status).toBe(200);
            expect(mocks.wakeOutbox).toHaveBeenCalledTimes(1);
        }

    });

    it("maps missing, inactive, and ineligible reference outcomes consistently", async () => {
        mocks.triage.mockRejectedValueOnce(new ITTicketCategoryNotFoundError());
        const missingCategory = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                categoryId: 404,
                expectedVersion: 4,
            }),
            ticketParams("19"),
        );
        mocks.triage.mockRejectedValueOnce(new ITTicketCategoryInactiveError());
        const inactiveCategory = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                categoryId: 4,
                expectedVersion: 4,
            }),
            ticketParams("19"),
        );
        mocks.triage.mockRejectedValueOnce(new ITTicketAssigneeNotEligibleError());
        const ineligible = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                assigneeUserId: 53,
                expectedVersion: 4,
            }),
            ticketParams("19"),
        );
        mocks.getTicket.mockRejectedValueOnce(new ITTicketNotFoundError());
        const missingTicket = await getOperatorTicket(
            trustedNextRequest("http://localhost/api/it/operator/tickets/404"),
            ticketParams("404"),
        );

        expect([missingCategory.status, inactiveCategory.status, ineligible.status, missingTicket.status])
            .toEqual([404, 409, 409, 404]);
    });

    it("passes strict claim and triage bodies to their commands", async () => {
        mocks.claim.mockResolvedValue({ ticket: ticketRecord, changed: true });
        const claimUrl = "http://localhost/api/it/operator/tickets/19/claim";
        const triageUrl = "http://localhost/api/it/operator/tickets/19/triage";

        expect((await patchClaim(patchRequest(claimUrl, { expectedVersion: 5 }), ticketParams("19"))).status)
            .toBe(200);
        expect(mocks.claim).toHaveBeenCalledWith(
            actorContext, { ticketId: 19, expectedVersion: 5 }, expect.any(Object),
        );
        const body = { priority: "P1", reason: "เหตุผล", categoryId: null, expectedVersion: 5 };
        expect((await patchTriage(patchRequest(triageUrl, body), ticketParams("19"))).status).toBe(200);
        expect(mocks.triage).toHaveBeenCalledWith(
            actorContext, { ticketId: 19, ...body }, expect.any(Object),
        );

        mocks.claim.mockClear();
        mocks.triage.mockClear();
        for (const invalid of [{}, { expectedVersion: 5, assigneeUserId: 7 }]) {
            expect((await patchClaim(patchRequest(claimUrl, invalid), ticketParams("19"))).status).toBe(400);
        }
        for (const invalid of [
            { expectedVersion: 5 },
            { expectedVersion: 5, reason: "เหตุผล", categoryId: 3 },
            { expectedVersion: 5, priority: "P4" },
            { expectedVersion: 5, priority: "P1", reason: "   " },
            { expectedVersion: 5, priority: "P1", requesterUserId: 41 },
            { expectedVersion: 0, priority: "P1" },
        ]) {
            expect((await patchTriage(patchRequest(triageUrl, invalid), ticketParams("19"))).status).toBe(400);
        }
        expect((await patchTriage(patchRequest(triageUrl, body), ticketParams("01"))).status).toBe(400);
        expect(mocks.claim).not.toHaveBeenCalled();
        expect(mocks.triage).not.toHaveBeenCalled();
    });

    it("returns the persisted snapshot of a triaged Ticket", async () => {
        mocks.triage.mockResolvedValueOnce({
            ticket: {
                ...ticketRecord,
                priority: "P1",
                triagedAt: new Date("2026-11-06T03:00:00.000Z"),
                triagedByUserId: 51,
            },
            changed: true,
        });
        const response = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                priority: "P1", reason: "ระบบสำคัญขัดข้องหลายหน่วยงาน", expectedVersion: 4,
            }),
            ticketParams("19"),
        );

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
            success: true,
            changed: true,
            ticket: {
                id: 19,
                version: 5,
                priority: "P1",
                triagedAt: "2026-11-06T03:00:00.000Z",
                triagedByUserId: 51,
                isTriaged: true,
                status: "OPEN",
            },
        });
    });

    it("maps a terminal priority change to 409 and a rejected triage input to 400", async () => {
        for (const [error, status] of [
            [new ITTicketPriorityTerminalError(), 409],
            [new ITTicketInputValidationError(), 400],
        ] as const) {
            mocks.triage.mockRejectedValueOnce(error);
            const response = await patchTriage(
                patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                    priority: "P1", expectedVersion: 5,
                }),
                ticketParams("19"),
            );
            expect(response.status).toBe(status);
        }
    });

    it("explains an assigned Ticket and a terminal assignment as 409", async () => {
        mocks.claim.mockRejectedValueOnce(new ITTicketAlreadyAssignedError());
        const claimed = await patchClaim(
            patchRequest("http://localhost/api/it/operator/tickets/19/claim", { expectedVersion: 5 }),
            ticketParams("19"),
        );
        expect(claimed.status).toBe(409);
        expect(await claimed.json()).toEqual({
            success: false, code: "TICKET_ALREADY_ASSIGNED", error: "Ticket นี้มีผู้รับผิดชอบแล้ว",
        });

        mocks.triage.mockRejectedValueOnce(new ITTicketAssignmentTerminalError());
        const terminal = await patchTriage(
            patchRequest("http://localhost/api/it/operator/tickets/19/triage", {
                assigneeUserId: null, expectedVersion: 5,
            }),
            ticketParams("19"),
        );
        expect(terminal.status).toBe(409);
        expect(await terminal.json()).toEqual({
            success: false,
            code: "ASSIGNMENT_TERMINAL",
            error: "ไม่สามารถเปลี่ยนผู้รับผิดชอบของ Ticket ที่สิ้นสุดแล้วได้",
        });
    });
});
