import type { LeaveType } from "@prisma/client";

import { ALL_LEAVE_TYPES } from "@/modules/leave/domain/constants";
import {
    allocateLeaveHalfDaysInRange,
    classifyLeaveStatusForReport,
    type LeaveRangeAllocation,
} from "@/modules/leave/domain/analytics";
import { signedHalfDaysToDays } from "@/modules/leave/domain/half-days";
import {
    LEAVE_CARRY_CREDIT_SELF_GRANT_TH,
    LEAVE_CARRY_CREDIT_UNKNOWN_CREATOR_TH,
    LEAVE_PERIOD_TH,
    LEAVE_STATUS_TH,
    LEAVE_TYPE_TH,
} from "./csv-labels";
import type {
    LeaveCarryCreditRow,
    LeaveDetailRow,
    LeaveExportBalanceEmployee,
    LeaveExportEmployee,
    LeaveExportRequest,
    LeaveMonthlyRow,
    LeaveReportRows,
    LeaveReportWorkbookInput,
    LeaveSummaryRow,
} from "./report-types";

const days = (halfDays: number): number => signedHalfDaysToDays(halfDays);
const UNKNOWN_EMPLOYEE: LeaveExportEmployee = { id: 0, name: "-", position: "-", departmentName: "-" };

/** A request with its allocation in the report range, computed once per workbook. */
type AllocatedRequest = { request: LeaveExportRequest; allocation: LeaveRangeAllocation };

export const LEAVE_SUMMARY_TOTAL_LABEL = {
    assigned: "รวมทั้งทีม",
    organization: "รวมทั้งองค์กร",
} as const;

export function buildLeaveReportRows(input: LeaveReportWorkbookInput): LeaveReportRows {
    const requestsByEmployee = groupRequestsByEmployee(input);
    const population = [...input.balancePopulation].sort(compareEmployees);
    const summaryRows = population.map((employee) =>
        buildSummaryRow(employee, requestsByEmployee.get(employee.id) ?? []));
    summaryRows.push(buildTotalRow(summaryRows, LEAVE_SUMMARY_TOTAL_LABEL[input.view]));

    const requestEmployees = Array.from(requestsByEmployee.keys())
        .map((id) => input.employees.get(id) ?? { ...UNKNOWN_EMPLOYEE, id })
        .sort(compareEmployees);

    return {
        summaryRows,
        monthlyRows: requestEmployees.flatMap((employee) =>
            buildMonthlyRows(employee, requestsByEmployee.get(employee.id) ?? [], input)),
        detailRows: requestEmployees.flatMap((employee) =>
            buildDetailRows(employee, requestsByEmployee.get(employee.id) ?? [])),
        carryCreditRows: population.flatMap(buildCarryCreditRows),
    };
}

function groupRequestsByEmployee(
    input: Pick<LeaveReportWorkbookInput, "requests" | "year" | "fromMonth" | "toMonth">,
): Map<number, AllocatedRequest[]> {
    const grouped = new Map<number, AllocatedRequest[]>();
    for (const request of input.requests) {
        const list = grouped.get(request.employeeId) ?? [];
        list.push({ request, allocation: allocateLeaveHalfDaysInRange(request, input) });
        grouped.set(request.employeeId, list);
    }
    return grouped;
}

/**
 * Quota, used and remaining are the full leave year's current balance; the
 * request counts come from the view's request population in the period, and
 * pending days only from the working dates allocated to the selected months.
 */
function buildSummaryRow(
    employee: LeaveExportBalanceEmployee,
    requests: readonly AllocatedRequest[],
): LeaveSummaryRow {
    const { SICK, PERSONAL, VACATION } = employee.balances;
    let overQuota = 0;
    let pendingHalfDays = 0;
    let approved = 0;
    let pending = 0;
    let inactive = 0;
    let notTaken = 0;
    let latestApproved: Date | null = null;
    for (const { request, allocation } of requests) {
        const statusClass = classifyLeaveStatusForReport(request.status);
        if (statusClass === "used") {
            approved++;
            overQuota += request.overQuotaHalfDays;
            if (!latestApproved || request.startDate > latestApproved) latestApproved = request.startDate;
        } else if (statusClass === "pending") {
            pending++;
            pendingHalfDays += allocation.halfDays;
        } else if (statusClass === "inactive") {
            inactive++;
        } else {
            notTaken++;
        }
    }
    const usedTotal = SICK.usedHalfDays + PERSONAL.usedHalfDays + VACATION.usedHalfDays;
    const remainingTotal = SICK.remainingHalfDays + PERSONAL.remainingHalfDays + VACATION.remainingHalfDays;
    return {
        employeeName: employee.name,
        department: employee.departmentName,
        position: employee.position,
        sickQuota: days(SICK.entitlementHalfDays),
        sickUsed: days(SICK.usedHalfDays),
        sickRemaining: days(SICK.remainingHalfDays),
        personalQuota: days(PERSONAL.entitlementHalfDays),
        personalUsed: days(PERSONAL.usedHalfDays),
        personalRemaining: days(PERSONAL.remainingHalfDays),
        vacationQuota: days(VACATION.entitlementHalfDays),
        vacationUsed: days(VACATION.usedHalfDays),
        vacationRemaining: days(VACATION.remainingHalfDays),
        totalUsed: days(usedTotal),
        totalRemaining: days(remainingTotal),
        overQuotaDays: days(overQuota),
        pendingDays: days(pendingHalfDays),
        approvedRequestCount: approved,
        pendingRequestCount: pending,
        inactiveRequestCount: inactive,
        notTakenCount: notTaken,
        latestApprovedDate: latestApproved,
    };
}

const SUMMARY_NUMBER_KEYS = [
    "sickQuota", "sickUsed", "sickRemaining",
    "personalQuota", "personalUsed", "personalRemaining",
    "vacationQuota", "vacationUsed", "vacationRemaining",
    "totalUsed", "totalRemaining", "overQuotaDays", "pendingDays",
    "approvedRequestCount", "pendingRequestCount", "inactiveRequestCount", "notTakenCount",
] as const satisfies readonly (keyof LeaveSummaryRow)[];

function buildTotalRow(rows: readonly LeaveSummaryRow[], label: string): LeaveSummaryRow {
    const total: LeaveSummaryRow = {
        employeeName: label,
        department: "-",
        position: "-",
        sickQuota: 0, sickUsed: 0, sickRemaining: 0,
        personalQuota: 0, personalUsed: 0, personalRemaining: 0,
        vacationQuota: 0, vacationUsed: 0, vacationRemaining: 0,
        totalUsed: 0, totalRemaining: 0, overQuotaDays: 0, pendingDays: 0,
        approvedRequestCount: 0, pendingRequestCount: 0, inactiveRequestCount: 0, notTakenCount: 0,
        latestApprovedDate: null,
    };
    for (const row of rows) {
        for (const key of SUMMARY_NUMBER_KEYS) {
            total[key] += row[key];
        }
    }
    return total;
}

/** Used days allocated by working days into the selected months, per leave type. */
function buildMonthlyRows(
    employee: LeaveExportEmployee,
    requests: readonly AllocatedRequest[],
    range: Pick<LeaveReportWorkbookInput, "fromMonth" | "toMonth">,
): LeaveMonthlyRow[] {
    const byType = new Map<LeaveType, Record<number, number>>();
    for (const { request, allocation } of requests) {
        if (classifyLeaveStatusForReport(request.status) !== "used") continue;
        for (const entry of allocation.allocations) {
            const months = byType.get(request.leaveType) ?? {};
            months[entry.month] = (months[entry.month] ?? 0) + entry.halfDays;
            byType.set(request.leaveType, months);
        }
    }
    return ALL_LEAVE_TYPES.flatMap((leaveType) => {
        const halfDaysByMonth = byType.get(leaveType);
        if (!halfDaysByMonth) return [];
        const months: Record<number, number> = {};
        let total = 0;
        for (let month = range.fromMonth; month <= range.toMonth; month++) {
            const value = halfDaysByMonth[month] ?? 0;
            months[month] = days(value);
            total += value;
        }
        return [{
            employeeName: employee.name,
            department: employee.departmentName,
            leaveType: LEAVE_TYPE_TH[leaveType] ?? leaveType,
            months,
            total: days(total),
        }];
    });
}

function buildDetailRows(
    employee: LeaveExportEmployee,
    requests: readonly AllocatedRequest[],
): LeaveDetailRow[] {
    return [...requests].sort(compareRequests).map(({ request, allocation }) => {
        const used = classifyLeaveStatusForReport(request.status) === "used";
        return {
            employeeName: employee.name,
            department: employee.departmentName,
            position: employee.position,
            leaveType: LEAVE_TYPE_TH[request.leaveType] ?? request.leaveType,
            startDate: request.startDate,
            endDate: request.endDate,
            period: LEAVE_PERIOD_TH[request.period] ?? request.period,
            status: (LEAVE_STATUS_TH[request.status] ?? request.status) + (allocation.mismatched ? " (ตรวจสอบยอดรายเดือนไม่ได้)" : ""),
            requestedDays: days(request.durationHalfDays),
            effectiveDays: used ? days(allocation.halfDays) : 0,
            overQuotaDays: used ? days(request.overQuotaHalfDays) : 0,
            content: request.content,
            createdAt: request.createdAt,
        };
    });
}

function buildCarryCreditRows(employee: LeaveExportBalanceEmployee): LeaveCarryCreditRow[] {
    return employee.carryCredits.map((credit) => ({
        employeeName: employee.name,
        department: employee.departmentName,
        leaveType: LEAVE_TYPE_TH[credit.leaveType] ?? credit.leaveType,
        days: credit.days,
        year: credit.year,
        createdByName: credit.createdByName ?? LEAVE_CARRY_CREDIT_UNKNOWN_CREATOR_TH,
        createdAt: credit.createdAt,
        selfGrant: credit.isSelfGrant
            ? LEAVE_CARRY_CREDIT_SELF_GRANT_TH.yes
            : LEAVE_CARRY_CREDIT_SELF_GRANT_TH.no,
    }));
}

function compareEmployees(left: LeaveExportEmployee, right: LeaveExportEmployee): number {
    return left.departmentName.localeCompare(right.departmentName, "th")
        || left.name.localeCompare(right.name, "th")
        || left.id - right.id;
}

function compareRequests({ request: left }: AllocatedRequest, { request: right }: AllocatedRequest): number {
    return left.startDate.getTime() - right.startDate.getTime()
        || left.status.localeCompare(right.status)
        || left.id.localeCompare(right.id);
}
