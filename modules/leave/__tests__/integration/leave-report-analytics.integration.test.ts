import { publishTestCalendar } from "@/modules/leave/__tests__/integration/working-calendar";

let holidaySnapshotId: string;
import type { LeavePeriod, LeaveStatus, LeaveType } from "@prisma/client";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/db/prisma";
import { EXPORT_LIMITS } from "@/lib/ssot/exports";
import { LEAVE_CARRY_CREDIT_CONTRIBUTION_SELECT } from "../../domain/carry-credit";
import { LeaveReportEmployeeNotFoundError, LeaveReportRowLimitError } from "../../domain/report-errors";
import { getEmployeeLeaveQuotaProjection } from "../../application/queries/quota-projection";
import { readLeaveAnalytics } from "../../infrastructure/reports/analytics-query";
import { toLeaveReportQuotaDays } from "../../infrastructure/reports/report-entitlement";
import { createLeaveReportExportXlsxResponse, getLeaveReportExportMeta } from "../../infrastructure/reports/report-export";
import { leaveAnalyticsQuerySchema } from "../../schemas/analytics";

const DEPARTMENT_NAME = "Leave Report Analytics Integration";
const DEPARTMENT_CODE = "LEAVE-REPORT-ANALYTICS";
const EMAIL_PREFIX = "leave-report-analytics";
const YEAR = 2031;

type Fixture = {
    departmentId: number;
    approverA: number;
    approverAUserId: number;
    approverB: number;
    member1: number;
    member2: number;
    exMember: number;
    otherMember: number;
    inactiveMember: number;
};

function assertDedicatedDatabase(): void {
    const rawUrl = process.env.DATABASE_URL;
    if (!rawUrl) {
        throw new Error("DATABASE_URL is required for integration tests");
    }
    const url = new URL(rawUrl);
    const databaseName = decodeURIComponent(url.pathname.slice(1));
    if (url.protocol !== "mysql:" || !/(?:_integration|_test)$/.test(databaseName)) {
        throw new Error("Refusing to run: DATABASE_URL is not a dedicated integration database");
    }
}

async function cleanFixture(): Promise<void> {
    const department = await prisma.department.findUnique({
        where: { name: DEPARTMENT_NAME },
        select: { id: true },
    });
    if (!department) return;

    const employees = await prisma.employee.findMany({
        where: { departmentId: department.id },
        select: { id: true },
    });
    const employeeIds = employees.map(({ id }) => id);
    if (employeeIds.length > 0) {
        await prisma.leaveRequest.deleteMany({ where: { employeeId: { in: employeeIds } } });
        await prisma.leaveCarryCredit.deleteMany({ where: { employeeId: { in: employeeIds } } });
        await prisma.leaveQuota.deleteMany({ where: { employeeId: { in: employeeIds } } });
        await prisma.employee.updateMany({ where: { id: { in: employeeIds } }, data: { managerId: null } });
        await prisma.user.deleteMany({ where: { employeeId: { in: employeeIds } } });
        await prisma.employee.deleteMany({ where: { id: { in: employeeIds } } });
    }
    await prisma.department.delete({ where: { id: department.id } });
}

async function createEmployee(
    departmentId: number,
    key: string,
    options: { managerId?: number; status?: "ACTIVE" | "INACTIVE" } = {},
): Promise<number> {
    const employee = await prisma.employee.create({
        data: {
            firstName: "Report",
            lastName: key,
            email: `${EMAIL_PREFIX}-${key.toLowerCase()}@integration.test`,
            position: key,
            departmentId,
            managerId: options.managerId,
            status: options.status ?? "ACTIVE",
            // Joined in the reported year, so only a legacy credit adds to the base entitlement.
            hireDate: new Date(`${YEAR}-01-01T00:00:00.000Z`),
        },
    });
    return employee.id;
}

async function createFixture(): Promise<Fixture> {
    const department = await prisma.department.create({
        data: { name: DEPARTMENT_NAME, code: DEPARTMENT_CODE },
    });
    const approverA = await createEmployee(department.id, "ApproverA");
    const approverB = await createEmployee(department.id, "ApproverB");
    const approverAUser = await prisma.user.create({
        data: {
            email: `${EMAIL_PREFIX}-approver-a-user@integration.test`,
            name: "Report Approver A",
            password: "integration-only",
            employeeId: approverA,
        },
    });
    return {
        departmentId: department.id,
        approverA,
        approverAUserId: approverAUser.id,
        approverB,
        member1: await createEmployee(department.id, "Member1", { managerId: approverA }),
        member2: await createEmployee(department.id, "Member2", { managerId: approverA }),
        // Moved to approver B after approver A approved a past request.
        exMember: await createEmployee(department.id, "ExMember", { managerId: approverB }),
        otherMember: await createEmployee(department.id, "OtherMember", { managerId: approverB }),
        inactiveMember: await createEmployee(department.id, "Inactive", { managerId: approverA, status: "INACTIVE" }),
    };
}

async function createRequest(input: {
    holidaySnapshotId?: string;
    employeeId: number;
    approverId: number;
    exceptionApproverId?: number;
    leaveType: LeaveType;
    status: LeaveStatus;
    startDate: string;
    endDate?: string;
    period?: LeavePeriod;
    durationHalfDays: number;
    overQuotaHalfDays?: number;
}): Promise<void> {
    await prisma.leaveRequest.create({
        data: {
            holidaySnapshotId: input.holidaySnapshotId ?? holidaySnapshotId,
            employeeId: input.employeeId,
            approverId: input.approverId,
            exceptionApproverId: input.exceptionApproverId,
            leaveType: input.leaveType,
            status: input.status,
            startDate: new Date(`${input.startDate}T00:00:00.000Z`),
            endDate: new Date(`${input.endDate ?? input.startDate}T00:00:00.000Z`),
            period: input.period ?? "FULL_DAY",
            durationHalfDays: input.durationHalfDays,
            overQuotaHalfDays: input.overQuotaHalfDays ?? 0,
            reason: "เหตุผลส่วนตัวที่ไม่ควรออกจากระบบ",
        },
    });
}

async function seedRequests(fixture: Fixture): Promise<void> {
    const { approverA, approverB } = fixture;
    // Thu 29 May - Wed 4 Jun 2031: 2 working days in May, 3 in June.
    await createRequest({ employeeId: fixture.member1, approverId: approverA, leaveType: "VACATION", status: "APPROVED", startDate: "2031-05-29", endDate: "2031-06-04", durationHalfDays: 10, overQuotaHalfDays: 2 });
    await createRequest({ employeeId: fixture.member1, approverId: approverA, leaveType: "SICK", status: "PENDING", startDate: "2031-06-10", durationHalfDays: 2 });
    await createRequest({ employeeId: fixture.member2, approverId: approverA, leaveType: "PERSONAL", status: "REJECTED", startDate: "2031-06-11", durationHalfDays: 2 });
    await createRequest({ employeeId: fixture.member2, approverId: approverA, leaveType: "VACATION", status: "NOT_TAKEN", startDate: "2031-06-12", durationHalfDays: 2 });
    await createRequest({ employeeId: fixture.member2, approverId: approverA, leaveType: "PERSONAL", status: "CANCELLATION_REQUESTED", startDate: "2031-07-01", period: "MORNING", durationHalfDays: 1 });
    await createRequest({ employeeId: fixture.exMember, approverId: approverA, leaveType: "VACATION", status: "APPROVED", startDate: "2031-03-03", endDate: "2031-03-04", durationHalfDays: 4 });
    await createRequest({ employeeId: fixture.otherMember, approverId: approverB, leaveType: "VACATION", status: "APPROVED", startDate: "2031-06-16", durationHalfDays: 2 });
    // Approver A only acted as exception approver: not in A's assigned report.
    await createRequest({ employeeId: fixture.otherMember, approverId: approverB, exceptionApproverId: approverA, leaveType: "SICK", status: "APPROVED", startDate: "2031-06-17", durationHalfDays: 2 });
}

function query(input: Record<string, unknown>) {
    return leaveAnalyticsQuerySchema.parse({ year: YEAR, ...input });
}

describe.sequential("Leave report analytics with real MySQL", () => {
    let fixture: Fixture;

    beforeAll(async () => {
        assertDedicatedDatabase();
        await prisma.$connect();
        holidaySnapshotId = await publishTestCalendar(2031);
    });

    beforeEach(async () => {
        await cleanFixture();
        fixture = await createFixture();
        await seedRequests(fixture);
    });

    afterAll(async () => {
        await cleanFixture();
        await prisma.$disconnect();
    });

    it("isolates the assigned view to requests submitted to the actor and the current active team", async () => {
        const result = await readLeaveAnalytics(query({ view: "assigned" }), fixture.approverA);

        expect(result.view).toBe("assigned");
        expect(result.kpis).toMatchObject({
            usedDays: 7.5,
            employeesOnLeave: 3,
            headcount: 2,
            unassignedCount: null,
            // 7.5 days over the two current team members.
            averageDaysPerEmployee: 3.75,
            pendingCount: 1,
            pendingDays: 1,
            inactiveCount: 1,
            notTakenCount: 1,
            overQuotaDays: 1,
        });
        expect(result.monthly.find(({ month }) => month === 3)?.days).toEqual({ SICK: 0, PERSONAL: 0, VACATION: 2 });
        expect(result.monthly.find(({ month }) => month === 5)?.days).toEqual({ SICK: 0, PERSONAL: 0, VACATION: 2 });
        expect(result.monthly.find(({ month }) => month === 6)?.days).toEqual({ SICK: 0, PERSONAL: 0, VACATION: 3 });
        expect(result.monthly.find(({ month }) => month === 7)?.days).toEqual({ SICK: 0, PERSONAL: 0.5, VACATION: 0 });
        expect(result.departments).toBeNull();
        expect(result.topEmployees.map(({ employeeId, days }) => [employeeId, days])).toEqual([
            [fixture.member1, 5],
            [fixture.exMember, 2],
            [fixture.member2, 0.5],
        ]);
        // No ex-team, other-team or inactive balances.
        expect(result.balances.map(({ employeeId }) => employeeId).sort()).toEqual(
            [fixture.member1, fixture.member2].sort(),
        );
        expect(JSON.stringify(result)).not.toContain("เหตุผลส่วนตัว");
        expect(result.dataQuality.mismatchedRequests).toBe(0);
    });

    it("clips cross-month allocation on real rows to the month filter", async () => {
        const result = await readLeaveAnalytics(query({ view: "assigned", fromMonth: 6, toMonth: 6 }), fixture.approverA);

        expect(result.kpis.usedDays).toBe(3);
        expect(result.monthly).toEqual([{ month: 6, days: { SICK: 0, PERSONAL: 0, VACATION: 3 } }]);
        expect(result.kpis.pendingCount).toBe(1);
        expect(result.kpis.inactiveCount).toBe(1);
        expect(result.kpis.notTakenCount).toBe(1);
        expect(result.topEmployees.map(({ employeeId }) => employeeId)).toEqual([fixture.member1]);
    });

    it("covers the whole department in the organization view, including other approvers' requests", async () => {
        const result = await readLeaveAnalytics(
            query({ view: "organization", departmentId: fixture.departmentId }),
            fixture.approverA,
        );

        expect(result.kpis.usedDays).toBe(9.5);
        // ACTIVE employees with an approver: two members, ex-member and other member. The two
        // approvers have none of their own.
        expect(result.kpis).toMatchObject({ headcount: 4, unassignedCount: 2, averageDaysPerEmployee: 2.38 });
        expect(result.balances.map(({ employeeId }) => employeeId).sort()).toEqual(
            [fixture.member1, fixture.member2, fixture.exMember, fixture.otherMember].sort(),
        );
        expect(result.kpis.vacationRemainingDays).toBe(
            result.balances.reduce((sum, row) => sum + row.balances.VACATION.remainingDays, 0),
        );
        expect(result.departments).toEqual([{ departmentId: fixture.departmentId, name: DEPARTMENT_NAME, days: 9.5 }]);
        expect(result.typeShare.find(({ leaveType }) => leaveType === "SICK")?.days).toBe(1);
        expect(result.options.departments).toEqual(
            expect.arrayContaining([{ id: fixture.departmentId, name: DEPARTMENT_NAME }]),
        );
    });

    it("keeps the history of an employee whose approver was removed, outside the headcount and the balances", async () => {
        await prisma.employee.update({ where: { id: fixture.otherMember }, data: { managerId: null } });

        const result = await readLeaveAnalytics(
            query({ view: "organization", departmentId: fixture.departmentId, employeeId: fixture.otherMember }),
            fixture.approverA,
        );

        expect(result.kpis).toMatchObject({ usedDays: 9.5, employeesOnLeave: 4, headcount: 3, unassignedCount: 3 });
        expect(result.topEmployees.map(({ employeeId, days }) => [employeeId, days])).toContainEqual([fixture.otherMember, 2]);
        expect(result.balances.map(({ employeeId }) => employeeId)).not.toContain(fixture.otherMember);
        expect(result.detail?.total).toBe(2);
        expect(result.detail?.balances?.VACATION.usedDays).toBe(1);
    });

    it("keeps an employee whose approver is no longer active", async () => {
        await prisma.employee.update({ where: { id: fixture.approverB }, data: { status: "INACTIVE" } });

        const result = await readLeaveAnalytics(
            query({ view: "organization", departmentId: fixture.departmentId }),
            fixture.approverA,
        );

        expect(result.kpis).toMatchObject({ headcount: 4, unassignedCount: 1 });
        expect(result.balances.map(({ employeeId }) => employeeId)).toContain(fixture.otherMember);
    });

    it("counts the same employees in the dashboard, the export metadata and the balance sheets", async () => {
        // One approver without an approver of their own has leave and a legacy credit.
        await createRequest({ employeeId: fixture.approverB, approverId: fixture.approverA, leaveType: "VACATION", status: "APPROVED", startDate: "2031-08-05", durationHalfDays: 2 });
        await prisma.leaveCarryCredit.createMany({
            data: [fixture.approverB, fixture.member1].map((employeeId) => ({
                employeeId, leaveType: "VACATION" as const, year: YEAR, halfDays: 2, reason: "ตรวจสอบแล้ว", createdById: fixture.approverAUserId,
            })),
        });

        for (const [view, employees, unassigned] of [["organization", 4, 2], ["assigned", 2, null]] as const) {
            const filters = query({ view, ...(view === "organization" ? { departmentId: fixture.departmentId } : {}) });
            const scope = { view, actorEmployeeId: fixture.approverA, filters };
            const dashboard = await readLeaveAnalytics(filters, fixture.approverA);
            const meta = await getLeaveReportExportMeta(scope);
            const workbook = new ExcelJS.Workbook();
            await workbook.xlsx.load(await (await createLeaveReportExportXlsxResponse(scope)).arrayBuffer());
            const names = (sheet: string): string[] => {
                const found = new Set<string>();
                workbook.getWorksheet(sheet)?.eachRow((row) => {
                    const name = String(row.getCell(1).value);
                    if (name.startsWith("Report")) found.add(name);
                });
                return [...found].sort();
            };

            expect(dashboard.kpis).toMatchObject({ headcount: employees, unassignedCount: unassigned });
            expect(meta).toMatchObject({ employeeCount: employees, unassignedCount: unassigned });
            const balanceNames = dashboard.balances.map(({ name }) => name).sort();
            expect(balanceNames).toHaveLength(employees);
            expect(names("สรุปรายคน")).toEqual(balanceNames);
            // The monthly sheet lists requests, so it keeps people outside the balances and adds up to the used days.
            expect(names("รายเดือน")).toEqual(expect.arrayContaining([expect.stringContaining(view === "organization" ? "ApproverB" : "ExMember")]));
            let monthlyTotal = 0;
            workbook.getWorksheet("รายเดือน")?.eachRow((row, number) => {
                if (number > 1) monthlyTotal += Number(row.getCell(row.cellCount).value);
            });
            expect(monthlyTotal).toBe(dashboard.kpis.usedDays);
            expect(names("ยอดลาสะสมเดิม")).toEqual(balanceNames.filter((name) => name.includes("Member1")));
        }
    });

    it("drills down only inside the view and hides ex-team balances", async () => {
        const exMember = await readLeaveAnalytics(
            query({ view: "assigned", employeeId: fixture.exMember }),
            fixture.approverA,
        );
        expect(exMember.detail).toMatchObject({ balances: null, total: 1, hasMore: false });
        expect(exMember.detail?.requests[0]).toMatchObject({ leaveType: "VACATION", durationDays: 2 });

        const member = await readLeaveAnalytics(
            query({ view: "assigned", employeeId: fixture.member1 }),
            fixture.approverA,
        );
        expect(member.detail?.balances?.VACATION).toBeDefined();
        expect(member.detail?.total).toBe(2);

        await expect(readLeaveAnalytics(
            query({ view: "assigned", employeeId: fixture.otherMember }),
            fixture.approverA,
        )).rejects.toBeInstanceOf(LeaveReportEmployeeNotFoundError);

        const organization = await readLeaveAnalytics(
            query({ view: "organization", employeeId: fixture.otherMember }),
            fixture.approverA,
        );
        expect(organization.detail?.total).toBe(2);
        expect(organization.detail?.balances).not.toBeNull();
    });

    it("keeps balances in parity with the report resolver and the quota projection, including a carry credit", async () => {
        await prisma.leaveQuota.create({
            data: {
                employeeId: fixture.member1,
                year: YEAR,
                leaveType: "VACATION",
                totalHalfDays: 12,
                carryBalanceHalfDays: 6,
                usedHalfDays: 10,
            },
        });
        await prisma.leaveCarryCredit.create({
            data: {
                employeeId: fixture.member1,
                leaveType: "VACATION",
                year: YEAR,
                halfDays: 6,
                reason: "ตรวจสอบแล้ว",
                createdById: fixture.approverAUserId,
            },
        });

        const result = await readLeaveAnalytics(query({ view: "assigned" }), fixture.approverA);
        const vacation = result.balances.find(({ employeeId }) => employeeId === fixture.member1)?.balances.VACATION;
        const projection = (await getEmployeeLeaveQuotaProjection(fixture.member1, YEAR))
            .find(({ leaveType }) => leaveType === "VACATION");
        const quotas = await prisma.leaveQuota.findMany({ where: { employeeId: fixture.member1, year: { lte: YEAR } } });
        const credits = await prisma.leaveCarryCredit.findMany({
            where: { employeeId: fixture.member1, year: { lte: YEAR } },
            select: LEAVE_CARRY_CREDIT_CONTRIBUTION_SELECT,
        });
        const employee = await prisma.employee.findUniqueOrThrow({ where: { id: fixture.member1 } });
        const resolver = toLeaveReportQuotaDays(employee, quotas, YEAR, credits)
            .find(({ leaveType }) => leaveType === "VACATION");

        expect(vacation).toEqual({ entitlementDays: 9, usedDays: 5, remainingDays: 4 });
        expect(resolver?.effectiveTotalDays).toBe(vacation?.entitlementDays);
        expect(projection).toMatchObject({
            effectiveTotalDays: vacation?.entitlementDays,
            usedDays: vacation?.usedDays,
            remainingDays: vacation?.remainingDays,
            carryCreditDays: 3,
        });
        expect(result.kpis.vacationRemainingDays).toBe(
            result.balances.reduce((sum, row) => sum + row.balances.VACATION.remainingDays, 0),
        );
    });

    it("exports both views with the right populations and free-text rule", async () => {
        const read = async (view: "assigned" | "organization"): Promise<ExcelJS.Workbook> => {
            const scope = {
                view,
                actorEmployeeId: fixture.approverA,
                filters: {
                    view,
                    year: YEAR,
                    fromMonth: 1,
                    toMonth: 12,
                    ...(view === "organization" ? { departmentId: fixture.departmentId } : {}),
                },
            };
            const response = await createLeaveReportExportXlsxResponse(scope);
            const workbook = new ExcelJS.Workbook();
            await workbook.xlsx.load(await response.arrayBuffer());
            return workbook;
        };
        const column = (sheet: ExcelJS.Worksheet | undefined, index: number): string[] => {
            const values: string[] = [];
            sheet?.eachRow((row, number) => { if (number > 1) values.push(String(row.getCell(index).value ?? "")); });
            return values;
        };
        const text = (workbook: ExcelJS.Workbook): string => {
            const parts: string[] = [];
            workbook.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => parts.push(String(cell.value)))));
            return parts.join("|");
        };

        const assigned = await read("assigned");
        expect(assigned.worksheets.map((sheet) => sheet.name)).toEqual(["สรุปรายคน", "รายเดือน", "รายละเอียดคำขอ"]);
        // Summary: current active team only (plus the total and note rows).
        expect(column(assigned.getWorksheet("สรุปรายคน"), 1).filter((name) => name.startsWith("Report"))).toHaveLength(2);
        // Detail: requests submitted to approver A, including the ex-member's.
        expect(assigned.getWorksheet("รายละเอียดคำขอ")?.rowCount).toBe(7);
        expect(text(assigned)).toContain("เหตุผลส่วนตัวที่ไม่ควรออกจากระบบ");

        const organization = await read("organization");
        expect(organization.getWorksheet("รายละเอียดคำขอ")?.rowCount).toBe(9);
        expect(text(organization)).not.toContain("เหตุผลส่วนตัวที่ไม่ควรออกจากระบบ");
        expect(column(organization.getWorksheet("สรุปรายคน"), 1).filter((name) => name.startsWith("Report"))).toHaveLength(4);

        await expect(getLeaveReportExportMeta({
            view: "assigned",
            actorEmployeeId: fixture.approverA,
            filters: { view: "assigned", year: YEAR, fromMonth: 1, toMonth: 12 },
        })).resolves.toMatchObject({ requestCount: 6, employeeCount: 2, maxRows: EXPORT_LIMITS.leave.maxRows });
    });

    it("allocates pending days identically in the dashboard and the exported summary, per historical snapshot", async () => {
        // Wed 30 Apr - Mon 5 May 2031. Only the first request's snapshot closes Fri 2 May.
        const closedFriday = await publishTestCalendar(YEAR, ["2031-05-02"]);
        // Restore the suite calendar: the active snapshot now differs from the first request's.
        const active = await publishTestCalendar(YEAR);
        const pending = {
            approverId: fixture.approverA, leaveType: "SICK", status: "PENDING",
            startDate: "2031-04-30", endDate: "2031-05-05",
        } as const;
        await createRequest({ ...pending, employeeId: fixture.member1, holidaySnapshotId: closedFriday, durationHalfDays: 6 });
        await createRequest({ ...pending, employeeId: fixture.member2, holidaySnapshotId: active, durationHalfDays: 8 });

        for (const view of ["assigned", "organization"] as const) {
            for (const [fromMonth, toMonth, days] of [[4, 4, 2], [5, 5, 5], [4, 5, 7], [1, 12, 8]] as const) {
                const filters = query({
                    view, fromMonth, toMonth,
                    ...(view === "organization" ? { departmentId: fixture.departmentId } : {}),
                });
                const dashboard = await readLeaveAnalytics(filters, fixture.approverA);
                const response = await createLeaveReportExportXlsxResponse({ view, actorEmployeeId: fixture.approverA, filters });
                const workbook = new ExcelJS.Workbook();
                await workbook.xlsx.load(await response.arrayBuffer());
                const sheet = workbook.getWorksheet("สรุปรายคน");
                const headers = sheet?.getRow(1).values;
                const column = Array.isArray(headers) ? headers.indexOf("วันลารออนุมัติ") : -1;
                let total: unknown;
                sheet?.eachRow((row) => {
                    if (String(row.getCell(1).value).startsWith("รวมทั้ง")) total = row.getCell(column).value;
                });
                expect(dashboard.kpis.pendingDays).toBe(days);
                expect(total).toBe(days);
                expect(dashboard.dataQuality.mismatchedRequests).toBe(0);
            }
        }
    });

    it("fails with a row-cap error instead of truncating", async () => {
        const maxRows = EXPORT_LIMITS.leave.maxRows;
        await prisma.leaveRequest.createMany({
            data: Array.from({ length: maxRows }, () => ({
                holidaySnapshotId,
                employeeId: fixture.member2,
                approverId: fixture.approverA,
                leaveType: "PERSONAL" as const,
                status: "REJECTED" as const,
                startDate: new Date("2031-08-04T00:00:00.000Z"),
                endDate: new Date("2031-08-04T00:00:00.000Z"),
                durationHalfDays: 2,
                reason: "bulk",
            })),
        });

        await expect(readLeaveAnalytics(query({ view: "assigned" }), fixture.approverA))
            .rejects.toBeInstanceOf(LeaveReportRowLimitError);
        // A narrower filter stays readable.
        await expect(readLeaveAnalytics(query({ view: "assigned", toMonth: 7 }), fixture.approverA))
            .resolves.toMatchObject({ kpis: { usedDays: 7.5 } });
    });
});
