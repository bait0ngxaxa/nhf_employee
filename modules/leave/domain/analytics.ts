import type { LeavePeriod, LeaveStatus, LeaveType } from "@prisma/client";

import { ALL_LEAVE_TYPES } from "./constants";
import { getBusinessDate, type BusinessDate } from "./business-date";
import { HALF_DAYS_PER_DAY } from "./half-days";
import { getWorkingDays } from "./utils";

/**
 * Pure Leave report analytics (ADR 0005). All quantities are half-days so
 * sums stay exact; callers convert to days at the response boundary.
 */

export type LeaveReportStatusClass = "used" | "pending" | "inactive" | "notTaken";

/**
 * "used" mirrors quota accounting: usedHalfDays increments on approval and
 * decrements on not-taken or cancellation confirmation.
 */
export function classifyLeaveStatusForReport(status: LeaveStatus): LeaveReportStatusClass {
    switch (status) {
        case "APPROVED":
        case "CANCELLATION_REQUESTED":
            return "used";
        case "PENDING":
            return "pending";
        case "REJECTED":
        case "CANCELLED":
        case "CANCELLED_AFTER_APPROVAL":
            return "inactive";
        case "NOT_TAKEN":
            return "notTaken";
        default: {
            const unhandled: never = status;
            throw new Error(`Unhandled leave status: ${String(unhandled)}`);
        }
    }
}

export interface LeaveAllocationInput {
    readonly startDate: Date | string;
    readonly endDate: Date | string;
    readonly period: LeavePeriod;
    readonly durationHalfDays: number;
}

export interface LeaveMonthAllocation {
    readonly year: number;
    /** Calendar month 1-12 in Asia/Bangkok. */
    readonly month: number;
    readonly halfDays: number;
}

export interface LeaveMonthAllocationResult {
    readonly allocations: readonly LeaveMonthAllocation[];
    /** True when the stored duration did not match the working-day split. */
    readonly mismatched: boolean;
}

function daysInMonth(year: number, month: number): number {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function monthIndex(date: Pick<BusinessDate, "year" | "month">): number {
    return date.year * 12 + (date.month - 1);
}

function maxDate(left: BusinessDate, right: BusinessDate): BusinessDate {
    return compareDates(left, right) >= 0 ? left : right;
}

function minDate(left: BusinessDate, right: BusinessDate): BusinessDate {
    return compareDates(left, right) <= 0 ? left : right;
}

function compareDates(left: BusinessDate, right: BusinessDate): number {
    return left.year - right.year || left.month - right.month || left.day - right.day;
}

/**
 * Splits a request's half-days across calendar months by Monday-Friday
 * working days. A half-day period places its single half-day in its date's
 * month. When the split does not equal the stored duration (legacy data),
 * the whole stored duration goes to the start month and `mismatched` is set:
 * days are never dropped.
 */
export function allocateLeaveHalfDaysByMonth(
    request: LeaveAllocationInput,
): LeaveMonthAllocationResult {
    const start = getBusinessDate(request.startDate);
    const end = getBusinessDate(request.endDate);
    const allocations: LeaveMonthAllocation[] = [];

    if (request.period !== "FULL_DAY") {
        if (compareDates(start, end) === 0 && getWorkingDays(start, end) === 1) {
            allocations.push({ year: start.year, month: start.month, halfDays: 1 });
        }
    } else if (compareDates(start, end) <= 0) {
        for (let index = monthIndex(start); index <= monthIndex(end); index++) {
            const year = Math.floor(index / 12);
            const month = (index % 12) + 1;
            const from = maxDate(start, { year, month, day: 1 });
            const to = minDate(end, { year, month, day: daysInMonth(year, month) });
            const halfDays = getWorkingDays(from, to) * 2;
            if (halfDays > 0) {
                allocations.push({ year, month, halfDays });
            }
        }
    }

    const total = allocations.reduce((sum, allocation) => sum + allocation.halfDays, 0);
    if (total === request.durationHalfDays) {
        return { allocations, mismatched: false };
    }
    return {
        allocations: request.durationHalfDays === 0
            ? []
            : [{ year: start.year, month: start.month, halfDays: request.durationHalfDays }],
        mismatched: true,
    };
}

export interface LeaveReportMonthRange {
    readonly year: number;
    readonly fromMonth: number;
    readonly toMonth: number;
}

export function isAllocationInRange(
    allocation: Pick<LeaveMonthAllocation, "year" | "month">,
    range: LeaveReportMonthRange,
): boolean {
    return allocation.year === range.year
        && allocation.month >= range.fromMonth
        && allocation.month <= range.toMonth;
}

/** Date-range overlap with the month range (inclusive leave dates). */
export function doesLeaveOverlapRange(
    request: Pick<LeaveAllocationInput, "startDate" | "endDate">,
    range: LeaveReportMonthRange,
): boolean {
    const start = getBusinessDate(request.startDate);
    const end = getBusinessDate(request.endDate);
    const rangeStart: BusinessDate = { year: range.year, month: range.fromMonth, day: 1 };
    const rangeEnd: BusinessDate = {
        year: range.year,
        month: range.toMonth,
        day: daysInMonth(range.year, range.toMonth),
    };
    return compareDates(start, rangeEnd) <= 0 && compareDates(end, rangeStart) >= 0;
}

export type LeaveTypeHalfDays = Record<LeaveType, number>;

export function createEmptyLeaveTypeHalfDays(): LeaveTypeHalfDays {
    return { SICK: 0, PERSONAL: 0, VACATION: 0 };
}

export interface LeaveAnalyticsRequest extends LeaveAllocationInput {
    readonly id: string;
    readonly employeeId: number;
    readonly leaveType: LeaveType;
    readonly status: LeaveStatus;
    readonly overQuotaHalfDays: number;
}

export interface LeaveAnalyticsEmployee {
    readonly id: number;
    readonly name: string;
    readonly departmentId: number;
    readonly departmentName: string;
}

export interface LeaveAnalyticsAggregation {
    readonly kpis: {
        readonly usedHalfDays: number;
        readonly employeesOnLeave: number;
        readonly pendingCount: number;
        readonly pendingHalfDays: number;
        readonly inactiveCount: number;
        readonly notTakenCount: number;
        readonly overQuotaHalfDays: number;
    };
    readonly monthly: readonly { readonly month: number; readonly halfDays: LeaveTypeHalfDays }[];
    readonly typeShare: readonly { readonly leaveType: LeaveType; readonly halfDays: number }[];
    readonly departments: readonly {
        readonly departmentId: number;
        readonly name: string;
        readonly halfDays: number;
    }[];
    readonly usedByEmployee: ReadonlyMap<number, number>;
    readonly mismatchedRequests: number;
}

/**
 * Aggregates the period's requests. `requests` must already be limited to
 * the view's request population and any leave type / department filter.
 */
export function aggregateLeaveAnalytics(
    requests: readonly LeaveAnalyticsRequest[],
    employees: ReadonlyMap<number, LeaveAnalyticsEmployee>,
    range: LeaveReportMonthRange,
): LeaveAnalyticsAggregation {
    const monthly = new Map<number, LeaveTypeHalfDays>();
    for (let month = range.fromMonth; month <= range.toMonth; month++) {
        monthly.set(month, createEmptyLeaveTypeHalfDays());
    }
    const byType = createEmptyLeaveTypeHalfDays();
    const byDepartment = new Map<number, { name: string; halfDays: number }>();
    const usedByEmployee = new Map<number, number>();
    let usedHalfDays = 0;
    let pendingCount = 0;
    let pendingHalfDays = 0;
    let inactiveCount = 0;
    let notTakenCount = 0;
    let overQuotaHalfDays = 0;
    let mismatchedRequests = 0;

    for (const request of requests) {
        const statusClass = classifyLeaveStatusForReport(request.status);
        const overlaps = doesLeaveOverlapRange(request, range);
        const allocation = allocateLeaveHalfDaysByMonth(request);
        if (allocation.mismatched && overlaps) {
            mismatchedRequests++;
        }
        const inRangeHalfDays = allocation.allocations
            .filter((entry) => isAllocationInRange(entry, range))
            .reduce((sum, entry) => sum + entry.halfDays, 0);

        if (statusClass === "used") {
            for (const entry of allocation.allocations) {
                if (!isAllocationInRange(entry, range)) continue;
                const month = monthly.get(entry.month);
                if (month) month[request.leaveType] += entry.halfDays;
            }
            usedHalfDays += inRangeHalfDays;
            byType[request.leaveType] += inRangeHalfDays;
            if (inRangeHalfDays > 0) {
                usedByEmployee.set(
                    request.employeeId,
                    (usedByEmployee.get(request.employeeId) ?? 0) + inRangeHalfDays,
                );
                const employee = employees.get(request.employeeId);
                if (employee) {
                    const department = byDepartment.get(employee.departmentId)
                        ?? { name: employee.departmentName, halfDays: 0 };
                    department.halfDays += inRangeHalfDays;
                    byDepartment.set(employee.departmentId, department);
                }
            }
            if (overlaps) overQuotaHalfDays += request.overQuotaHalfDays;
            continue;
        }

        if (!overlaps) continue;
        if (statusClass === "pending") {
            pendingCount++;
            pendingHalfDays += inRangeHalfDays;
        } else if (statusClass === "inactive") {
            inactiveCount++;
        } else {
            notTakenCount++;
        }
    }

    return {
        kpis: {
            usedHalfDays,
            employeesOnLeave: usedByEmployee.size,
            pendingCount,
            pendingHalfDays,
            inactiveCount,
            notTakenCount,
            overQuotaHalfDays,
        },
        monthly: Array.from(monthly, ([month, halfDays]) => ({ month, halfDays })),
        typeShare: ALL_LEAVE_TYPES.map((leaveType) => ({ leaveType, halfDays: byType[leaveType] })),
        departments: Array.from(byDepartment, ([departmentId, value]) => ({
            departmentId,
            name: value.name,
            halfDays: value.halfDays,
        })).sort((left, right) =>
            right.halfDays - left.halfDays
            || left.name.localeCompare(right.name, "th")
            || left.departmentId - right.departmentId),
        usedByEmployee,
        mismatchedRequests,
    };
}

export const LEAVE_REPORT_TOP_EMPLOYEES = 10;

/** Used days descending, then employee id ascending. */
export function rankTopLeaveEmployees(
    usedByEmployee: ReadonlyMap<number, number>,
    limit: number = LEAVE_REPORT_TOP_EMPLOYEES,
): { employeeId: number; halfDays: number }[] {
    return Array.from(usedByEmployee, ([employeeId, halfDays]) => ({ employeeId, halfDays }))
        .filter((entry) => entry.halfDays > 0)
        .sort((left, right) => right.halfDays - left.halfDays || left.employeeId - right.employeeId)
        .slice(0, limit);
}

export interface LeaveBalanceByType {
    readonly entitlementHalfDays: number;
    readonly usedHalfDays: number;
    readonly remainingHalfDays: number;
}

/**
 * Balance per leave type. `entitlementHalfDays` comes from the shared
 * effective-entitlement resolver; `usedHalfDays` is the year's used-status
 * request total, the same rule as the existing summary report.
 */
export function computeLeaveBalances(
    entitlementHalfDays: LeaveTypeHalfDays,
    usedHalfDays: LeaveTypeHalfDays,
): Record<LeaveType, LeaveBalanceByType> {
    const entries = ALL_LEAVE_TYPES.map((leaveType) => [leaveType, {
        entitlementHalfDays: entitlementHalfDays[leaveType],
        usedHalfDays: usedHalfDays[leaveType],
        remainingHalfDays: entitlementHalfDays[leaveType] - usedHalfDays[leaveType],
    }] as const);
    return Object.fromEntries(entries) as Record<LeaveType, LeaveBalanceByType>;
}

/**
 * Average used days per current headcount, rounded to two decimals. The
 * result is a fractional number of days, not a half-day count. Zero
 * headcount yields zero.
 */
export function averageDaysPerEmployee(usedHalfDays: number, headcount: number): number {
    if (headcount <= 0) return 0;
    return Math.round((usedHalfDays / HALF_DAYS_PER_DAY / headcount) * 100) / 100;
}
