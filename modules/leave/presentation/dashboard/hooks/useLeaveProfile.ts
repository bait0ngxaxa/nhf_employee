import { apiPost } from "@/lib/client/api-client";
import { API_ROUTES } from "@/lib/ssot/routes";
import {
    requestLeaveCancellation,
    submitLeaveNotTakenRequest,
} from "../api";
import { useBridgedLeaveQuery } from "./useBridgedLeaveQuery";
import type { LeaveHistoryFilters, LeaveHistoryMetadata } from "../../../application/queries/history-filters";
import type { LeaveSubmissionState } from "../../../domain/approver-eligibility";
import type { LeaveQuotaSummary, LeaveRequestSummary } from "../../types";

export type LeaveQuota = LeaveQuotaSummary;

export type LeaveQuotaBalance = Pick<
    LeaveQuota,
    | "totalDays"
    | "carryBalanceDays"
    | "carryCreditDays"
    | "effectiveTotalDays"
    | "usedDays"
    | "remainingDays"
>;

export type LeaveRequest = LeaveRequestSummary;

export interface LeaveProfileResponse {
    quotas: LeaveQuota[];
    history: LeaveRequest[];
    metadata: LeaveHistoryMetadata;
    /** Missing while an older server still answers during a deployment. */
    submissionState?: LeaveSubmissionState;
}

export interface UseLeaveProfileOptions {
    page?: number;
    filters?: LeaveHistoryFilters;
    enabled?: boolean;
}

export interface UseLeaveProfileResult {
    quotas: LeaveQuota[];
    history: LeaveRequest[];
    metadata: LeaveProfileResponse["metadata"] | undefined;
    submissionState?: LeaveSubmissionState;
    /** The first load: there is nothing to show yet. */
    isLoading: boolean;
    /** Another page or filter is loading and the previous rows are still shown. */
    isRefreshing: boolean;
    /** The current filter or page could not be loaded and there is nothing to show for it. */
    isFailed: boolean;
    /** False until the first load succeeds: then the quota is unknown as well. */
    hasAnswer: boolean;
    error: unknown;
    mutate: () => Promise<unknown>;
    cancelLeave: (leaveId: string) => Promise<boolean>;
    requestApprovedCancellation: (leaveId: string, reason?: string) => Promise<boolean>;
    requestNotTaken: (leaveId: string, note: string) => Promise<boolean>;
}

export function buildLeaveProfileUrl(
    page: number,
    filters: LeaveHistoryFilters = {},
): string {
    const searchParams = new URLSearchParams({
        page: String(page),
        limit: "10",
    });
    const query = filters.query?.trim();

    if (query) {
        searchParams.set("q", query);
    }
    if (filters.leaveType) {
        searchParams.set("leaveType", filters.leaveType);
    }
    if (filters.status) {
        searchParams.set("status", filters.status);
    }
    if (filters.year !== undefined) {
        searchParams.set("year", String(filters.year));
    }

    return `${API_ROUTES.leave.me}?${searchParams.toString()}`;
}

export function useLeaveProfile(
    options: UseLeaveProfileOptions | number = {},
): UseLeaveProfileResult {
    const normalizedOptions = typeof options === "number"
        ? { page: options }
        : options;
    const normalizedPage = normalizedOptions.page ?? 1;
    const normalizedFilters = normalizedOptions.filters ?? {};
    const enabled = normalizedOptions.enabled !== false;
    const url = enabled ? buildLeaveProfileUrl(normalizedPage, normalizedFilters) : null;
    const { data, last, error, isLoading, isRefreshing, isFailed, mutate } = useBridgedLeaveQuery<LeaveProfileResponse>(url);

    const cancelLeave = async (leaveId: string) => {
        try {
            const response = await apiPost(API_ROUTES.leave.cancel, { leaveId });

            if (!response.success) {
                throw new Error(
                    response.errorThai || response.error || "ไม่สามารถยกเลิกคำขอลาได้",
                );
            }

            // Immediately re-fetch the data to reflect the CANCELLED status & restored quota
            await mutate();
            return true;
        } catch (error) {
            console.error("Cancel leave error:", error);
            throw error;
        }
    };

    const requestNotTaken = async (leaveId: string, note: string): Promise<boolean> => {
        await submitLeaveNotTakenRequest({ leaveId, note });
        await mutate();
        return true;
    };

    const requestApprovedCancellation = async (
        leaveId: string,
        reason?: string,
    ): Promise<boolean> => {
        await requestLeaveCancellation({ leaveId, reason });
        await mutate();
        return true;
    };

    return {
        // These, and the years to choose from, do not depend on the filter or the page.
        quotas: last?.data.quotas || [],
        submissionState: last?.data.submissionState,
        history: data?.history || [],
        metadata: isFailed && last?.data.metadata
            ? { ...last.data.metadata, currentPage: normalizedPage }
            : data?.metadata,
        isLoading,
        isRefreshing,
        isFailed,
        hasAnswer: last !== undefined,
        error,
        mutate,
        cancelLeave,
        requestApprovedCancellation,
        requestNotTaken,
    };
}
