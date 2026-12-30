// @vitest-environment node
import type * as NextServerModule from "next/server";
import type * as AuthorizationModule from "@/modules/authorization";
import type { NextRequest, NextResponse } from "next/server";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mockDeep, mockReset } from "vitest-mock-extended";

const mocks = vi.hoisted(() => ({
    dashboardSession: vi.fn(),
    liffSession: vi.fn(),
    decide: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({ prisma: mockDeep<PrismaClient>() }));
vi.mock("next/server", async (original) => ({
    ...await original<typeof NextServerModule>(),
    after: vi.fn(),
}));
vi.mock("@/lib/auth/workforce", () => ({ requireActiveWorkforceSession: mocks.dashboardSession }));
vi.mock("@/modules/line", () => ({ requireLiffWorkforceSession: mocks.liffSession }));
vi.mock("@/lib/services/outbox/processor", () => ({ processOutbox: vi.fn() }));
vi.mock("@/modules/authorization", async (original) => ({
    ...await original<typeof AuthorizationModule>(),
    authorization: { resolve: mocks.decide, resolveInTransaction: mocks.decide },
}));
vi.mock("@/modules/leave/infrastructure/holidays/snapshots", () => ({
    activeHolidaySnapshot: vi.fn(async () => ({ id: "snapshot-1", content: { publicDates: new Set() } })),
    historicalCalendars: vi.fn(async () => new Map()),
}));
vi.mock("@/modules/leave/domain/quota-entitlement", () => ({
    ensureLeaveQuotaForYear: vi.fn(async () => QUOTA),
    reconcileLeaveQuotaForward: vi.fn(),
}));

import { PUT as assignApprovers } from "@/app/api/leave/approvers/route";
import { POST as dashboardCancel, PUT as dashboardCancelDecision } from "@/app/api/leave/cancel/route";
import { PATCH as updateCredit, POST as grantCredit } from "@/app/api/leave/carry-credits/route";
import { POST as dashboardDecision } from "@/app/api/leave/decision/route";
import { POST as dashboardNotTaken, PUT as dashboardNotTakenConfirm } from "@/app/api/leave/not-taken/route";
import { POST as dashboardRequest } from "@/app/api/leave/request/route";
import { PUT as dashboardSpecialReason } from "@/app/api/leave/special-reason/route";
import { POST as liffCancel, PUT as liffCancelDecision } from "@/app/api/line/leave/cancel/route";
import { POST as liffDecision } from "@/app/api/line/leave/decision/route";
import { POST as liffNotTaken, PUT as liffNotTakenConfirm } from "@/app/api/line/leave/not-taken/route";
import { POST as liffRequest } from "@/app/api/line/leave/request/route";
import { PUT as liffSpecialReason } from "@/app/api/line/leave/special-reason/route";
import { trustedNextRequest } from "@/__tests__/helpers/trusted-mutation";
import { prisma } from "@/lib/db/prisma";
import { resetMutationRateLimit } from "@/lib/security/mutation-rate-limit";

const db = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

const CLIENT_IP = "203.0.113.77";
const FORWARDED_IP = "198.51.100.77";
const USER_AGENT = "leave-audit-client/1.0";
const LEAVE_ID = "leave-1";
const NOW = new Date("2031-01-02T03:00:00.000Z");
const FUTURE = new Date("2031-05-12T00:00:00.000Z");
const PAST = new Date("2030-12-10T00:00:00.000Z");
const QUOTA = {
    id: "quota-1", employeeId: 31, year: 2031, leaveType: "PERSONAL",
    totalHalfDays: 20, carryBalanceHalfDays: 0, usedHalfDays: 4,
};

type Person = { userId: number; employeeId: number };
const REQUESTER: Person = { userId: 7, employeeId: 31 };
const APPROVER: Person = { userId: 8, employeeId: 20 };
const HR: Person = { userId: 9, employeeId: 40 };
const PEOPLE = [REQUESTER, APPROVER, HR];

function account({ userId, employeeId }: Person): Record<string, unknown> {
    return {
        id: userId, email: `user-${userId}@example.test`, name: `User ${userId}`, role: "USER",
        isActive: true, deletedAt: null,
        employee: { id: employeeId, status: "ACTIVE", deletedAt: null },
    };
}

function employee(person: Person, managerId: number | null = null): Record<string, unknown> {
    return {
        id: person.employeeId, firstName: "สมชาย", lastName: "ใจดี", nickname: null,
        email: `employee-${person.employeeId}@example.test`, status: "ACTIVE", deletedAt: null,
        hireDate: new Date("2015-06-01T00:00:00.000Z"), createdAt: new Date("2026-01-01T00:00:00.000Z"),
        managerId, user: account(person),
    };
}

function leave(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: LEAVE_ID, employeeId: REQUESTER.employeeId, leaveType: "PERSONAL",
        startDate: FUTURE, endDate: FUTURE, period: "FULL_DAY", durationHalfDays: 2,
        holidaySnapshotId: "snapshot-1", reason: "ธุระส่วนตัว", emergencyReason: null, specialReason: null,
        overQuotaHalfDays: 0, status: "PENDING", approverId: APPROVER.employeeId, exceptionApproverId: null,
        approvalActionVersion: 1, cancellationRequestedAt: null, cancellationConfirmedAt: null,
        notTakenRequestedAt: null, notTakenConfirmedAt: null, attachments: [],
        employee: employee(REQUESTER, APPROVER.employeeId), approver: employee(APPROVER), exceptionApprover: null,
        ...overrides,
    };
}

const CREDIT = {
    id: "credit-1", employeeId: REQUESTER.employeeId, leaveType: "VACATION", year: 2031, halfDays: 10,
    reason: "ยืนยันจากสมุดลาเดิม", createdById: HR.userId, isSelfGrant: false, updatedById: null,
    createdAt: NOW, updatedAt: NOW,
};

type Handler = (request: NextRequest) => Promise<NextResponse>;
type Mutation = {
    name: string;
    action: string;
    method: "POST" | "PUT" | "PATCH";
    actor: Person;
    body: Record<string, unknown>;
    stored?: Record<string, unknown>;
};
type Case = Mutation & { channel: "DASHBOARD" | "LIFF"; handler: Handler };

const CANCELLATION = { status: "CANCELLATION_REQUESTED", cancellationRequestedAt: PAST };
const NOT_TAKEN = { status: "APPROVED", startDate: PAST, endDate: PAST };

const SHARED: readonly (Mutation & { dashboard: Handler; liff: Handler })[] = [
    {
        name: "create", action: "LEAVE_REQUEST_CREATE", method: "POST", actor: REQUESTER,
        dashboard: dashboardRequest, liff: liffRequest,
        body: {
            leaveType: "PERSONAL", startDate: "2031-05-12", endDate: "2031-05-12", period: "FULL_DAY",
            expectedRevision: "snapshot-1", reason: "ธุระส่วนตัว",
        },
    },
    {
        name: "approve", action: "LEAVE_REQUEST_APPROVE", method: "POST", actor: APPROVER,
        dashboard: dashboardDecision, liff: liffDecision, body: { leaveId: LEAVE_ID, action: "APPROVE" },
    },
    {
        name: "reject", action: "LEAVE_REQUEST_REJECT", method: "POST", actor: APPROVER,
        dashboard: dashboardDecision, liff: liffDecision,
        body: { leaveId: LEAVE_ID, action: "REJECT", reason: "งานเร่งด่วน" },
    },
    {
        name: "cancel a pending request", action: "LEAVE_REQUEST_CANCEL", method: "POST", actor: REQUESTER,
        dashboard: dashboardCancel, liff: liffCancel, body: { leaveId: LEAVE_ID, reason: "เปลี่ยนแผน" },
    },
    {
        name: "ask to cancel approved leave", action: "LEAVE_REQUEST_CANCELLATION_REQUEST", method: "POST", actor: REQUESTER,
        dashboard: dashboardCancel, liff: liffCancel, body: { leaveId: LEAVE_ID, reason: "เปลี่ยนแผน" },
        stored: { status: "APPROVED" },
    },
    {
        name: "confirm a cancellation", action: "LEAVE_REQUEST_CANCELLATION_CONFIRM", method: "PUT", actor: APPROVER,
        dashboard: dashboardCancelDecision, liff: liffCancelDecision,
        body: { leaveId: LEAVE_ID, action: "CONFIRM" }, stored: CANCELLATION,
    },
    {
        name: "reject a cancellation", action: "LEAVE_REQUEST_CANCELLATION_CONFIRM", method: "PUT", actor: APPROVER,
        dashboard: dashboardCancelDecision, liff: liffCancelDecision,
        body: { leaveId: LEAVE_ID, action: "REJECT", reason: "ต้องลาตามเดิม" }, stored: CANCELLATION,
    },
    {
        name: "report leave not taken", action: "LEAVE_REQUEST_NOT_TAKEN_REQUEST", method: "POST", actor: REQUESTER,
        dashboard: dashboardNotTaken, liff: liffNotTaken,
        body: { leaveId: LEAVE_ID, note: "มาทำงานตามปกติ" }, stored: NOT_TAKEN,
    },
    {
        name: "confirm leave not taken", action: "LEAVE_REQUEST_NOT_TAKEN_CONFIRM", method: "PUT", actor: APPROVER,
        dashboard: dashboardNotTakenConfirm, liff: liffNotTakenConfirm,
        body: { leaveId: LEAVE_ID }, stored: { ...NOT_TAKEN, notTakenRequestedAt: PAST },
    },
    {
        name: "amend the special reason", action: "LEAVE_REQUEST_SPECIAL_REASON_UPDATE", method: "PUT", actor: REQUESTER,
        dashboard: dashboardSpecialReason, liff: liffSpecialReason,
        body: { leaveId: LEAVE_ID, specialReason: "ต้องดูแลครอบครัว", expectedSpecialReason: null },
    },
];

const CASES: readonly Case[] = [
    ...SHARED.flatMap(({ dashboard, liff, ...mutation }): Case[] => [
        { ...mutation, channel: "DASHBOARD", handler: dashboard },
        { ...mutation, channel: "LIFF", handler: liff },
    ]),
    {
        name: "assign an approver", action: "EMPLOYEE_UPDATE", method: "PUT", actor: HR, channel: "DASHBOARD",
        handler: assignApprovers,
        body: { assignments: [{ employeeId: REQUESTER.employeeId, managerId: APPROVER.employeeId }] },
    },
    {
        name: "grant a carry credit", action: "LEAVE_CARRY_CREDIT_GRANT", method: "POST", actor: HR,
        channel: "DASHBOARD", handler: grantCredit,
        body: { employeeId: REQUESTER.employeeId, leaveType: "VACATION", days: 5, reason: "ยืนยันจากสมุดลาเดิม" },
    },
    {
        name: "update a carry credit", action: "LEAVE_CARRY_CREDIT_UPDATE", method: "PATCH", actor: HR,
        channel: "DASHBOARD", handler: updateCredit,
        body: {
            carryCreditId: CREDIT.id, days: 4, reason: "ยืนยันจากสมุดลาเดิม", correctionReason: "บันทึกจำนวนวันผิด",
        },
    },
];

function arrange(testCase: Case): void {
    const { actor, stored, action } = testCase;
    const session = {
        ok: true, employeeId: actor.employeeId,
        user: { id: actor.userId, role: "USER", email: `user-${actor.userId}@example.test`, name: "ผู้ใช้ทดสอบ" },
    };
    mocks.dashboardSession.mockResolvedValue(session);
    mocks.liffSession.mockResolvedValue(session);
    mocks.decide.mockImplementation(async (_actor: unknown, capability: string) =>
        capability === "leave.approver.manage" || capability === "leave.carry_credit.manage"
            ? { capability, allowed: true, scopes: ["ALL"], grants: [] }
            : { capability, allowed: false, scopes: [], grants: [], reason: "NO_APPLICABLE_GRANT" });

    db.$transaction.mockImplementation(((run: (tx: typeof db) => Promise<unknown>) => run(db)) as never);
    db.$queryRaw.mockResolvedValue([] as never);
    db.user.findFirst.mockImplementation((async ({ where }: { where: { id: number } }) => {
        const person = PEOPLE.find(({ userId }) => userId === where.id);
        return person ? account(person) : null;
    }) as never);
    const requester = { ...employee(REQUESTER, APPROVER.employeeId), manager: employee(APPROVER) };
    db.employee.findUnique.mockResolvedValue(requester as never);
    db.employee.findMany
        .mockResolvedValueOnce([employee(REQUESTER)] as never)
        .mockResolvedValue([employee(APPROVER)] as never);

    const row = leave(stored);
    db.leaveRequest.findUnique.mockResolvedValue(row as never);
    db.leaveRequest.findUniqueOrThrow.mockResolvedValue(row as never);
    db.leaveRequest.findMany.mockResolvedValue([]);
    db.leaveRequest.create.mockResolvedValue(row as never);
    db.leaveRequest.updateMany.mockResolvedValue({ count: 1 });
    db.leaveRequestIdempotency.findUnique.mockResolvedValue(null);
    db.leaveQuota.findFirst.mockResolvedValue(QUOTA as never);
    db.leaveQuota.findMany.mockResolvedValue([]);
    db.leaveQuota.update.mockResolvedValue({ ...QUOTA, usedHalfDays: 2 } as never);
    db.notification.updateMany.mockResolvedValue({ count: 1 });
    db.leaveCarryCredit.findUnique.mockResolvedValue(
        (action === "LEAVE_CARRY_CREDIT_UPDATE" ? CREDIT : null) as never,
    );
    db.leaveCarryCredit.create.mockResolvedValue(CREDIT as never);
    db.leaveCarryCredit.update.mockResolvedValue({ ...CREDIT, halfDays: 8 } as never);
}

function send({ handler, method, body }: Case, headers: Record<string, string>): Promise<NextResponse> {
    return handler(trustedNextRequest("http://localhost/api/leave", {
        method,
        headers: { "Content-Type": "application/json", "Idempotency-Key": "audit-client-metadata", ...headers },
        body: JSON.stringify(body),
    }));
}

describe.each(CASES)("$channel: $name", (testCase) => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"], now: NOW });
        vi.clearAllMocks();
        mockReset(db);
        resetMutationRateLimit();
        arrange(testCase);
    });
    afterAll(() => {
        vi.useRealTimers();
    });

    it("stores the client in the two Audit columns and nowhere else", async () => {
        const response = await send(testCase, {
            "cf-connecting-ip": CLIENT_IP, "x-forwarded-for": FORWARDED_IP, "user-agent": USER_AGENT,
        });
        const body = await response.text();

        expect(response.status, body).toBeLessThan(300);
        expect(db.auditLog.create).toHaveBeenCalledTimes(1);
        const data = db.auditLog.create.mock.calls[0]?.[0].data;
        expect(data).toMatchObject({
            action: testCase.action, userId: testCase.actor.userId, ipAddress: CLIENT_IP, userAgent: USER_AGENT,
        });
        const elsewhere = JSON.stringify([
            body, data?.details,
            db.notificationOutbox.create.mock.calls, db.notification.create.mock.calls,
            db.leaveRequest.create.mock.calls, db.leaveRequest.updateMany.mock.calls,
            db.leaveRequestIdempotency.create.mock.calls, db.leaveCarryCreditRevision.create.mock.calls,
        ]);
        expect(elsewhere).not.toContain(CLIENT_IP);
        expect(elsewhere).not.toContain(USER_AGENT);
    });

    it.each([
        ["no address header", {}],
        ["only x-forwarded-for", { "x-forwarded-for": FORWARDED_IP }],
    ] as const)("succeeds and stores a null address with %s", async (_label, headers) => {
        const response = await send(testCase, headers);

        expect(response.status, await response.text()).toBeLessThan(300);
        expect(db.auditLog.create).toHaveBeenCalledTimes(1);
        expect(db.auditLog.create.mock.calls[0]?.[0].data).toMatchObject({
            action: testCase.action, ipAddress: null, userAgent: null,
        });
    });
});
