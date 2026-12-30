import { publishTestCalendar } from "./working-calendar";
import { POST as submitLeaveRequest } from "@/app/api/leave/request/route";
import type * as LineModule from "@/modules/line";
import type { NextRequest } from "next/server";
import type * as NextServerModule from "next/server";
import { trustedNextRequest } from "@/__tests__/helpers/trusted-mutation";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildLeaveAuthorizationContext } from "../../application/authorization";
import { decideLeaveRequest } from "../../application/approvals/decision";
import { grantLeaveCarryCredit } from "../../application/carry-credit/grant";
import { updateLeaveCarryCredit } from "../../application/carry-credit/update";
import { getEmployeeLeaveQuotaProjection } from "../../application/queries/quota-projection";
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

const DEPARTMENT_NAME = "Leave Carry Credit Integration";
const DEPARTMENT_CODE = "LEAVE-CARRY-CREDIT";
const EMAIL_PREFIX = "leave-carry-credit";
const LEAVE_YEAR = 2031;
let holidaySnapshotId: string;
const GRANT_NOW = new Date(`${LEAVE_YEAR}-03-02T03:00:00.000Z`);
const VACATION_TOTAL_HALF_DAYS = 12;

type Fixture = {
    employeeId: number;
    employeeUserId: number;
    employeeUserEmail: string;
    approverEmployeeId: number;
    approverUserId: number;
    approverUserEmail: string;
    hrEmployeeId: number;
    hrUserId: number;
    hrUserEmail: string;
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
        const leaveRequests = await prisma.leaveRequest.findMany({
            where: { employeeId: { in: employeeIds } },
            select: { id: true },
        });
        const leaveIds = leaveRequests.map(({ id }) => id);
        if (leaveIds.length > 0) {
            await prisma.notificationOutbox.deleteMany({
                where: { OR: leaveIds.map((leaveId) => ({ payload: { contains: leaveId } })) },
            });
            await prisma.auditLog.deleteMany({
                where: { OR: leaveIds.map((leaveId) => ({ details: { contains: leaveId } })) },
            });
            await prisma.leaveRequest.deleteMany({ where: { id: { in: leaveIds } } });
        }
        const credits = await prisma.leaveCarryCredit.findMany({
            where: { employeeId: { in: employeeIds } },
            select: { id: true },
        });
        if (credits.length > 0) {
            await prisma.auditLog.deleteMany({
                where: { OR: credits.map(({ id }) => ({ details: { contains: id } })) },
            });
            // Test-only teardown: application code never deletes revisions.
            await prisma.leaveCarryCreditRevision.deleteMany({
                where: { carryCreditId: { in: credits.map(({ id }) => id) } },
            });
            await prisma.leaveCarryCredit.deleteMany({ where: { employeeId: { in: employeeIds } } });
        }
        await prisma.leaveQuota.deleteMany({ where: { employeeId: { in: employeeIds } } });
        await prisma.employee.updateMany({
            where: { id: { in: employeeIds } },
            data: { managerId: null },
        });
        const users = await prisma.user.findMany({
            where: { employeeId: { in: employeeIds } },
            select: { id: true },
        });
        const userIds = users.map(({ id }) => id);
        if (userIds.length > 0) {
            await prisma.userCapabilityGrant.deleteMany({ where: { userId: { in: userIds } } });
            await prisma.user.deleteMany({ where: { id: { in: userIds } } });
        }
        await prisma.employee.deleteMany({ where: { id: { in: employeeIds } } });
    }

    await prisma.department.delete({ where: { id: department.id } });
}

async function createEmployeeWithUser(
    departmentId: number,
    role: string,
    managerId?: number,
): Promise<{ employeeId: number; userId: number; userEmail: string }> {
    const employee = await prisma.employee.create({
        data: {
            firstName: "Carry",
            lastName: role,
            email: `${EMAIL_PREFIX}-${role.toLowerCase()}@integration.test`,
            position: role,
            departmentId,
            managerId,
            // Joined the year before, so vacation carries over from LEAVE_YEAR.
            hireDate: new Date(`${LEAVE_YEAR - 1}-01-01T00:00:00.000Z`),
        },
    });
    const user = await prisma.user.create({
        data: {
            email: `${EMAIL_PREFIX}-${role.toLowerCase()}-user@integration.test`,
            name: `Carry ${role}`,
            password: "integration-only",
            employeeId: employee.id,
        },
    });
    return { employeeId: employee.id, userId: user.id, userEmail: user.email };
}

async function createFixture(): Promise<Fixture> {
    const department = await prisma.department.create({
        data: { name: DEPARTMENT_NAME, code: DEPARTMENT_CODE },
    });
    const approver = await createEmployeeWithUser(department.id, "Approver");
    const requester = await createEmployeeWithUser(department.id, "Requester", approver.employeeId);
    const hr = await createEmployeeWithUser(department.id, "HR");
    await prisma.userCapabilityGrant.create({
        data: { userId: hr.userId, capabilityKey: "leave.carry_credit.manage", scope: "ALL" },
    });

    return {
        employeeId: requester.employeeId,
        employeeUserId: requester.userId,
        employeeUserEmail: requester.userEmail,
        approverEmployeeId: approver.employeeId,
        approverUserId: approver.userId,
        approverUserEmail: approver.userEmail,
        hrEmployeeId: hr.employeeId,
        hrUserId: hr.userId,
        hrUserEmail: hr.userEmail,
    };
}

function configureRequesterSession(fixture: Fixture): void {
    mocks.session.mockResolvedValue({
        ok: true,
        session: { user: { id: fixture.employeeUserId, role: "USER" } },
        user: {
            id: fixture.employeeUserId,
            role: "USER",
            email: fixture.employeeUserEmail,
            name: "Carry Requester",
        },
        employeeId: fixture.employeeId,
    });
}

function vacationRequest(idempotencyKey: string, startDate: string): NextRequest {
    return trustedNextRequest("http://localhost/api/leave/request", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
            leaveType: "VACATION",
            startDate,
            endDate: startDate,
            period: "FULL_DAY",
            expectedRevision: holidaySnapshotId,
            reason: "Carry credit concurrency leave",
        }),
    });
}

describe.sequential("legacy carry credit with real MySQL", () => {
    let fixture: Fixture;

    const hrActor = () => ({
        userEmail: fixture.hrUserEmail,
        requestMetadata: TEST_REQUEST_METADATA,
        authorization: buildLeaveAuthorizationContext(
            { id: fixture.hrUserId, role: "USER" },
            fixture.hrEmployeeId,
            "DASHBOARD",
        ),
    });
    const approverActor = () => ({
        userId: fixture.approverUserId,
        employeeId: fixture.approverEmployeeId,
        userEmail: fixture.approverUserEmail,
        name: "Carry Approver",
        requestMetadata: TEST_REQUEST_METADATA,
        authorization: buildLeaveAuthorizationContext(
            { id: fixture.approverUserId, role: "USER" },
            fixture.approverEmployeeId,
            "DASHBOARD",
        ),
    });
    const grantInput = () => ({
        employeeId: fixture.employeeId,
        leaveType: "VACATION" as const,
        days: 5,
        reason: "ตรวจสอบจากสมุดลาเดิมแล้ว",
    });
    const vacationQuota = (year = LEAVE_YEAR) => prisma.leaveQuota.findUniqueOrThrow({
        where: {
            employeeId_year_leaveType: { employeeId: fixture.employeeId, year, leaveType: "VACATION" },
        },
    });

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
        configureRequesterSession(fixture);
    });

    afterAll(async () => {
        await cleanFixture();
        vi.useRealTimers();
        await prisma.$disconnect();
    });

    it("keeps the credit when a grant races an approval for the same employee", async () => {
        const response = await submitLeaveRequest(vacationRequest("carry-approve-race", `${LEAVE_YEAR}-05-12`));
        expect(response.status).toBe(201);
        const leave = await prisma.leaveRequest.findFirstOrThrow({ where: { employeeId: fixture.employeeId } });

        const results = await Promise.allSettled([
            grantLeaveCarryCredit(hrActor(), grantInput(), GRANT_NOW),
            decideLeaveRequest(approverActor(), { leaveId: leave.id, action: "APPROVE" }),
        ]);

        expect(results.map(({ status }) => status)).toEqual(["fulfilled", "fulfilled"]);
        const quota = await vacationQuota();
        expect(quota.carryBalanceHalfDays).toBe(10);
        expect(quota.usedHalfDays).toBe(2);
        expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id: leave.id } })).status).toBe("APPROVED");
    });

    it("survives repeated concurrent grant and approval rounds without an unhandled failure", async () => {
        const rounds = 5;
        for (let round = 0; round < rounds; round += 1) {
            if (round > 0) {
                await cleanFixture();
                fixture = await createFixture();
                configureRequesterSession(fixture);
            }
            const response = await submitLeaveRequest(
                // Monday 9 to Friday 13 June: one working day per round.
                vacationRequest(`carry-approve-round-${round}`, `${LEAVE_YEAR}-06-${String(9 + round).padStart(2, "0")}`),
            );
            expect(response.status).toBe(201);
            const leave = await prisma.leaveRequest.findFirstOrThrow({ where: { employeeId: fixture.employeeId } });

            const results = await Promise.allSettled([
                decideLeaveRequest(approverActor(), { leaveId: leave.id, action: "APPROVE" }),
                grantLeaveCarryCredit(hrActor(), grantInput(), GRANT_NOW),
            ]);

            const failures = results.flatMap((result) => result.status === "rejected" ? [result.reason] : []);
            expect(failures).toEqual([]);
            expect(await vacationQuota()).toMatchObject({ carryBalanceHalfDays: 10, usedHalfDays: 2 });
            expect(await prisma.leaveCarryCreditRevision.count({
                where: { carryCredit: { employeeId: fixture.employeeId } },
            })).toBe(1);
        }
    });

    it("keeps the credit when a grant races a new leave request for the same employee", async () => {
        const [response] = await Promise.all([
            submitLeaveRequest(vacationRequest("carry-create-race", `${LEAVE_YEAR}-05-13`)),
            grantLeaveCarryCredit(hrActor(), grantInput(), GRANT_NOW),
        ]);

        expect(response.status).toBe(201);
        const quota = await vacationQuota();
        expect(quota.carryBalanceHalfDays).toBe(10);
        expect(quota.usedHalfDays).toBe(0);
        const projection = await getEmployeeLeaveQuotaProjection(fixture.employeeId, LEAVE_YEAR);
        expect(projection.find(({ leaveType }) => leaveType === "VACATION")).toMatchObject({
            effectiveTotalDays: 11,
            carryCreditDays: 5,
        });
    });

    it("updates carry without touching usage and reconciles the next year", async () => {
        await prisma.leaveQuota.create({
            data: {
                employeeId: fixture.employeeId, year: LEAVE_YEAR, leaveType: "VACATION",
                totalHalfDays: VACATION_TOTAL_HALF_DAYS, carryBalanceHalfDays: 0, usedHalfDays: 4,
            },
        });
        await prisma.leaveQuota.create({
            data: {
                employeeId: fixture.employeeId, year: LEAVE_YEAR + 1, leaveType: "VACATION",
                totalHalfDays: VACATION_TOTAL_HALF_DAYS, carryBalanceHalfDays: 8, usedHalfDays: 0,
            },
        });

        const result = await grantLeaveCarryCredit(hrActor(), grantInput(), GRANT_NOW);

        expect(result).toMatchObject({ effectiveEntitlementBeforeDays: 6, effectiveEntitlementAfterDays: 11 });
        expect(await vacationQuota()).toMatchObject({ carryBalanceHalfDays: 10, usedHalfDays: 4 });
        // closing = 12 + 10 - 4 = 18 half days carried into the next year.
        expect(await vacationQuota(LEAVE_YEAR + 1)).toMatchObject({ carryBalanceHalfDays: 18, usedHalfDays: 0 });

        const audits = await prisma.auditLog.findMany({
            where: { action: "LEAVE_CARRY_CREDIT_GRANT", details: { contains: result.credit.id } },
        });
        expect(audits).toHaveLength(1);
        expect(audits[0]?.userId).toBe(fixture.hrUserId);
        expect(JSON.parse(audits[0]?.details ?? "null")).toMatchObject({
            before: { effectiveEntitlementDays: 6 },
            after: { effectiveEntitlementDays: 11, creditDays: 5 },
            metadata: { employeeId: fixture.employeeId, leaveType: "VACATION", year: LEAVE_YEAR, isSelfGrant: false },
        });

        await updateLeaveCarryCredit(hrActor(), {
            carryCreditId: result.credit.id,
            days: 3,
            reason: "ตรวจสอบจากสมุดลาเดิมแล้ว",
            correctionReason: "บันทึกจำนวนวันผิด",
        }, GRANT_NOW);
        expect(await vacationQuota()).toMatchObject({ carryBalanceHalfDays: 6, usedHalfDays: 4 });
        expect(await vacationQuota(LEAVE_YEAR + 1)).toMatchObject({ carryBalanceHalfDays: 14 });
        expect(await prisma.auditLog.count({
            where: { action: "LEAVE_CARRY_CREDIT_UPDATE", details: { contains: result.credit.id } },
        })).toBe(1);
    });

    it("keeps an append-only revision per grant and correction without free text in audit", async () => {
        const granted = await grantLeaveCarryCredit(hrActor(), grantInput(), GRANT_NOW);
        const finalCorrection = {
            days: 4.5,
            reason: "ตรวจสอบจากทะเบียนประวัติฉบับจริง",
            correctionReason: "พบเอกสารฉบับแก้ไข",
        };
        const corrections = [
            { days: 4, reason: "ตรวจสอบจากสมุดลาเดิมแล้ว", correctionReason: "บันทึกจำนวนวันผิด" },
            finalCorrection,
        ];
        for (const correction of corrections) {
            const result = await updateLeaveCarryCredit(hrActor(), {
                carryCreditId: granted.credit.id,
                ...correction,
            }, GRANT_NOW);
            expect(result.changed).toBe(true);
        }
        const retry = await updateLeaveCarryCredit(hrActor(), {
            carryCreditId: granted.credit.id,
            ...finalCorrection,
        }, GRANT_NOW);
        expect(retry.changed).toBe(false);

        const revisions = await prisma.leaveCarryCreditRevision.findMany({
            where: { carryCreditId: granted.credit.id },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });
        expect(revisions.map(({ halfDays, reason, correctionReason, changedById }) => ({
            halfDays, reason, correctionReason, changedById,
        }))).toEqual([
            { halfDays: 10, reason: "ตรวจสอบจากสมุดลาเดิมแล้ว", correctionReason: null, changedById: fixture.hrUserId },
            { halfDays: 8, reason: "ตรวจสอบจากสมุดลาเดิมแล้ว", correctionReason: "บันทึกจำนวนวันผิด", changedById: fixture.hrUserId },
            { halfDays: 9, reason: "ตรวจสอบจากทะเบียนประวัติฉบับจริง", correctionReason: "พบเอกสารฉบับแก้ไข", changedById: fixture.hrUserId },
        ]);
        const credit = await prisma.leaveCarryCredit.findUniqueOrThrow({ where: { id: granted.credit.id } });
        const last = revisions.at(-1);
        expect({ halfDays: credit.halfDays, reason: credit.reason }).toEqual({
            halfDays: last?.halfDays, reason: last?.reason,
        });
        expect((await vacationQuota()).carryBalanceHalfDays).toBe(9);

        const audits = await prisma.auditLog.findMany({
            where: { details: { contains: granted.credit.id } },
            select: { action: true, details: true },
        });
        expect(audits.map(({ action }) => action).sort()).toEqual([
            "LEAVE_CARRY_CREDIT_GRANT",
            "LEAVE_CARRY_CREDIT_UPDATE",
            "LEAVE_CARRY_CREDIT_UPDATE",
        ]);
        for (const { details } of audits) {
            expect(details).not.toContain("ตรวจสอบจาก");
            expect(details).not.toContain("บันทึกจำนวนวันผิด");
            expect(details).not.toContain("พบเอกสารฉบับแก้ไข");
        }
    });

    it("turns a retried grant into a deterministic 409 with one credit", async () => {
        const results = await Promise.allSettled([
            grantLeaveCarryCredit(hrActor(), grantInput(), GRANT_NOW),
            grantLeaveCarryCredit(hrActor(), grantInput(), GRANT_NOW),
        ]);

        expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
        const rejected = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
        expect(rejected?.reason).toMatchObject({ statusCode: 409 });
        expect(await prisma.leaveCarryCredit.count({ where: { employeeId: fixture.employeeId } })).toBe(1);
        expect((await vacationQuota()).carryBalanceHalfDays).toBe(10);
    });
});
