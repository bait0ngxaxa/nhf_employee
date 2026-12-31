import { historicalCalendars } from "../holidays/snapshots";
import { EmployeeStatus, Prisma, type LeaveType } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { EXPORT_LIMITS } from "@/lib/ssot/exports";
import { ALL_LEAVE_TYPES } from "@/modules/leave/domain/constants";
import {
    aggregateLeaveAnalytics,
    averageDaysPerEmployee,
    rankTopLeaveEmployees,
    type LeaveAnalyticsEmployee,
    type LeaveAnalyticsRequest,
    type LeaveBalanceByType,
} from "@/modules/leave/domain/analytics";
import type {
    LeaveAnalyticsDetail,
    LeaveAnalyticsEmployeeSummary,
    LeaveAnalyticsResponse,
    LeaveBalanceDaysByType,
} from "@/modules/leave/domain/analytics-response";
import { signedHalfDaysToDays } from "@/modules/leave/domain/half-days";
import { getCurrentLeaveYear, getLeaveYearFromDateValue } from "@/modules/leave/domain/quota-year";
import {
    LeaveReportEmployeeNotFoundError,
    LeaveReportRowLimitError,
} from "@/modules/leave/domain/report-errors";
import {
    LEAVE_ANALYTICS_DETAIL_PAGE_SIZE,
    leaveReportingPeriod,
    type LeaveAnalyticsQuery,
} from "@/modules/leave/schemas/analytics";
import {
    countUnassignedEmployees,
    createBalancePopulationWhere,
    createReportRequestWhere,
    LEAVE_REPORT_EMPLOYEE_IDENTITY_SELECT,
    loadLeaveBalancePopulation,
    toLeaveReportEmployeeIdentity,
    type LeaveBalanceEmployee,
    type LeaveReportEmployeeIdentity,
    type LeaveReportScope,
} from "./report-scope";

/** Columns needed for aggregation only: no free text is read. */
const ANALYTICS_REQUEST_SELECT = {
    id: true,
    employeeId: true,
    leaveType: true,
    status: true,
    startDate: true,
    endDate: true,
    period: true,
    holidaySnapshotId: true,
    durationHalfDays: true,
    overQuotaHalfDays: true,
} as const satisfies Prisma.LeaveRequestSelect;

const days = (halfDays: number): number => signedHalfDaysToDays(halfDays);

function toBalanceDays(balances: Record<LeaveType, LeaveBalanceByType>): LeaveBalanceDaysByType {
    const entries = ALL_LEAVE_TYPES.map((leaveType) => [leaveType, {
        entitlementDays: days(balances[leaveType].entitlementHalfDays),
        usedDays: days(balances[leaveType].usedHalfDays),
        remainingDays: days(balances[leaveType].remainingHalfDays),
    }] as const);
    return Object.fromEntries(entries) as LeaveBalanceDaysByType;
}

function toSummary(identity: LeaveReportEmployeeIdentity): LeaveAnalyticsEmployeeSummary {
    return {
        employeeId: identity.id,
        name: identity.name,
        departmentName: identity.departmentName,
        position: identity.position,
    };
}

/**
 * Counts the matching requests and fails before reading rows when the filter
 * exceeds the shared Leave report row ceiling; reports are never truncated.
 */
export async function assertLeaveReportRowLimit(
    tx: Prisma.TransactionClient,
    scope: LeaveReportScope,
): Promise<number> {
    const count = await tx.leaveRequest.count({ where: createReportRequestWhere(scope) });
    if (count > EXPORT_LIMITS.leave.maxRows) {
        throw new LeaveReportRowLimitError(count, EXPORT_LIMITS.leave.maxRows);
    }
    return count;
}

export async function readLeaveReportYears(
    tx: Prisma.TransactionClient,
    scope: Pick<LeaveReportScope, "view" | "actorEmployeeId">,
): Promise<number[]> {
    const rows = await tx.leaveRequest.findMany({
        where: scope.view === "assigned" ? { approverId: scope.actorEmployeeId } : {},
        select: { startDate: true },
        distinct: ["startDate"],
    });
    const years = new Set(rows.map((row) => getLeaveYearFromDateValue(row.startDate)));
    years.add(getCurrentLeaveYear());
    return Array.from(years).sort((left, right) => right - left);
}

async function loadRequestEmployees(
    tx: Prisma.TransactionClient,
    employeeIds: readonly number[],
    known: ReadonlyMap<number, LeaveReportEmployeeIdentity>,
): Promise<Map<number, LeaveReportEmployeeIdentity>> {
    const result = new Map(known);
    const missing = employeeIds.filter((id) => !result.has(id));
    if (missing.length === 0) return result;
    const rows = await tx.employee.findMany({
        where: { id: { in: missing } },
        select: LEAVE_REPORT_EMPLOYEE_IDENTITY_SELECT,
    });
    for (const row of rows) {
        result.set(row.id, toLeaveReportEmployeeIdentity(row));
    }
    return result;
}

export async function readLeaveAnalytics(
    query: LeaveAnalyticsQuery,
    actorEmployeeId: number,
): Promise<LeaveAnalyticsResponse> {
    const scope: LeaveReportScope = { view: query.view, actorEmployeeId, filters: query };
    return prisma.$transaction(async (tx) => {
        await assertLeaveReportRowLimit(tx, scope);
        const rows = await tx.leaveRequest.findMany({
            where: createReportRequestWhere(scope),
            select: ANALYTICS_REQUEST_SELECT,
        });
        const calendars = await historicalCalendars(tx, rows);
        const requests: LeaveAnalyticsRequest[] = rows.map(row => {
            const calendar = calendars.get(row.holidaySnapshotId);
            return { ...row, publicDates: calendar?.year === scope.filters.year ? calendar.publicDates : null };
        });
        const population = await loadLeaveBalancePopulation(
            tx,
            createBalancePopulationWhere(scope),
            query.year,
        );
        const unassignedCount = await countUnassignedEmployees(tx, scope);
        const populationById = new Map<number, LeaveBalanceEmployee>(
            population.map((employee) => [employee.id, employee]),
        );
        const identities = await loadRequestEmployees(
            tx,
            Array.from(new Set(requests.map(({ employeeId }) => employeeId))),
            populationById,
        );
        const analyticsEmployees = new Map<number, LeaveAnalyticsEmployee>(
            Array.from(identities.values(), (identity) => [identity.id, {
                id: identity.id,
                name: identity.name,
                departmentId: identity.departmentId,
                departmentName: identity.departmentName,
            }]),
        );
        const range = { year: query.year, fromMonth: query.fromMonth, toMonth: query.toMonth };
        const aggregation = aggregateLeaveAnalytics(requests, analyticsEmployees, range);
        const usedTotal = aggregation.kpis.usedHalfDays;
        const vacationRemaining = population.reduce(
            (sum, employee) => sum + employee.balances.VACATION.remainingHalfDays,
            0,
        );
        const detail = query.employeeId === undefined
            ? null
            : await readLeaveAnalyticsDetail(tx, scope, query, populationById);
        const departmentOptions = query.view === "organization"
            ? await tx.department.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } })
            : [];
        const years = await readLeaveReportYears(tx, scope);
        const { start, end } = leaveReportingPeriod(query.year, query.fromMonth, query.toMonth);

        return {
            view: query.view,
            filters: {
                year: query.year,
                fromMonth: query.fromMonth,
                toMonth: query.toMonth,
                departmentId: query.departmentId,
                leaveType: query.leaveType,
            },
            period: { start: start.toISOString(), end: end.toISOString(), timezone: "Asia/Bangkok" },
            kpis: {
                usedDays: days(usedTotal),
                employeesOnLeave: aggregation.kpis.employeesOnLeave,
                headcount: population.length,
                unassignedCount,
                averageDaysPerEmployee: averageDaysPerEmployee(usedTotal, population.length),
                pendingCount: aggregation.kpis.pendingCount,
                pendingDays: days(aggregation.kpis.pendingHalfDays),
                inactiveCount: aggregation.kpis.inactiveCount,
                notTakenCount: aggregation.kpis.notTakenCount,
                overQuotaDays: days(aggregation.kpis.overQuotaHalfDays),
                vacationRemainingDays: days(vacationRemaining),
            },
            monthly: aggregation.monthly.map(({ month, halfDays }) => ({
                month,
                days: { SICK: days(halfDays.SICK), PERSONAL: days(halfDays.PERSONAL), VACATION: days(halfDays.VACATION) },
            })),
            typeShare: aggregation.typeShare.map(({ leaveType, halfDays }) => ({
                leaveType,
                days: days(halfDays),
                percentage: usedTotal > 0 ? (halfDays / usedTotal) * 100 : 0,
            })),
            departments: query.view === "organization"
                ? aggregation.departments.map(({ departmentId, name, halfDays }) => ({
                    departmentId,
                    name,
                    days: days(halfDays),
                }))
                : null,
            topEmployees: rankTopLeaveEmployees(aggregation.usedByEmployee).flatMap(({ employeeId, halfDays }) => {
                const identity = identities.get(employeeId);
                return identity ? [{ ...toSummary(identity), days: days(halfDays) }] : [];
            }),
            balances: population.map((employee) => ({
                ...toSummary(employee),
                balances: toBalanceDays(employee.balances),
            })),
            detail,
            dataQuality: { mismatchedRequests: aggregation.mismatchedRequests },
            options: { departments: departmentOptions, years },
            freshness: { generatedAt: new Date().toISOString() },
        };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30000 });
}

/**
 * Drill-down for one employee inside the view. ASSIGNED: the employee has a
 * request submitted to the actor in the period, or is a current team member.
 * ALL: any existing employee. Otherwise 404. Balances only for employees in
 * the view's balance population (ALL: any ACTIVE employee).
 */
async function readLeaveAnalyticsDetail(
    tx: Prisma.TransactionClient,
    scope: LeaveReportScope,
    query: LeaveAnalyticsQuery,
    populationById: ReadonlyMap<number, LeaveBalanceEmployee>,
): Promise<LeaveAnalyticsDetail> {
    const employeeId = query.employeeId;
    if (employeeId === undefined) {
        throw new LeaveReportEmployeeNotFoundError();
    }
    const employee = await tx.employee.findFirst({
        where: { id: employeeId },
        select: { ...LEAVE_REPORT_EMPLOYEE_IDENTITY_SELECT, status: true, deletedAt: true },
    });
    if (!employee) {
        throw new LeaveReportEmployeeNotFoundError();
    }

    let balanceEmployee = populationById.get(employeeId);
    if (scope.view === "assigned" && balanceEmployee === undefined) {
        const assignedRequest = await tx.leaveRequest.findFirst({
            where: { ...createReportRequestWhere(scope, { ignoreLeaveType: true }), employeeId },
            select: { id: true },
        });
        if (!assignedRequest) {
            throw new LeaveReportEmployeeNotFoundError();
        }
    }
    if (
        scope.view === "organization"
        && balanceEmployee === undefined
        && employee.status === EmployeeStatus.ACTIVE
        && employee.deletedAt === null
    ) {
        [balanceEmployee] = await loadLeaveBalancePopulation(tx, { id: employeeId }, query.year);
    }

    const where = { ...createReportRequestWhere(scope), employeeId };
    const total = await tx.leaveRequest.count({ where });
    const rows = await tx.leaveRequest.findMany({
        where,
        select: { ...ANALYTICS_REQUEST_SELECT, createdAt: true },
        orderBy: [{ startDate: "desc" }, { id: "desc" }],
        skip: (query.page - 1) * LEAVE_ANALYTICS_DETAIL_PAGE_SIZE,
        take: LEAVE_ANALYTICS_DETAIL_PAGE_SIZE + 1,
    });

    return {
        employee: toSummary(toLeaveReportEmployeeIdentity(employee)),
        balances: balanceEmployee ? toBalanceDays(balanceEmployee.balances) : null,
        requests: rows.slice(0, LEAVE_ANALYTICS_DETAIL_PAGE_SIZE).map((row) => ({
            id: row.id,
            leaveType: row.leaveType,
            status: row.status,
            startDate: row.startDate.toISOString(),
            endDate: row.endDate.toISOString(),
            period: row.period,
            durationDays: days(row.durationHalfDays),
            overQuotaDays: days(row.overQuotaHalfDays),
            createdAt: row.createdAt.toISOString(),
        })),
        page: query.page,
        hasMore: rows.length > LEAVE_ANALYTICS_DETAIL_PAGE_SIZE,
        total,
    };
}
