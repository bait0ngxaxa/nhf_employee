import { randomUUID } from "node:crypto";
import { publishTestCalendar } from "./working-calendar";
import { PUT as dashboardAmend } from "@/app/api/leave/special-reason/route";
import { PUT as liffAmend } from "@/app/api/line/leave/special-reason/route";
import type * as LineModule from "@/modules/line";
import { NextRequest } from "next/server";
import type * as NextServerModule from "next/server";
import { trustedNextRequest } from "@/__tests__/helpers/trusted-mutation";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { amendPendingLeaveSpecialReason } from "../../application/requests/amend-special-reason";
import { buildLeaveAuthorizationContext } from "../../application/authorization";
import { decideLeaveRequest } from "../../application/approvals/decision";
import { createLeaveRequest } from "../../application/requests/create-request";
import { LEAVE_REQUEST_MESSAGES } from "../../application/requests/create-request-errors";
import { getEmployeeLeaveQuotaProjection } from "../../application/queries/quota-projection";
import { POST as decideLeave } from "@/app/api/leave/decision/route";
import { POST as submitLeaveRequest } from "@/app/api/leave/request/route";
import { prisma } from "@/lib/db/prisma";
import { resetMutationRateLimit } from "@/lib/security/mutation-rate-limit";
import { TEST_REQUEST_METADATA } from "@/__tests__/helpers/request-client-metadata";

const mocks = vi.hoisted(() => ({
    session: vi.fn(),
    liffSession: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
    const actual = await importOriginal<typeof NextServerModule>();
    return {
        ...actual,
        // Verify persisted outbox intent without dispatching external notifications.
        after: vi.fn(),
    };
});

vi.mock("@/lib/auth/workforce", () => ({
    requireActiveWorkforceSession: mocks.session,
}));

vi.mock("@/modules/line", async (original) => ({
    ...await original<typeof LineModule>(),
    requireLiffWorkforceSession: mocks.liffSession,
}));

const DEPARTMENT_NAME = "Leave Quota Concurrency Integration";
const DEPARTMENT_CODE = "LEAVE-QUOTA-CONCURRENCY";
const LEAVE_YEAR = 2031;
/** Personal leave carries nothing into the year an employee joins. */
const JOINED_IN_LEAVE_YEAR = new Date(`${LEAVE_YEAR}-01-01T00:00:00.000Z`);
let holidaySnapshotId: string;

type Requester = {
    employeeId: number;
    employeeUserEmail: string;
    employeeUserId: number;
};

type Fixture = Requester & {
    approverId: number;
    departmentId: number;
};

function assertDedicatedDatabase(): void {
    const rawUrl = process.env.DATABASE_URL;
    if (!rawUrl) {
        throw new Error("DATABASE_URL is required for integration tests");
    }

    const url = new URL(rawUrl);
    const databaseName = decodeURIComponent(url.pathname.slice(1));
    if (
        url.protocol !== "mysql:"
        || !/(?:_integration|_test)$/.test(databaseName)
    ) {
        throw new Error(
            "Refusing to run: DATABASE_URL is not a dedicated integration database",
        );
    }
}

async function cleanLeaveRows(employeeIds: number[]): Promise<void> {
    const leaveRequests = await prisma.leaveRequest.findMany({
        where: { employeeId: { in: employeeIds } },
        select: { id: true },
    });
    const leaveIds = leaveRequests.map(({ id }) => id);

    if (leaveIds.length > 0) {
        await prisma.notificationOutbox.deleteMany({
            where: {
                OR: leaveIds.map((leaveId) => ({
                    payload: { contains: leaveId },
                })),
            },
        });
        await prisma.auditLog.deleteMany({
            where: {
                OR: leaveIds.map((leaveId) => ({
                    details: { contains: leaveId },
                })),
            },
        });
        // Idempotency rows are removed by the cascade.
        await prisma.leaveRequest.deleteMany({
            where: { id: { in: leaveIds } },
        });
    }

    await prisma.leaveQuota.deleteMany({
        where: { employeeId: { in: employeeIds } },
    });
}

async function cleanFixture(): Promise<void> {
    const department = await prisma.department.findUnique({
        where: { name: DEPARTMENT_NAME },
        select: { id: true },
    });
    if (!department) {
        return;
    }

    const employees = await prisma.employee.findMany({
        where: { departmentId: department.id },
        select: { id: true },
    });
    const employeeIds = employees.map(({ id }) => id);

    if (employeeIds.length > 0) {
        await cleanLeaveRows(employeeIds);
        await prisma.employee.updateMany({
            where: { id: { in: employeeIds } },
            data: { managerId: null },
        });
        await prisma.user.deleteMany({
            where: { employeeId: { in: employeeIds } },
        });
        await prisma.employee.deleteMany({
            where: { id: { in: employeeIds } },
        });
    }

    await prisma.department.delete({ where: { id: department.id } });
}

async function createFixture(): Promise<Fixture> {
    const department = await prisma.department.create({
        data: {
            name: DEPARTMENT_NAME,
            code: DEPARTMENT_CODE,
        },
    });
    const approver = await prisma.employee.create({
        data: {
            firstName: "Quota",
            lastName: "Approver",
            email: "leave-quota-concurrency-approver@integration.test",
            position: "Manager",
            departmentId: department.id,
        },
    });
    const employee = await prisma.employee.create({
        data: {
            firstName: "Quota",
            lastName: "Requester",
            email: "leave-quota-concurrency-requester@integration.test",
            position: "Employee",
            departmentId: department.id,
            managerId: approver.id,
            hireDate: JOINED_IN_LEAVE_YEAR,
        },
    });
    await prisma.user.create({
        data: {
            email: "leave-quota-concurrency-approver-user@integration.test",
            name: "Quota Approver",
            password: "integration-only",
            employeeId: approver.id,
        },
    });
    const employeeUser = await prisma.user.create({
        data: {
            email: "leave-quota-concurrency-requester-user@integration.test",
            name: "Quota Requester",
            password: "integration-only",
            employeeId: employee.id,
        },
    });

    return {
        employeeId: employee.id,
        employeeUserEmail: employeeUser.email,
        employeeUserId: employeeUser.id,
        approverId: approver.id,
        departmentId: department.id,
    };
}

// Created one after another, so that the employee and user IDs are consecutive.
async function createFirstTimeRequesters(
    fixture: Fixture,
    count: number,
): Promise<Requester[]> {
    const requesters: Requester[] = [];
    for (let index = 0; index < count; index += 1) {
        const employee = await prisma.employee.create({
            data: {
                firstName: "Quota",
                lastName: `First Time ${index}`,
                email: `leave-quota-concurrency-first-${index}@integration.test`,
                position: "Employee",
                departmentId: fixture.departmentId,
                managerId: fixture.approverId,
                hireDate: JOINED_IN_LEAVE_YEAR,
            },
        });
        const user = await prisma.user.create({
            data: {
                email: `leave-quota-concurrency-first-${index}-user@integration.test`,
                name: `Quota First Time ${index}`,
                password: "integration-only",
                employeeId: employee.id,
            },
        });
        requesters.push({
            employeeId: employee.id,
            employeeUserEmail: user.email,
            employeeUserId: user.id,
        });
    }
    return requesters;
}

// Calls the command directly, because the route has a rate limit.
function submitLeave(
    requester: Requester,
    leaveType: "PERSONAL" | "SICK",
): ReturnType<typeof createLeaveRequest> {
    return createLeaveRequest({
        id: randomUUID(),
        userId: requester.employeeUserId,
        userEmail: requester.employeeUserEmail,
        employeeId: requester.employeeId,
        idempotencyKey: randomUUID(),
        payload: {
            leaveType,
            startDate: "2031-05-12",
            endDate: "2031-05-12",
            period: "FULL_DAY",
            expectedRevision: holidaySnapshotId,
            reason: "Concurrent first-time leave",
        },
        attachments: [],
        requestMetadata: TEST_REQUEST_METADATA,
        authorization: buildLeaveAuthorizationContext(
            { id: requester.employeeUserId, role: "USER" },
            requester.employeeId,
            "DASHBOARD",
        ),
    });
}

function configureSession(fixture: Fixture): void {
    mocks.session.mockResolvedValue({
        ok: true,
        session: {
            user: { id: fixture.employeeUserId, role: "USER" },
        },
        user: {
            id: fixture.employeeUserId,
            role: "USER",
            email: fixture.employeeUserEmail,
            name: "Quota Requester",
        },
        employeeId: fixture.employeeId,
    });
}

function createRequest(
    idempotencyKey: string,
    startDate: string,
    headers: Record<string, string> = {},
): NextRequest {
    return trustedNextRequest("http://localhost/api/leave/request", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
            ...headers,
        },
        body: JSON.stringify({
            leaveType: "PERSONAL",
            startDate,
            endDate: startDate,
            period: "FULL_DAY",
            expectedRevision: holidaySnapshotId,
            reason: "Concurrent non-overlapping leave",
        }),
    });
}

describe.sequential("leave quota creation concurrency with real MySQL", () => {
    let fixture: Fixture;

    beforeAll(async () => {
        assertDedicatedDatabase();
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2031-01-02T00:00:00Z"));
        await prisma.$connect();
        holidaySnapshotId = await publishTestCalendar(LEAVE_YEAR);
    });

    beforeEach(async () => {
        vi.clearAllMocks();
        resetMutationRateLimit();
        await cleanFixture();
        fixture = await createFixture();
        configureSession(fixture);
    });

    afterAll(async () => {
        await cleanFixture();
        vi.useRealTimers();
        await prisma.$disconnect();
    });

    it("concurrent quota reads do not initialize rows and retain signed carry", async () => {
        await prisma.employee.update({
            where: { id: fixture.employeeId },
            data: { hireDate: new Date("2015-06-01T00:00:00.000Z") },
        });
        await prisma.leaveQuota.create({ data: {
            employeeId: fixture.employeeId, year: 2029, leaveType: "PERSONAL",
            totalHalfDays: 20, usedHalfDays: 45, carryBalanceHalfDays: 0,
        } });
        const before = await prisma.leaveQuota.findMany({ where: { employeeId: fixture.employeeId } });
        const projections = await Promise.all(Array.from({ length: 5 }, () => getEmployeeLeaveQuotaProjection(fixture.employeeId, 2031)));
        expect(projections[0].find((quota) => quota.leaveType === "PERSONAL")).toMatchObject({ carryBalanceDays: -2.5, remainingDays: 7.5 });
        expect(await prisma.leaveQuota.findMany({ where: { employeeId: fixture.employeeId } })).toEqual(before);
    });

    async function submitPair(initialUsedHalfDays = 0): Promise<string[]> {
        if (initialUsedHalfDays > 0) {
            await prisma.leaveQuota.create({ data: {
                employeeId: fixture.employeeId, year: LEAVE_YEAR, leaveType: "PERSONAL",
                totalHalfDays: 20, carryBalanceHalfDays: 0, usedHalfDays: initialUsedHalfDays,
            } });
        }
        for (const [index, date] of ["2031-05-12", "2031-05-13"].entries()) {
            const response = await submitLeaveRequest(createRequest(`pending-pair-${index}`, date));
            expect(response.status).toBe(201);
        }
        const requests = await prisma.leaveRequest.findMany({ where: { employeeId: fixture.employeeId }, orderBy: { startDate: "asc" } });
        expect(requests.every((request) => request.status === "PENDING")).toBe(true);
        expect((await prisma.leaveQuota.findFirstOrThrow({ where: { employeeId: fixture.employeeId, year: LEAVE_YEAR, leaveType: "PERSONAL" } })).usedHalfDays).toBe(initialUsedHalfDays);
        return requests.map((request) => request.id);
    }

    async function approverActor() {
        const employee = await prisma.employee.findUniqueOrThrow({ where: { id: fixture.employeeId }, include: { manager: { include: { user: true } } } });
        const manager = employee.manager;
        if (!manager?.user) throw new Error("Missing approver fixture");
        return { userId: manager.user.id, employeeId: manager.id, userEmail: manager.user.email, name: manager.user.name, requestMetadata: TEST_REQUEST_METADATA, authorization: buildLeaveAuthorizationContext(manager.user, manager.id, "DASHBOARD") };
    }

    function requesterActor(channel: "DASHBOARD" | "LIFF_SELF_SERVICE" = "DASHBOARD") {
        return { userEmail: fixture.employeeUserEmail, requestMetadata: TEST_REQUEST_METADATA, authorization: buildLeaveAuthorizationContext({ id: fixture.employeeUserId, role: "USER" }, fixture.employeeId, channel) };
    }

    it("stores the client of a create and an approval, and replays a retry from another address", async () => {
        const submit = (ip: string) => submitLeaveRequest(createRequest("audit-client-replay", "2031-05-12", {
            "cf-connecting-ip": ip, "user-agent": "requester-agent",
        }));
        expect((await submit("203.0.113.10")).status).toBe(201);
        expect((await submit("203.0.113.20")).status).toBe(200);
        const { id } = await prisma.leaveRequest.findFirstOrThrow({ where: { employeeId: fixture.employeeId } });

        const approver = await approverActor();
        mocks.session.mockResolvedValue({
            ok: true,
            user: { id: approver.userId, role: "USER", email: approver.userEmail, name: approver.name },
            employeeId: approver.employeeId,
        });
        expect((await decideLeave(trustedNextRequest("http://localhost/api/leave/decision", {
            method: "POST",
            headers: { "Content-Type": "application/json", "cf-connecting-ip": "2001:db8::30", "user-agent": "approver-agent" },
            body: JSON.stringify({ leaveId: id, action: "APPROVE" }),
        }))).status).toBe(200);

        expect(await prisma.auditLog.findMany({
            where: { entityType: "LeaveRequest", details: { contains: id } },
            select: { action: true, ipAddress: true, userAgent: true },
            orderBy: { id: "asc" },
        })).toEqual([
            { action: "LEAVE_REQUEST_CREATE", ipAddress: "203.0.113.10", userAgent: "requester-agent" },
            { action: "LEAVE_REQUEST_APPROVE", ipAddress: "2001:db8::30", userAgent: "approver-agent" },
        ]);
    });

    it("A: pending requests consume nothing and both approve within entitlement", async () => {
        const ids = await submitPair();
        const actor = await approverActor();
        for (const leaveId of ids) await decideLeaveRequest(actor, { leaveId, action: "APPROVE" });
        expect((await prisma.leaveQuota.findFirstOrThrow({ where: { employeeId: fixture.employeeId, year: LEAVE_YEAR, leaveType: "PERSONAL" } })).usedHalfDays).toBe(4);
    });

    it.each(["DASHBOARD", "LIFF_SELF_SERVICE"] as const)("B/F: %s recovers from pending quota collision with one audited amendment", async (channel) => {
        const ids = await submitPair(18);
        const actor = await approverActor();
        await decideLeaveRequest(actor, { leaveId: ids[0], action: "APPROVE" });
        await expect(decideLeaveRequest(actor, { leaveId: ids[1], action: "APPROVE" })).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("ผู้ยื่นคำขอ") });
        expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id: ids[1] } })).status).toBe("PENDING");
        expect((await prisma.leaveQuota.findFirstOrThrow({ where: { employeeId: fixture.employeeId, year: LEAVE_YEAR, leaveType: "PERSONAL" } })).usedHalfDays).toBe(20);
        const before = await prisma.leaveRequest.findUniqueOrThrow({ where: { id: ids[1] } });
        const amendment = { leaveId: ids[1], specialReason: "มีเหตุจำเป็นต้องดูแลครอบครัว", expectedSpecialReason: null };
        await amendPendingLeaveSpecialReason(requesterActor(channel), amendment);
        await amendPendingLeaveSpecialReason(requesterActor(channel), amendment);
        const after = await prisma.leaveRequest.findUniqueOrThrow({ where: { id: ids[1] } });
        expect(after).toEqual({ ...before, specialReason: amendment.specialReason, updatedAt: after.updatedAt });
        const audits = await prisma.auditLog.findMany({ where: { action: "LEAVE_REQUEST_SPECIAL_REASON_UPDATE", details: { contains: ids[1] } } });
        expect(audits).toHaveLength(1);
        expect(audits[0].userId).toBe(fixture.employeeUserId);
        expect(audits[0].details).not.toContain(amendment.specialReason);
        expect(JSON.parse(audits[0].details ?? "null")).toMatchObject({
            before: { status: "PENDING", hasSpecialReason: false },
            after: { status: "PENDING", hasSpecialReason: true },
            metadata: { leaveRequestId: ids[1], changedField: "specialReason", changeType: "ADDED" },
        });
        await expect(decideLeaveRequest(actor, { leaveId: ids[1], action: "APPROVE", expectedSpecialReason: null })).rejects.toMatchObject({ statusCode: 409 });
        await decideLeaveRequest(actor, { leaveId: ids[1], action: "APPROVE", expectedSpecialReason: amendment.specialReason });
        expect((await prisma.leaveQuota.findFirstOrThrow({ where: { employeeId: fixture.employeeId, year: LEAVE_YEAR, leaveType: "PERSONAL" } })).usedHalfDays).toBe(22);
        expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id: ids[1] } })).overQuotaHalfDays).toBe(2);
    });

    it("C: simultaneous amendment and approval serialize without losing or double-deducting", async () => {
        const [leaveId] = await submitPair();
        const actor = await approverActor();
        const results = await Promise.allSettled([
            amendPendingLeaveSpecialReason(requesterActor(), { leaveId, specialReason: "มีเหตุจำเป็นเป็นกรณีพิเศษ", expectedSpecialReason: null }),
            decideLeaveRequest(actor, { leaveId, action: "APPROVE" }),
        ]);
        expect(results[1].status).toBe("fulfilled");
        const request = await prisma.leaveRequest.findUniqueOrThrow({ where: { id: leaveId } });
        expect(request.status).toBe("APPROVED");
        if (results[0].status === "fulfilled") expect(request.specialReason).toBe("มีเหตุจำเป็นเป็นกรณีพิเศษ");
        else expect(results[0].reason).toMatchObject({ statusCode: 409 });
        await expect(decideLeaveRequest(actor, { leaveId, action: "APPROVE" })).rejects.toMatchObject({ statusCode: 409 });
        expect((await prisma.leaveQuota.findFirstOrThrow({ where: { employeeId: fixture.employeeId, year: LEAVE_YEAR, leaveType: "PERSONAL" } })).usedHalfDays).toBe(2);
    });

    it("C: over-quota approval racing amendment uses the committed reason or rolls back", async () => {
        const [leaveId] = await submitPair();
        await prisma.leaveQuota.updateMany({ where: { employeeId: fixture.employeeId, year: LEAVE_YEAR, leaveType: "PERSONAL" }, data: { usedHalfDays: 20 } });
        const actor = await approverActor();
        const results = await Promise.allSettled([
            amendPendingLeaveSpecialReason(requesterActor(), { leaveId, specialReason: "มีเหตุจำเป็นเป็นกรณีพิเศษ", expectedSpecialReason: null }),
            decideLeaveRequest(actor, { leaveId, action: "APPROVE" }),
        ]);
        expect(results[0].status).toBe("fulfilled");
        if (results[1].status === "rejected") {
            expect(results[1].reason).toMatchObject({ statusCode: 409 });
            expect((await prisma.leaveQuota.findFirstOrThrow({ where: { employeeId: fixture.employeeId, year: LEAVE_YEAR, leaveType: "PERSONAL" } })).usedHalfDays).toBe(20);
            await decideLeaveRequest(actor, { leaveId, action: "APPROVE" });
        }
        const request = await prisma.leaveRequest.findUniqueOrThrow({ where: { id: leaveId } });
        expect(request.status).toBe("APPROVED");
        expect(request.specialReason).toBe("มีเหตุจำเป็นเป็นกรณีพิเศษ");
        expect((await prisma.leaveQuota.findFirstOrThrow({ where: { employeeId: fixture.employeeId, year: LEAVE_YEAR, leaveType: "PERSONAL" } })).usedHalfDays).toBe(22);
    });

    it.each(["DASHBOARD", "LIFF_SELF_SERVICE"] as const)("D/E/F: %s amendment route enforces owner, input, PENDING and retry semantics in MySQL", async (channel) => {
        const [leaveId] = await submitPair();
        const put = channel === "DASHBOARD" ? dashboardAmend : liffAmend;
        const session = channel === "DASHBOARD" ? mocks.session : mocks.liffSession;
        const requesterSession = await mocks.session();
        session.mockResolvedValue(requesterSession);
        const request = (extra: Record<string, unknown> = {}) => new NextRequest(`http://localhost/api/${channel === "DASHBOARD" ? "" : "line/"}leave/special-reason`, {
            method: "PUT", headers: { Origin: "http://localhost", "X-Requested-With": "XMLHttpRequest", "Content-Type": "application/json" },
            body: JSON.stringify({ leaveId, specialReason: "มีเหตุจำเป็นต้องดูแลครอบครัว", expectedSpecialReason: null, ...extra }),
        });
        const other = await approverActor();
        session.mockResolvedValue({ ok: true, user: { id: other.userId, role: "USER", email: other.userEmail }, employeeId: other.employeeId });
        expect((await put(request())).status).toBe(404);
        session.mockResolvedValue(requesterSession);
        expect((await put(request({ employeeId: other.employeeId }))).status).toBe(400);
        expect((await put(request({ specialReason: "1234" }))).status).toBe(400);
        expect((await put(request({ specialReason: "x".repeat(1001) }))).status).toBe(400);
        expect((await put(request())).status).toBe(200);
        expect((await put(request())).status).toBe(200);
        expect(await prisma.auditLog.count({ where: { action: "LEAVE_REQUEST_SPECIAL_REASON_UPDATE", details: { contains: leaveId } } })).toBe(1);
        for (const status of ["APPROVED", "REJECTED", "CANCELLED", "CANCELLATION_REQUESTED", "NOT_TAKEN", "CANCELLED_AFTER_APPROVAL"] as const) {
            await prisma.leaveRequest.update({ where: { id: leaveId }, data: { status } });
            expect((await put(request())).status).toBe(409);
        }
        expect((await prisma.leaveQuota.findFirstOrThrow({ where: { employeeId: fixture.employeeId, year: LEAVE_YEAR, leaveType: "PERSONAL" } })).usedHalfDays).toBe(0);
    });

    it("creates one quota for concurrent non-overlapping requests with different keys", async () => {
        const quotaBefore = await prisma.leaveQuota.count({
            where: {
                employeeId: fixture.employeeId,
                year: LEAVE_YEAR,
                leaveType: "PERSONAL",
            },
        });
        expect(quotaBefore).toBe(0);

        const responses = await Promise.all([
            submitLeaveRequest(createRequest(
                "leave-quota-concurrency-first",
                "2031-05-12",
            )),
            submitLeaveRequest(createRequest(
                "leave-quota-concurrency-second",
                "2031-05-13",
            )),
        ]);

        expect(responses.map((response) => response.status)).toEqual([201, 201]);

        const quotaRows = await prisma.leaveQuota.findMany({
            where: {
                employeeId: fixture.employeeId,
                year: LEAVE_YEAR,
                leaveType: "PERSONAL",
            },
            select: {
                id: true,
                totalHalfDays: true,
                carryBalanceHalfDays: true,
                usedHalfDays: true,
            },
        });
        expect(quotaRows).toEqual([
            expect.objectContaining({
                totalHalfDays: 20,
                carryBalanceHalfDays: 0,
                usedHalfDays: 0,
            }),
        ]);

        await expect(
            prisma.leaveRequest.count({ where: { employeeId: fixture.employeeId } }),
        ).resolves.toBe(2);
        await expect(
            prisma.leaveRequestIdempotency.count({
                where: { userId: fixture.employeeUserId },
            }),
        ).resolves.toBe(2);
    });

    it.each(["PERSONAL", "SICK"] as const)("accepts every %s request when ten first-time employees submit at once", async (leaveType) => {
        const requesters = await createFirstTimeRequesters(fixture, 10);
        const employeeIds = requesters.map(({ employeeId }) => employeeId);
        expect(employeeIds).toEqual(employeeIds.map((_, index) => employeeIds[0] + index));

        for (let round = 0; round < 5; round += 1) {
            await cleanLeaveRows(employeeIds);

            const results = await Promise.allSettled(requesters.map((requester) => submitLeave(requester, leaveType)));

            expect(results.filter(({ status }) => status === "rejected")).toEqual([]);
            const requests = await prisma.leaveRequest.findMany({
                where: { employeeId: { in: employeeIds } },
                select: { employeeId: true },
                orderBy: { employeeId: "asc" },
            });
            expect(requests).toEqual(employeeIds.map((employeeId) => ({ employeeId })));
            const quotas = await prisma.leaveQuota.findMany({
                where: { employeeId: { in: employeeIds } },
                select: { employeeId: true, leaveType: true, year: true },
                orderBy: { employeeId: "asc" },
            });
            expect(quotas).toEqual(employeeIds.map((employeeId) => ({
                employeeId,
                leaveType,
                year: LEAVE_YEAR,
            })));
        }
    });

    it.each(["PERSONAL", "SICK"] as const)("accepts one of five simultaneous %s requests by one employee for the same day", async (leaveType) => {
        for (let round = 0; round < 5; round += 1) {
            await cleanLeaveRows([fixture.employeeId]);

            const results = await Promise.allSettled(
                Array.from({ length: 5 }, () => submitLeave(fixture, leaveType)),
            );

            expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
            expect(results.filter(({ status }) => status === "rejected")).toEqual(
                Array.from({ length: 4 }, () => ({
                    status: "rejected",
                    reason: expect.objectContaining({
                        statusCode: 409,
                        message: LEAVE_REQUEST_MESSAGES.overlapConflict,
                    }),
                })),
            );
            await expect(
                prisma.leaveRequest.count({ where: { employeeId: fixture.employeeId } }),
            ).resolves.toBe(1);
        }
    });
});
