import { historicalCalendars } from "../holidays/snapshots";
import { Prisma } from "@prisma/client";

import { generateFilename } from "@/lib/helpers/date-helpers";
import { prisma } from "@/lib/db/prisma";
import { createXlsxDownloadResponse } from "@/lib/server/xlsx";
import { EXPORT_LIMITS } from "@/lib/ssot/exports";
import type { LeaveReportView } from "@/modules/leave/domain/analytics-response";
import { createLeaveReportWorkbook } from "./report-workbook";
import { assertLeaveReportRowLimit, readLeaveReportYears } from "./analytics-query";
import {
    countUnassignedEmployees,
    createBalancePopulationWhere,
    createReportRequestWhere,
    LEAVE_REPORT_EMPLOYEE_IDENTITY_SELECT,
    loadLeaveBalancePopulation,
    toLeaveReportEmployeeIdentity,
    type LeaveReportScope,
} from "./report-scope";
import type {
    LeaveExportBalanceEmployee,
    LeaveExportEmployee,
    LeaveExportRequest,
} from "./report-types";

export type LeaveReportExportMeta = {
    view: LeaveReportView;
    year: number;
    fromMonth: number;
    toMonth: number;
    requestCount: number;
    employeeCount: number;
    /** ACTIVE employees left out because they have no approver; null for the assigned view. */
    unassignedCount: number | null;
    maxRows: number;
    /** Filter options for the export form, same as the dashboard. */
    options: {
        years: number[];
        departments: { id: number; name: string }[];
    };
};

const TRANSACTION_OPTIONS = {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    timeout: 30000,
} as const;

const EXPORT_REQUEST_SELECT = {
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
    createdAt: true,
    reason: true,
    emergencyReason: true,
    specialReason: true,
    rejectReason: true,
    notTakenReason: true,
} as const satisfies Prisma.LeaveRequestSelect;

type ExportRequestRow = Prisma.LeaveRequestGetPayload<{ select: typeof EXPORT_REQUEST_SELECT }>;

const VIEW_FILENAME_LABEL: Record<LeaveReportView, string> = {
    assigned: "ทีมที่อนุมัติ",
    organization: "ทั้งองค์กร",
};

/** รายงานการลา_<ทีมที่อนุมัติ|ทั้งองค์กร>_ปี-YYYY[_เดือน-M-M] (plus the shared timestamp suffix). */
export function createLeaveReportFilenamePrefix(scope: LeaveReportScope): string {
    const { year, fromMonth, toMonth } = scope.filters;
    const months = fromMonth === 1 && toMonth === 12 ? "" : `_เดือน-${fromMonth}-${toMonth}`;
    return `รายงานการลา_${VIEW_FILENAME_LABEL[scope.view]}_ปี-${year}${months}`;
}

function hasText(value: string | null): boolean {
    return value !== null && value.trim() !== "";
}

/**
 * ASSIGNED keeps the stored free text. ALL maps it to presence flags here,
 * so no text leaves this function for an organization export (ADR 0005).
 */
export function toLeaveExportRequest(row: ExportRequestRow, view: LeaveReportView): Omit<LeaveExportRequest, "publicDates"> {
    const {
        reason,
        emergencyReason,
        specialReason,
        rejectReason,
        notTakenReason,
        holidaySnapshotId: _holidaySnapshotId,
        ...rest
    } = row;
    return {
        ...rest,
        content: view === "assigned"
            ? { kind: "text", reason, emergencyReason, specialReason, rejectReason, notTakenReason }
            : {
                kind: "flags",
                isBackdated: hasText(emergencyReason),
                hasSpecialReason: hasText(specialReason),
                hasRejectReason: hasText(rejectReason),
                hasNotTakenReason: hasText(notTakenReason),
            },
    };
}

export async function getLeaveReportExportMeta(scope: LeaveReportScope): Promise<LeaveReportExportMeta> {
    return prisma.$transaction(async (tx) => {
        const requestCount = await tx.leaveRequest.count({ where: createReportRequestWhere(scope) });
        const employeeCount = await tx.employee.count({ where: createBalancePopulationWhere(scope) });
        const unassignedCount = await countUnassignedEmployees(tx, scope);
        const years = await readLeaveReportYears(tx, scope);
        const departments = scope.view === "organization"
            ? await tx.department.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } })
            : [];
        return {
            view: scope.view,
            year: scope.filters.year,
            fromMonth: scope.filters.fromMonth,
            toMonth: scope.filters.toMonth,
            requestCount,
            employeeCount,
            unassignedCount,
            maxRows: EXPORT_LIMITS.leave.maxRows,
            options: { years, departments },
        };
    }, TRANSACTION_OPTIONS);
}

export async function createLeaveReportExportXlsxResponse(scope: LeaveReportScope): Promise<Response> {
    const input = await prisma.$transaction(async (tx) => {
        await assertLeaveReportRowLimit(tx, scope);
        const rows = await tx.leaveRequest.findMany({
            where: createReportRequestWhere(scope),
            select: EXPORT_REQUEST_SELECT,
        });
        const population = await loadLeaveBalancePopulation(
            tx,
            createBalancePopulationWhere(scope),
            scope.filters.year,
        );
        const employees = new Map<number, LeaveExportEmployee>();
        const toExportEmployee = (identity: { id: number; name: string; position: string; departmentName: string }): LeaveExportEmployee => ({
            id: identity.id,
            name: identity.name,
            position: identity.position,
            departmentName: identity.departmentName,
        });
        for (const employee of population) {
            employees.set(employee.id, toExportEmployee(employee));
        }
        const calendars = await historicalCalendars(tx, rows);
        const missing = Array.from(new Set(rows.map(({ employeeId }) => employeeId)))
            .filter((id) => !employees.has(id));
        if (missing.length > 0) {
            const identities = await tx.employee.findMany({
                where: { id: { in: missing } },
                select: LEAVE_REPORT_EMPLOYEE_IDENTITY_SELECT,
            });
            for (const identity of identities) {
                employees.set(identity.id, toExportEmployee(toLeaveReportEmployeeIdentity(identity)));
            }
        }
        const balancePopulation: LeaveExportBalanceEmployee[] = population.map((employee) => ({
            ...toExportEmployee(employee),
            balances: employee.balances,
            carryCredits: employee.carryCredits?.reportCredits ?? [],
        }));
        return {
            view: scope.view,
            year: scope.filters.year,
            fromMonth: scope.filters.fromMonth,
            toMonth: scope.filters.toMonth,
            balancePopulation,
            requests: rows.map((row) => {
                const calendar = calendars.get(row.holidaySnapshotId);
                return { ...toLeaveExportRequest(row, scope.view), publicDates: calendar?.year === scope.filters.year ? calendar.publicDates : null };
            }),
            employees,
        };
    }, TRANSACTION_OPTIONS);

    const workbook = createLeaveReportWorkbook(input);
    return createXlsxDownloadResponse(
        generateFilename(createLeaveReportFilenamePrefix(scope), "xlsx"),
        workbook,
    );
}
