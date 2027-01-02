import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as NextServerModule from "next/server";

import { PUT as decideCancellation } from "@/app/api/leave/cancel/route";
import { POST as decideLeave } from "@/app/api/leave/decision/route";
import { PUT as confirmNotTaken } from "@/app/api/leave/not-taken/route";
import { trustedNextRequest } from "@/__tests__/helpers/trusted-mutation";
import { getApiAuthSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db/prisma";
import type * as AuthorizationModule from "@/modules/authorization";

const authorizationMocks = vi.hoisted(() => ({ resolveInTransaction: vi.fn() }));

vi.mock("next/server", async (importOriginal) => ({
    ...await importOriginal<typeof NextServerModule>(),
    after: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({ getApiAuthSession: vi.fn() }));
vi.mock("@/lib/services/outbox/processor", () => ({ processOutbox: vi.fn() }));
vi.mock("@/modules/authorization", async (importOriginal) => {
    const actual = await importOriginal<typeof AuthorizationModule>();
    return {
        ...actual,
        authorization: {
            ...actual.authorization,
            resolveInTransaction: authorizationMocks.resolveInTransaction,
        },
    };
});
vi.mock("@/lib/db/prisma", () => ({
    prisma: {
        $transaction: vi.fn(),
        $queryRaw: vi.fn(),
        user: { findUnique: vi.fn(), findFirst: vi.fn() },
        employee: { findUnique: vi.fn() },
        leaveRequest: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
        leaveQuota: { findFirst: vi.fn(), findMany: vi.fn(), upsert: vi.fn(), update: vi.fn() },
        notification: { updateMany: vi.fn() },
        notificationOutbox: { create: vi.fn() },
        auditLog: { create: vi.fn() },
    },
}));

const EXECUTIVE = {
    id: 20,
    firstName: "ผู้บริหาร",
    lastName: "ระดับสูง",
    nickname: null,
    email: "executive@thainhf.org",
    status: "ACTIVE",
    deletedAt: null,
    managerId: null,
    manager: null,
};
const EXECUTIVE_USER = {
    id: 2,
    email: EXECUTIVE.email,
    name: "ผู้บริหาร ระดับสูง",
    role: "USER",
    isActive: true,
    deletedAt: null,
};
const QUOTA = {
    id: "quota-1",
    employeeId: 10,
    year: 2031,
    leaveType: "SICK" as const,
    totalHalfDays: 60,
    carryBalanceHalfDays: 0,
    usedHalfDays: 10,
};

function mockTeamRequest(state: Record<string, unknown>): void {
    vi.mocked(prisma.leaveRequest.findUnique).mockResolvedValue({
        id: "leave-1",
        holidaySnapshotId: "fixture",
        employeeId: 10,
        leaveType: "SICK",
        startDate: new Date("2031-01-13T00:00:00.000Z"),
        endDate: new Date("2031-01-13T00:00:00.000Z"),
        period: "FULL_DAY",
        durationHalfDays: 2,
        reason: "พักรักษาตัว",
        emergencyReason: null,
        specialReason: null,
        overQuotaHalfDays: 0,
        status: "PENDING",
        approverId: EXECUTIVE.id,
        exceptionApproverId: null,
        exceptionApproverAssignedAt: null,
        approvalActionVersion: 1,
        notTakenRequestedAt: null,
        notTakenConfirmedAt: null,
        cancellationRequestedAt: null,
        cancellationConfirmedAt: null,
        employee: {
            id: 10,
            firstName: "พนักงาน",
            lastName: "ทดสอบ",
            email: "employee@thainhf.org",
            hireDate: new Date("2015-06-01T00:00:00.000Z"),
            createdAt: new Date("2026-12-01T00:00:00.000Z"),
            user: { id: 1 },
        },
        approver: { ...EXECUTIVE, user: EXECUTIVE_USER },
        exceptionApprover: null,
        ...state,
    } as never);
}

describe("an executive without an approver decides for their team", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        authorizationMocks.resolveInTransaction.mockImplementation(async (_actor: unknown, capability: string) => ({
            capability, allowed: false, scopes: [], grants: [], reason: "NO_APPLICABLE_GRANT" as const,
        }));
        vi.mocked(getApiAuthSession).mockResolvedValue({
            user: { id: "2", email: EXECUTIVE.email, name: EXECUTIVE_USER.name, role: "USER" },
        });
        const account = { ...EXECUTIVE_USER, employee: EXECUTIVE } as never;
        vi.mocked(prisma.user.findUnique).mockResolvedValue(account);
        vi.mocked(prisma.user.findFirst).mockResolvedValue(account);
        vi.mocked(prisma.employee.findUnique).mockResolvedValue(EXECUTIVE as never);
        vi.mocked(prisma.$queryRaw).mockResolvedValue([]);
        vi.mocked(prisma.$transaction).mockImplementation(async (callback) => callback(prisma));
        vi.mocked(prisma.leaveRequest.updateMany).mockResolvedValue({ count: 1 });
        vi.mocked(prisma.leaveRequest.findUniqueOrThrow).mockResolvedValue({
            id: "leave-1", durationHalfDays: 2, overQuotaHalfDays: 0,
        } as never);
        // The quota of the year itself, and none for the years before it.
        vi.mocked(prisma.leaveQuota.findFirst).mockImplementation(((args: { where: { year: unknown } }) =>
            Promise.resolve(typeof args.where.year === "number" ? QUOTA : null)) as never);
        vi.mocked(prisma.leaveQuota.findMany).mockResolvedValue([]);
        vi.mocked(prisma.leaveQuota.upsert).mockResolvedValue(QUOTA);
        vi.mocked(prisma.leaveQuota.update).mockResolvedValue(QUOTA);
        vi.mocked(prisma.notification.updateMany).mockResolvedValue({ count: 0 });
    });

    const requestedAt = new Date("2030-12-21T00:00:00.000Z");
    const past = new Date("2000-02-01T00:00:00.000Z");

    it.each([
        ["approves", decideLeave, "POST", { action: "APPROVE" }, {}, "APPROVED"],
        ["rejects", decideLeave, "POST", { action: "REJECT", reason: "เอกสารไม่ครบ" }, {}, "REJECTED"],
        ["confirms a cancellation", decideCancellation, "PUT", { action: "CONFIRM" },
            { status: "CANCELLATION_REQUESTED", cancellationRequestedAt: requestedAt }, "CANCELLED_AFTER_APPROVAL"],
        ["confirms leave that was not taken", confirmNotTaken, "PUT", {},
            { status: "APPROVED", startDate: past, endDate: past, notTakenRequestedAt: past }, "NOT_TAKEN"],
    ] as const)("%s", async (_name, handler, method, input, state, status) => {
        mockTeamRequest(state);

        const response = await handler(trustedNextRequest("http://localhost/api/leave", {
            method,
            body: JSON.stringify({ leaveId: "leave-1", ...input }),
        }));

        expect(response.status).toBe(200);
        expect(prisma.leaveRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ status }),
        }));
    });
});
