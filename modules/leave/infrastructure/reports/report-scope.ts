import { EmployeeStatus, type LeaveType, type Prisma } from "@prisma/client";

import { getEmployeeDisplayName } from "@/modules/employee";
import { LEAVE_REPORT_STATUSES } from "@/modules/leave/application/approvals/approval-queries";
import {
    computeLeaveBalances,
    createEmptyLeaveTypeHalfDays,
    type LeaveBalanceByType,
    type LeaveTypeHalfDays,
} from "@/modules/leave/domain/analytics";
import type { LeaveReportView } from "@/modules/leave/domain/analytics-response";
import { leaveReportingPeriod, type LeaveReportFilters } from "@/modules/leave/schemas/analytics";
import {
    createEmployeeReportSelect,
    loadReportCarryCredits,
    toLeaveReportQuotaHalfDays,
    type ReportEmployeeCarryCredits,
} from "./report-entitlement";

/**
 * Server-resolved report scope (ADR 0005). Never built from a client-supplied
 * scope or employee set: `view` was authorized against the actor's effective
 * leave.report.* capability before this point.
 */
export interface LeaveReportScope {
    readonly view: LeaveReportView;
    readonly actorEmployeeId: number;
    readonly filters: LeaveReportFilters;
}

export const USED_LEAVE_STATUSES = ["APPROVED", "CANCELLATION_REQUESTED"] as const;

/**
 * Request population: ASSIGNED = requests whose approver at submission is the
 * actor (exception-approver-only requests excluded); ALL = every request.
 * Requests overlap the period by their inclusive leave dates.
 */
export function createReportRequestWhere(
    scope: LeaveReportScope,
    options: { readonly ignoreLeaveType?: boolean } = {},
): Prisma.LeaveRequestWhereInput {
    const { view, actorEmployeeId, filters } = scope;
    const { start, end } = leaveReportingPeriod(filters.year, filters.fromMonth, filters.toMonth);
    return {
        ...(view === "assigned" ? { approverId: actorEmployeeId } : {}),
        ...(view === "organization" && filters.departmentId !== undefined
            ? { employee: { departmentId: filters.departmentId } }
            : {}),
        ...(filters.leaveType !== undefined && options.ignoreLeaveType !== true
            ? { leaveType: filters.leaveType }
            : {}),
        status: { in: LEAVE_REPORT_STATUSES },
        startDate: { lt: end },
        endDate: { gte: start },
    };
}

/**
 * Balance population: ASSIGNED = current ACTIVE team (managerId = actor);
 * ALL = every ACTIVE employee with an approver, optionally one department. Without an
 * approver an employee cannot submit leave. The approver may be inactive: such an
 * employee uses the system and stays visible.
 */
export function createBalancePopulationWhere(scope: LeaveReportScope): Prisma.EmployeeWhereInput {
    if (scope.view === "assigned") {
        return { ...ACTIVE_EMPLOYEE_WHERE, managerId: scope.actorEmployeeId };
    }
    return { ...createOrganizationEmployeeWhere(scope), managerId: { not: null } };
}

/**
 * ACTIVE employees in the same filter that the organization view leaves out because they
 * have no approver, so the reports can say so. Null for the assigned view.
 */
export async function countUnassignedEmployees(
    tx: Prisma.TransactionClient,
    scope: LeaveReportScope,
): Promise<number | null> {
    if (scope.view === "assigned") return null;
    return tx.employee.count({ where: { ...createOrganizationEmployeeWhere(scope), managerId: null } });
}

const ACTIVE_EMPLOYEE_WHERE = { status: EmployeeStatus.ACTIVE, deletedAt: null } as const;

function createOrganizationEmployeeWhere({ filters }: LeaveReportScope): Prisma.EmployeeWhereInput {
    return filters.departmentId === undefined
        ? ACTIVE_EMPLOYEE_WHERE
        : { ...ACTIVE_EMPLOYEE_WHERE, departmentId: filters.departmentId };
}

export interface LeaveReportEmployeeIdentity {
    readonly id: number;
    readonly name: string;
    readonly position: string;
    readonly departmentId: number;
    readonly departmentName: string;
}

export interface LeaveBalanceEmployee extends LeaveReportEmployeeIdentity {
    readonly firstName: string;
    readonly lastName: string;
    readonly nickname: string | null;
    readonly entitlementHalfDays: LeaveTypeHalfDays;
    readonly usedHalfDays: LeaveTypeHalfDays;
    readonly balances: Record<LeaveType, LeaveBalanceByType>;
    readonly carryCredits: ReportEmployeeCarryCredits | undefined;
}

export const LEAVE_REPORT_EMPLOYEE_IDENTITY_SELECT = {
    id: true,
    firstName: true,
    lastName: true,
    nickname: true,
    position: true,
    departmentId: true,
    dept: { select: { name: true } },
} as const;

export function toLeaveReportEmployeeIdentity(employee: {
    id: number;
    firstName: string;
    lastName: string;
    nickname: string | null;
    position: string;
    departmentId: number;
    dept: { name: string } | null;
}): LeaveReportEmployeeIdentity {
    return {
        id: employee.id,
        name: getEmployeeDisplayName(employee),
        position: employee.position,
        departmentId: employee.departmentId,
        departmentName: employee.dept?.name ?? "-",
    };
}

/**
 * Full leave-year balances for the employees matching `where`. Entitlement
 * goes through the shared report resolver (quota rows + carry credits);
 * used = the year's used-status request total, as in the summary report.
 * One employee query, one grouped request query and one batched credit load.
 */
export async function loadLeaveBalancePopulation(
    tx: Prisma.TransactionClient,
    where: Prisma.EmployeeWhereInput,
    year: number,
): Promise<LeaveBalanceEmployee[]> {
    const employees = await tx.employee.findMany({
        where,
        select: {
            ...createEmployeeReportSelect(year),
            departmentId: true,
        },
        orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
    });
    if (employees.length === 0) {
        return [];
    }

    const employeeIds = employees.map(({ id }) => id);
    const { start, end } = leaveReportingPeriod(year, 1, 12);
    // Sequential: queries of one interactive transaction share a connection.
    const usedRows = await tx.leaveRequest.groupBy({
        by: ["employeeId", "leaveType"],
        where: {
            employeeId: { in: employeeIds },
            status: { in: [...USED_LEAVE_STATUSES] },
            startDate: { gte: start, lt: end },
        },
        _sum: { durationHalfDays: true },
    });
    const creditsByEmployee = await loadReportCarryCredits(employeeIds, year, tx);

    const usedByEmployee = new Map<number, LeaveTypeHalfDays>();
    for (const row of usedRows) {
        const used = usedByEmployee.get(row.employeeId) ?? createEmptyLeaveTypeHalfDays();
        used[row.leaveType] += row._sum.durationHalfDays ?? 0;
        usedByEmployee.set(row.employeeId, used);
    }

    return employees.map((employee) => {
        const carryCredits = creditsByEmployee.get(employee.id);
        const entitlementHalfDays = toLeaveReportQuotaHalfDays(
            employee,
            employee.leaveQuotas,
            year,
            carryCredits?.contributions ?? [],
        );
        const usedHalfDays = usedByEmployee.get(employee.id) ?? createEmptyLeaveTypeHalfDays();
        return {
            ...toLeaveReportEmployeeIdentity(employee),
            firstName: employee.firstName,
            lastName: employee.lastName,
            nickname: employee.nickname,
            entitlementHalfDays,
            usedHalfDays,
            balances: computeLeaveBalances(entitlementHalfDays, usedHalfDays),
            carryCredits,
        };
    });
}
