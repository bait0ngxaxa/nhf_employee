import type { LeavePeriod, LeaveStatus, LeaveType } from "@prisma/client";

/** Report views (ADR 0005): the approver's own team or the whole organization. */
export const LEAVE_REPORT_VIEWS = ["assigned", "organization"] as const;
export type LeaveReportView = (typeof LEAVE_REPORT_VIEWS)[number];

export interface LeaveBalanceDays {
    readonly entitlementDays: number;
    readonly usedDays: number;
    readonly remainingDays: number;
}

export type LeaveBalanceDaysByType = Record<LeaveType, LeaveBalanceDays>;

export interface LeaveAnalyticsEmployeeSummary {
    readonly employeeId: number;
    readonly name: string;
    readonly departmentName: string;
    readonly position: string;
}

export interface LeaveAnalyticsBalanceRow extends LeaveAnalyticsEmployeeSummary {
    readonly balances: LeaveBalanceDaysByType;
}

/** Drill-down request row: no free text in any view. */
export interface LeaveAnalyticsDetailRequest {
    readonly id: string;
    readonly leaveType: LeaveType;
    readonly status: LeaveStatus;
    readonly startDate: string;
    readonly endDate: string;
    readonly period: LeavePeriod;
    readonly durationDays: number;
    readonly overQuotaDays: number;
    readonly createdAt: string;
}

export interface LeaveAnalyticsDetail {
    readonly employee: LeaveAnalyticsEmployeeSummary;
    /** Null when the employee is outside the view's balance population. */
    readonly balances: LeaveBalanceDaysByType | null;
    readonly requests: readonly LeaveAnalyticsDetailRequest[];
    readonly page: number;
    readonly hasMore: boolean;
    readonly total: number;
}

export interface LeaveAnalyticsResponse {
    readonly view: LeaveReportView;
    readonly filters: {
        readonly year: number;
        readonly fromMonth: number;
        readonly toMonth: number;
        readonly departmentId?: number;
        readonly leaveType?: LeaveType;
    };
    readonly period: { readonly start: string; readonly end: string; readonly timezone: "Asia/Bangkok" };
    readonly kpis: {
        readonly usedDays: number;
        readonly employeesOnLeave: number;
        /** Current ACTIVE headcount of the view, not a historical headcount. Organization: only employees with an approver. */
        readonly headcount: number;
        /** ACTIVE employees left out because they have no approver; null for the assigned view. */
        readonly unassignedCount: number | null;
        readonly averageDaysPerEmployee: number;
        readonly pendingCount: number;
        readonly pendingDays: number;
        readonly inactiveCount: number;
        readonly notTakenCount: number;
        readonly overQuotaDays: number;
        readonly vacationRemainingDays: number;
    };
    readonly monthly: readonly { readonly month: number; readonly days: Record<LeaveType, number> }[];
    readonly typeShare: readonly { readonly leaveType: LeaveType; readonly days: number; readonly percentage: number }[];
    /** Organization view only; null for the assigned view. */
    readonly departments: readonly { readonly departmentId: number; readonly name: string; readonly days: number }[] | null;
    readonly topEmployees: readonly (LeaveAnalyticsEmployeeSummary & { readonly days: number })[];
    readonly balances: readonly LeaveAnalyticsBalanceRow[];
    readonly detail: LeaveAnalyticsDetail | null;
    readonly dataQuality: { readonly mismatchedRequests: number };
    readonly options: {
        readonly departments: readonly { readonly id: number; readonly name: string }[];
        readonly years: readonly number[];
    };
    readonly freshness: { readonly generatedAt: string };
}
