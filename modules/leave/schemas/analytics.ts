import { z } from "zod";

import { createBangkokYearRange } from "@/lib/helpers/bangkok-time";
import { getCurrentLeaveYear } from "@/modules/leave/domain/quota-year";
import { LEAVE_REPORT_VIEWS, type LeaveReportView } from "@/modules/leave/domain/analytics-response";

export { LEAVE_REPORT_VIEWS, type LeaveReportView };

export const LEAVE_ANALYTICS_DETAIL_PAGE_SIZE = 50;

/** Only the requested view; read before authorization so the server can reject it. */
export const leaveReportViewParamSchema = z.enum(LEAVE_REPORT_VIEWS).optional();

const leaveReportFilterShape = {
    view: z.enum(LEAVE_REPORT_VIEWS),
    year: z.coerce.number().int().min(2000).max(2100).default(() => getCurrentLeaveYear()),
    fromMonth: z.coerce.number().int().min(1).max(12).default(1),
    toMonth: z.coerce.number().int().min(1).max(12).default(12),
    departmentId: z.coerce.number().int().positive().optional(),
    leaveType: z.enum(["SICK", "PERSONAL", "VACATION"]).optional(),
};

type LeaveReportFilterInput = {
    view: LeaveReportView;
    fromMonth: number;
    toMonth: number;
    departmentId?: number;
};

const monthOrderRule = (query: LeaveReportFilterInput): boolean => query.fromMonth <= query.toMonth;
const monthOrderMessage = { message: "เดือนเริ่มต้นต้องไม่เกินเดือนสิ้นสุด" };
const departmentViewRule = (query: LeaveReportFilterInput): boolean =>
    query.view === "organization" || query.departmentId === undefined;
const departmentViewMessage = { message: "ตัวกรองแผนกใช้ได้เฉพาะมุมมองทั้งองค์กร" };

/**
 * Dashboard analytics query. `view` is the server-resolved view, never a
 * client-supplied scope or employee set.
 */
export const leaveAnalyticsQuerySchema = z.object({
    ...leaveReportFilterShape,
    employeeId: z.coerce.number().int().positive().optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
}).strict()
    .refine(monthOrderRule, monthOrderMessage)
    .refine(departmentViewRule, departmentViewMessage);

export type LeaveAnalyticsQuery = z.infer<typeof leaveAnalyticsQuerySchema>;

/** Excel export query: the same filters as the dashboard. */
export const leaveReportExportQuerySchema = z.object({
    ...leaveReportFilterShape,
    metaOnly: z.enum(["1"]).optional(),
    format: z.enum(["xlsx"]).optional(),
}).strict()
    .refine(monthOrderRule, monthOrderMessage)
    .refine(departmentViewRule, departmentViewMessage);

export type LeaveReportExportQuery = z.infer<typeof leaveReportExportQuerySchema>;

export type LeaveReportFilters = Pick<
    LeaveAnalyticsQuery,
    "view" | "year" | "fromMonth" | "toMonth" | "departmentId" | "leaveType"
>;

/**
 * Half-open Asia/Bangkok boundaries `[start, end)` for the selected months.
 * Leave dates are stored as UTC-midnight calendar dates, so a date belongs to
 * the period exactly when its Bangkok calendar date does, matching
 * getLeaveYearFromDateValue. Shared by analytics and export.
 */
export function leaveReportingPeriod(
    year: number,
    fromMonth: number,
    toMonth: number,
): { start: Date; end: Date } {
    const { startOfYear } = createBangkokYearRange(year);
    const origin = Date.UTC(year, 0, 1);
    return {
        start: new Date(startOfYear.getTime() + Date.UTC(year, fromMonth - 1, 1) - origin),
        end: new Date(startOfYear.getTime() + Date.UTC(year, toMonth, 1) - origin),
    };
}
