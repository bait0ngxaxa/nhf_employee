import { randomUUID } from "node:crypto";
import type { LeaveType, Prisma } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/lib/db/prisma";
import { employeeAccountLifecycle } from "@/modules/auth";
import { buildEmployeeAuthorizedCommandActor, updateEmployee } from "@/modules/employee";
import { decideLeaveRequest } from "../../application/approvals/decision";
import { buildLeaveAuthorizationContext } from "../../application/authorization";
import { confirmLeaveCancellation } from "../../application/cancellation/cancellation";
import { confirmLeaveNotTaken } from "../../application/not-taken";
import { getEmployeeLeaveQuotaProjection } from "../../application/queries/quota-projection";
import { createLeaveRequest } from "../../application/requests/create-request";
import { DEFAULT_LEAVE_QUOTA_HALF_DAYS } from "../../domain/constants";
import { publishTestCalendar } from "./working-calendar";
import { TEST_REQUEST_METADATA } from "@/__tests__/helpers/request-client-metadata";

const DEPARTMENT_NAME = "Leave First Carry Year Integration";
const DEPARTMENT_CODE = "LEAVE-FIRST-CARRY-YEAR";
const EMAIL_PREFIX = "leave-first-carry-year";
const LONG_SERVING = {
    hireDate: new Date("2015-06-01T00:00:00.000Z"),
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
};
const WITHOUT_HIRE_DATE = { hireDate: null, createdAt: new Date("2027-01-15T00:00:00.000Z") };

type Account = { employeeId: number; userId: number; email: string };

let departmentId: number;
let holidaySnapshotId: string;
let approver: Account;
let hr: Account;

function assertDedicatedDatabase(): void {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.protocol !== "mysql:" || !/(?:_integration|_test)$/.test(decodeURIComponent(url.pathname.slice(1)))) {
        throw new Error("Refusing to run: DATABASE_URL is not a dedicated integration database");
    }
}

async function createAccount(
    key: string,
    data: Partial<Prisma.EmployeeUncheckedCreateInput> = {},
): Promise<Account> {
    const employee = await prisma.employee.create({
        data: {
            firstName: "Carry",
            lastName: key,
            email: `${EMAIL_PREFIX}-${key}@integration.test`,
            position: key,
            departmentId,
            ...data,
        },
    });
    const user = await prisma.user.create({
        data: {
            email: `${EMAIL_PREFIX}-${key}-user@integration.test`,
            name: `Carry ${key}`,
            password: "integration-only",
            employeeId: employee.id,
        },
    });
    return { employeeId: employee.id, userId: user.id, email: user.email };
}

const createRequester = (dates: typeof LONG_SERVING | typeof WITHOUT_HIRE_DATE): Promise<Account> =>
    createAccount("requester", { ...dates, managerId: approver.employeeId });

async function cleanFixture(): Promise<void> {
    const department = await prisma.department.findUnique({ where: { name: DEPARTMENT_NAME }, select: { id: true } });
    if (!department) return;
    const employees = await prisma.employee.findMany({ where: { departmentId: department.id }, select: { id: true } });
    const employeeIds = employees.map(({ id }) => id);
    const requests = await prisma.leaveRequest.findMany({
        where: { employeeId: { in: employeeIds } }, select: { id: true },
    });
    for (const { id } of requests) {
        await prisma.notificationOutbox.deleteMany({ where: { payload: { contains: id } } });
        await prisma.notification.deleteMany({ where: { referenceId: id } });
        await prisma.auditLog.deleteMany({ where: { details: { contains: id } } });
    }
    await prisma.leaveRequest.deleteMany({ where: { employeeId: { in: employeeIds } } });
    await prisma.leaveQuota.deleteMany({ where: { employeeId: { in: employeeIds } } });
    await prisma.auditLog.deleteMany({ where: { userEmail: { startsWith: EMAIL_PREFIX } } });
    await prisma.userCapabilityGrant.deleteMany({ where: { user: { employeeId: { in: employeeIds } } } });
    await prisma.employee.updateMany({ where: { id: { in: employeeIds } }, data: { managerId: null } });
    await prisma.user.deleteMany({ where: { employeeId: { in: employeeIds } } });
    await prisma.employee.deleteMany({ where: { id: { in: employeeIds } } });
    await prisma.department.delete({ where: { id: department.id } });
}

/** A one-day request, vacation by default; its stored duration does not depend on the calendar year. */
async function insertRequest(
    employeeId: number,
    date: string,
    data: Partial<Prisma.LeaveRequestUncheckedCreateInput> = {},
): Promise<string> {
    const request = await prisma.leaveRequest.create({
        data: {
            holidaySnapshotId,
            employeeId,
            approverId: approver.employeeId,
            leaveType: "VACATION",
            startDate: new Date(`${date}T00:00:00.000Z`),
            endDate: new Date(`${date}T00:00:00.000Z`),
            durationHalfDays: 2,
            reason: "ทดสอบยอดยกมา",
            ...data,
        },
    });
    return request.id;
}

const insertQuota = (
    employeeId: number,
    year: number,
    usedHalfDays: number,
    carryBalanceHalfDays: number,
    leaveType: LeaveType = "VACATION",
) => prisma.leaveQuota.create({
    data: {
        employeeId, year, leaveType, usedHalfDays, carryBalanceHalfDays,
        totalHalfDays: DEFAULT_LEAVE_QUOTA_HALF_DAYS[leaveType],
    },
});

const readQuota = (employeeId: number, year: number, leaveType: LeaveType = "VACATION") =>
    prisma.leaveQuota.findUniqueOrThrow({
        where: { employeeId_year_leaveType: { employeeId, year, leaveType } },
        select: { usedHalfDays: true, carryBalanceHalfDays: true },
    });

const authorizationOf = ({ userId, employeeId }: Account) =>
    buildLeaveAuthorizationContext({ id: userId, role: "USER" }, employeeId, "DASHBOARD");

const approve = (leaveId: string) => decideLeaveRequest({
    userId: approver.userId,
    employeeId: approver.employeeId,
    userEmail: approver.email,
    name: "Carry approver",
    requestMetadata: TEST_REQUEST_METADATA,
    authorization: authorizationOf(approver),
}, { leaveId, action: "APPROVE" });

async function projectedTotalDays(employeeId: number, year: number, leaveType: LeaveType = "VACATION"): Promise<number | undefined> {
    const quotas = await getEmployeeLeaveQuotaProjection(employeeId, year);
    return quotas.find((quota) => quota.leaveType === leaveType)?.effectiveTotalDays;
}

describe.sequential("first carry-over year with real MySQL", () => {
    beforeAll(async () => {
        assertDedicatedDatabase();
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2031-01-02T00:00:00.000Z"));
        await prisma.$connect();
        holidaySnapshotId = await publishTestCalendar(2031);
    });

    beforeEach(async () => {
        vi.setSystemTime(new Date("2031-01-02T00:00:00.000Z"));
        await cleanFixture();
        departmentId = (await prisma.department.create({
            data: { name: DEPARTMENT_NAME, code: DEPARTMENT_CODE },
        })).id;
        approver = await createAccount("approver");
        hr = await createAccount("hr");
        await prisma.userCapabilityGrant.create({
            data: { userId: hr.userId, capabilityKey: "employee.update", scope: "ALL" },
        });
    });

    afterAll(async () => {
        await cleanFixture();
        vi.useRealTimers();
        await prisma.$disconnect();
    });

    it("stores the 14-day maximum when a create races an approval and no row exists", async () => {
        const requester = await createRequester(LONG_SERVING);
        const leaveId = await insertRequest(requester.employeeId, "2031-05-12");

        const results = await Promise.allSettled([
            createLeaveRequest({
                id: randomUUID(),
                userId: requester.userId,
                userEmail: requester.email,
                employeeId: requester.employeeId,
                idempotencyKey: randomUUID(),
                payload: {
                    leaveType: "VACATION",
                    startDate: "2031-05-13",
                    endDate: "2031-05-13",
                    period: "FULL_DAY",
                    expectedRevision: holidaySnapshotId,
                    reason: "ทดสอบยื่นพร้อมอนุมัติ",
                },
                attachments: [],
                requestMetadata: TEST_REQUEST_METADATA,
                authorization: authorizationOf(requester),
            }),
            approve(leaveId),
        ]);

        expect(results.filter(({ status }) => status === "rejected")).toEqual([]);
        // 2027 to 2030 were unused: 24 days, limited to 20 - 6 = 14 days.
        expect(await prisma.leaveQuota.findMany({
            where: { employeeId: requester.employeeId },
            select: { year: true, usedHalfDays: true, carryBalanceHalfDays: true },
        })).toEqual([{ year: 2031, usedHalfDays: 2, carryBalanceHalfDays: 28 }]);
        expect(await projectedTotalDays(requester.employeeId, 2031)).toBe(20);
    });

    it("updates an existing 2028 row when leave of 2027 is approved", async () => {
        const requester = await createRequester(LONG_SERVING);
        await insertQuota(requester.employeeId, 2028, 0, 12);

        await approve(await insertRequest(requester.employeeId, "2027-12-20"));

        expect(await readQuota(requester.employeeId, 2027)).toEqual({ usedHalfDays: 2, carryBalanceHalfDays: 0 });
        expect(await readQuota(requester.employeeId, 2028)).toEqual({ usedHalfDays: 0, carryBalanceHalfDays: 10 });
        expect(await projectedTotalDays(requester.employeeId, 2028)).toBe(11);
    });

    it.each(["PERSONAL", "SICK"] as const)("deducts %s overuse approved in 2027 from an existing 2028 row", async (leaveType) => {
        const requester = await createRequester(LONG_SERVING);
        const totalHalfDays = DEFAULT_LEAVE_QUOTA_HALF_DAYS[leaveType];
        await insertQuota(requester.employeeId, 2027, totalHalfDays, 0, leaveType);
        await insertQuota(requester.employeeId, 2028, 0, 0, leaveType);

        await approve(await insertRequest(requester.employeeId, "2027-12-20", {
            leaveType, specialReason: "มีเหตุจำเป็นเป็นกรณีพิเศษ",
        }));

        expect(await readQuota(requester.employeeId, 2027, leaveType))
            .toEqual({ usedHalfDays: totalHalfDays + 2, carryBalanceHalfDays: 0 });
        expect(await readQuota(requester.employeeId, 2028, leaveType))
            .toEqual({ usedHalfDays: 0, carryBalanceHalfDays: -2 });
        expect(await projectedTotalDays(requester.employeeId, 2028, leaveType)).toBe(totalHalfDays / 2 - 1);
    });

    // [leave type, 2027 used before the leave is returned, 2028 carry before, 2028 carry after]
    const RETURNED_LEAVE = [
        ["VACATION", 2, 10, 12],
        ["PERSONAL", 22, -2, 0],
        ["SICK", 62, -2, 0],
    ] as const;
    it.each(RETURNED_LEAVE.flatMap((entry) => [
        [...entry, "cancelled"] as const,
        [...entry, "not taken"] as const,
    ]))("restores the 2028 carry of %s (used %i, carry %i to %i) when approved leave of 2027 is %s", async (
        leaveType, usedBefore, carryBefore, carryAfter, outcome,
    ) => {
        const requester = await createRequester(LONG_SERVING);
        await insertQuota(requester.employeeId, 2027, usedBefore, 0, leaveType);
        await insertQuota(requester.employeeId, 2028, 0, carryBefore, leaveType);
        const requestedAt = new Date("2027-11-01T03:00:00.000Z");
        vi.setSystemTime(outcome === "cancelled" ? requestedAt : new Date("2028-01-04T03:00:00.000Z"));

        if (outcome === "cancelled") {
            await confirmLeaveCancellation({
                userId: approver.userId,
                employeeId: approver.employeeId,
                role: "USER",
                requestMetadata: TEST_REQUEST_METADATA,
                authorization: authorizationOf(approver),
            }, await insertRequest(requester.employeeId, "2027-12-20", {
                leaveType, status: "CANCELLATION_REQUESTED", cancellationRequestedAt: requestedAt,
            }));
        } else {
            await confirmLeaveNotTaken({
                actor: {
                    user: { id: approver.userId, role: "USER", email: approver.email, name: "Carry approver" },
                    employeeId: approver.employeeId,
                    requestMetadata: TEST_REQUEST_METADATA,
                    authorization: authorizationOf(approver),
                },
                leaveId: await insertRequest(requester.employeeId, "2027-12-20", {
                    leaveType, status: "APPROVED", notTakenRequestedAt: new Date("2027-12-21T03:00:00.000Z"),
                }),
                allowAdminOverride: false,
            });
        }

        expect(await readQuota(requester.employeeId, 2027, leaveType))
            .toEqual({ usedHalfDays: usedBefore - 2, carryBalanceHalfDays: 0 });
        expect(await readQuota(requester.employeeId, 2028, leaveType))
            .toEqual({ usedHalfDays: 0, carryBalanceHalfDays: carryAfter });
    });

    it("commits an approval and a concurrent hire-date correction, and the screen uses the new date", async () => {
        const requester = await createRequester(WITHOUT_HIRE_DATE);
        expect(await projectedTotalDays(requester.employeeId, 2028)).toBe(6);
        const leaveId = await insertRequest(requester.employeeId, "2028-05-15");

        const [approval, correction] = await Promise.allSettled([
            approve(leaveId),
            updateEmployee(
                requester.employeeId,
                { hireDate: LONG_SERVING.hireDate },
                {
                    ...buildEmployeeAuthorizedCommandActor({ id: hr.userId, email: hr.email, role: "USER" }),
                    requestMetadata: TEST_REQUEST_METADATA,
                },
                undefined,
                employeeAccountLifecycle,
            ),
        ]);

        expect(approval.status).toBe("fulfilled");
        expect(correction).toMatchObject({ status: "fulfilled", value: { success: true } });
        const quota = await readQuota(requester.employeeId, 2028);
        expect(quota.usedHalfDays).toBe(2);
        // The stored carry is that of whichever transaction order won, never a mixture.
        expect([0, 12]).toContain(quota.carryBalanceHalfDays);
        expect(await projectedTotalDays(requester.employeeId, 2028)).toBe(12);
    });
});
