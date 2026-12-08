"use client";

import useSWR, { type SWRResponse } from "swr";

import { apiGet } from "@/lib/client/api-client";
import { API_ROUTES } from "@/lib/ssot/routes";
import type { LeaveAnalyticsResponse } from "../../../domain/analytics-response";

async function fetchLeaveReportAnalytics(url: string): Promise<LeaveAnalyticsResponse> {
    const response = await apiGet<LeaveAnalyticsResponse>(url);
    if (!response.success) {
        throw new Error(response.errorThai || "โหลดรายงานการลาไม่สำเร็จ");
    }
    return response.data;
}

/** The server decides the scope; the client only names the view and filters. */
export function useLeaveReportAnalytics(
    params: URLSearchParams,
): SWRResponse<LeaveAnalyticsResponse, Error> {
    return useSWR(`${API_ROUTES.leave.reportsAnalytics}?${params.toString()}`, fetchLeaveReportAnalytics, {
        revalidateOnFocus: false,
        shouldRetryOnError: false,
        keepPreviousData: true,
    });
}
