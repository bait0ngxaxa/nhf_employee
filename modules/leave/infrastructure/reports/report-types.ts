import type { LeavePeriod, LeaveStatus, LeaveType } from "@prisma/client";

import type { LeaveReportView } from "@/modules/leave/domain/analytics-response";
import type { LeaveBalanceByType } from "@/modules/leave/domain/analytics";

export type LeaveReportQuota = {
    leaveType: LeaveType;
    effectiveTotalDays: number;
};

export type LeaveReportCarryCredit = {
    leaveType: LeaveType;
    year: number;
    days: number;
    createdByName: string | null;
    createdAt: Date;
    isSelfGrant: boolean;
};

/**
 * Request columns kept in the export. ASSIGNED keeps the stored free text;
 * ALL (ADR 0005) never carries text, only presence flags computed on the server.
 */
export type LeaveExportRequestContent =
    | {
        kind: "text";
        reason: string;
        emergencyReason: string | null;
        specialReason: string | null;
        rejectReason: string | null;
        notTakenReason: string | null;
    }
    | {
        kind: "flags";
        isBackdated: boolean;
        hasSpecialReason: boolean;
        hasRejectReason: boolean;
        hasNotTakenReason: boolean;
    };

export type LeaveExportRequest = {
    publicDates: ReadonlySet<string> | null;
    id: string;
    employeeId: number;
    leaveType: LeaveType;
    status: LeaveStatus;
    startDate: Date;
    endDate: Date;
    period: LeavePeriod;
    durationHalfDays: number;
    overQuotaHalfDays: number;
    createdAt: Date;
    content: LeaveExportRequestContent;
};

export type LeaveExportEmployee = {
    id: number;
    name: string;
    position: string;
    departmentName: string;
};

export type LeaveExportBalanceEmployee = LeaveExportEmployee & {
    balances: Record<LeaveType, LeaveBalanceByType>;
    carryCredits: readonly LeaveReportCarryCredit[];
};

export type LeaveReportWorkbookInput = {
    view: LeaveReportView;
    year: number;
    fromMonth: number;
    toMonth: number;
    /** The view's balance population (ASSIGNED: current active team; ALL: active employees with an approver). */
    balancePopulation: readonly LeaveExportBalanceEmployee[];
    /** The view's request population in the period. */
    requests: readonly LeaveExportRequest[];
    /** Identities of every employee referenced by `requests` or the population. */
    employees: ReadonlyMap<number, LeaveExportEmployee>;
};

export type LeaveSummaryRow = {
    employeeName: string;
    department: string;
    position: string;
    sickQuota: number;
    sickUsed: number;
    sickRemaining: number;
    personalQuota: number;
    personalUsed: number;
    personalRemaining: number;
    vacationQuota: number;
    vacationUsed: number;
    vacationRemaining: number;
    totalUsed: number;
    totalRemaining: number;
    overQuotaDays: number;
    pendingDays: number;
    approvedRequestCount: number;
    pendingRequestCount: number;
    inactiveRequestCount: number;
    notTakenCount: number;
    latestApprovedDate: Date | null;
};

export type LeaveMonthlyRow = {
    employeeName: string;
    department: string;
    leaveType: string;
    /** Used days per month of the selected range, keyed by month number. */
    months: Record<number, number>;
    total: number;
};

export type LeaveDetailRow = {
    employeeName: string;
    department: string;
    position: string;
    leaveType: string;
    startDate: Date;
    endDate: Date;
    period: string;
    status: string;
    requestedDays: number;
    effectiveDays: number;
    overQuotaDays: number;
    content: LeaveExportRequestContent;
    createdAt: Date;
};

export type LeaveCarryCreditRow = {
    employeeName: string;
    department: string;
    leaveType: string;
    days: number;
    year: number;
    createdByName: string;
    createdAt: Date;
    selfGrant: string;
};

export type LeaveReportRows = {
    summaryRows: LeaveSummaryRow[];
    monthlyRows: LeaveMonthlyRow[];
    detailRows: LeaveDetailRow[];
    carryCreditRows: LeaveCarryCreditRow[];
};
