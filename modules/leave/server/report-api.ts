import { NextResponse } from "next/server";

import { WorkforceAuthorizationError } from "@/lib/auth/workforce-transaction";
import { jsonError } from "@/lib/ssot/http";
import {
    LeaveCapabilityDeniedError,
    type LeaveAuthorizationContext,
} from "../application/authorization";
import {
    resolveLeaveReportView,
    type LeaveReportCapability,
    type ResolvedLeaveReportView,
} from "../application/reports/report-view";
import {
    LeaveReportEmployeeNotFoundError,
    LeaveReportRowLimitError,
} from "../domain/report-errors";
import { readLeaveAnalytics } from "../infrastructure/reports/analytics-query";
import {
    createLeaveReportExportXlsxResponse,
    getLeaveReportExportMeta,
} from "../infrastructure/reports/report-export";
import type { LeaveReportScope } from "../infrastructure/reports/report-scope";
import {
    leaveAnalyticsQuerySchema,
    leaveReportExportQuerySchema,
    leaveReportViewParamSchema,
} from "../schemas/analytics";

export const LEAVE_REPORT_ERROR_MESSAGES = {
    forbidden: "คุณไม่มีสิทธิ์ดูรายงานการลาในขอบเขตนี้",
    invalidView: "มุมมองรายงานการลาไม่ถูกต้อง",
    invalidFilters: "ตัวกรองรายงานไม่ถูกต้อง กรุณาตรวจสอบปี ช่วงเดือน และแผนก",
    loadFailed: "ไม่สามารถโหลดรายงานการลาได้ กรุณาลองใหม่อีกครั้ง",
    exportFailed: "ไม่สามารถส่งออกรายงานการลาได้ กรุณาลองใหม่อีกครั้ง",
} as const;

const NO_STORE = "private, no-store";

export function withNoStore<T extends Response>(response: T): T {
    response.headers.set("Cache-Control", NO_STORE);
    return response;
}

class LeaveReportViewParamError extends Error {}

/**
 * Reads only the requested view before authorization. Scope and employee
 * sets are never accepted from the client.
 */
export async function resolveRequestedLeaveReportView(
    searchParams: URLSearchParams,
    context: LeaveAuthorizationContext,
    capability: LeaveReportCapability,
): Promise<ResolvedLeaveReportView> {
    if (searchParams.getAll("view").length > 1) {
        throw new LeaveReportViewParamError();
    }
    const requested = leaveReportViewParamSchema.safeParse(searchParams.get("view") ?? undefined);
    if (!requested.success) {
        throw new LeaveReportViewParamError();
    }
    return resolveLeaveReportView(context, capability, requested.data);
}

/** Query object with the server-resolved view in place of the client value. */
export function toResolvedQueryInput(
    searchParams: URLSearchParams,
    resolved: ResolvedLeaveReportView,
): Record<string, string> {
    return { ...Object.fromEntries(searchParams), view: resolved.view };
}

/** Only our Thai refinement messages reach the client; schema internals do not. */
export function toFilterErrorMessage(
    issues: readonly { readonly code: string; readonly message: string }[],
): string {
    const custom = issues.find((issue) => issue.code === "custom");
    return custom?.message ?? LEAVE_REPORT_ERROR_MESSAGES.invalidFilters;
}

export function toLeaveReportErrorResponse(
    error: unknown,
    operation: "analytics" | "export",
): NextResponse {
    if (error instanceof LeaveReportViewParamError) {
        return withNoStore(jsonError(LEAVE_REPORT_ERROR_MESSAGES.invalidView, 400));
    }
    if (
        error instanceof LeaveCapabilityDeniedError
        || error instanceof WorkforceAuthorizationError
    ) {
        return withNoStore(jsonError(LEAVE_REPORT_ERROR_MESSAGES.forbidden, 403));
    }
    if (error instanceof LeaveReportRowLimitError) {
        return withNoStore(jsonError(error.message, 400, {
            maxRows: error.maxRows,
            recordCount: error.recordCount,
        }));
    }
    if (error instanceof LeaveReportEmployeeNotFoundError) {
        return withNoStore(jsonError(error.message, 404));
    }
    console.error("Leave report request failed", {
        operation,
        errorType: error instanceof Error ? error.name : "UnknownError",
        errorMessage: error instanceof Error ? error.message : undefined,
    });
    return withNoStore(jsonError(
        operation === "analytics"
            ? LEAVE_REPORT_ERROR_MESSAGES.loadFailed
            : LEAVE_REPORT_ERROR_MESSAGES.exportFailed,
        500,
    ));
}

export async function handleLeaveReportAnalytics(
    searchParams: URLSearchParams,
    context: LeaveAuthorizationContext,
): Promise<NextResponse> {
    try {
        const resolved = await resolveRequestedLeaveReportView(
            searchParams,
            context,
            "leave.report.read",
        );
        const parsed = leaveAnalyticsQuerySchema.safeParse(toResolvedQueryInput(searchParams, resolved));
        if (!parsed.success) {
            return withNoStore(jsonError(toFilterErrorMessage(parsed.error.issues), 400));
        }
        return withNoStore(NextResponse.json(
            await readLeaveAnalytics(parsed.data, resolved.actorEmployeeId),
        ));
    } catch (error) {
        return toLeaveReportErrorResponse(error, "analytics");
    }
}

export interface LeaveReportExportAuditEvent {
    readonly view: LeaveReportScope["view"];
    readonly filters: LeaveReportScope["filters"];
    readonly recordCount: number;
    readonly employeeCount: number;
}

/**
 * GET /api/leave/reports/export. `metaOnly=1` returns counts and limits;
 * `format=xlsx` returns the workbook and reports the download (view and
 * filters only, never free text) through `onDownload`.
 */
export async function handleLeaveReportExport(
    searchParams: URLSearchParams,
    context: LeaveAuthorizationContext,
    onDownload: (event: LeaveReportExportAuditEvent) => void,
): Promise<Response> {
    try {
        const resolved = await resolveRequestedLeaveReportView(
            searchParams,
            context,
            "leave.report.export",
        );
        const parsed = leaveReportExportQuerySchema.safeParse(toResolvedQueryInput(searchParams, resolved));
        if (!parsed.success) {
            return withNoStore(jsonError(toFilterErrorMessage(parsed.error.issues), 400));
        }
        const { metaOnly, format, ...filters } = parsed.data;
        const scope: LeaveReportScope = {
            view: resolved.view,
            actorEmployeeId: resolved.actorEmployeeId,
            filters,
        };
        const meta = await getLeaveReportExportMeta(scope);
        if (metaOnly === "1" || format === undefined) {
            return withNoStore(NextResponse.json(meta));
        }
        if (meta.requestCount > meta.maxRows) {
            return withNoStore(jsonError(
                `ส่งออกข้อมูลการลาได้ไม่เกิน ${meta.maxRows} รายการต่อครั้ง กรุณาเลือกช่วงเดือน ประเภทการลา หรือแผนกให้แคบลง`,
                400,
                { maxRows: meta.maxRows, recordCount: meta.requestCount },
            ));
        }
        const response = await createLeaveReportExportXlsxResponse(scope);
        onDownload({
            view: scope.view,
            filters: scope.filters,
            recordCount: meta.requestCount,
            employeeCount: meta.employeeCount,
        });
        return response;
    } catch (error) {
        return toLeaveReportErrorResponse(error, "export");
    }
}
