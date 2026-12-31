import useSWR from "swr";
import { apiPost } from "@/lib/client/api-client";
import { apiGet } from "@/lib/client/api-client";
import { API_ROUTES } from "@/lib/ssot/routes";
import {
    requestLeaveCancellation,
    submitLeaveNotTakenRequest,
} from "../api";
import type { LeaveHistoryFilters, LeaveHistoryMetadata } from "../../../application/queries/history-filters";
import type { LeaveQuotaSummary, LeaveRequestSummary } from "../../types";

interface LoadedLeaveProfile {
    /** Tells the answer of the current request from the one kept from the previous page or filter. */
    url: string;
    profile: LeaveProfileResponse;
}

const fetcher = async (url: string): Promise<LoadedLeaveProfile> => {
    const res = await apiGet<LeaveProfileResponse>(url);
    if (!res.success) throw new Error(res.errorThai || res.error);
    return { url, profile: res.data };
};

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
    /** The first load: there is nothing to show yet. */
    isLoading: boolean;
    /** Another page or filter is loading and the previous rows are still shown. */
    isRefreshing: boolean;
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
    const { data: loaded, error, isLoading, mutate } = useSWR<LoadedLeaveProfile, unknown>(
        url,
        fetcher,
        {
            revalidateOnFocus: false,
            revalidateIfStale: false,
            shouldRetryOnError: false,
            dedupingInterval: 60_000,
            keepPreviousData: true,
        },
    );
    // Previous rows bridge a load only. After a failure they would pass for the new filter's result.
    const data = loaded && url !== null && (loaded.url === url || isLoading)
        ? loaded.profile
        : undefined;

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
        quotas: data?.quotas || [],
        history: data?.history || [],
        metadata: data?.metadata,
        isLoading: isLoading && data === undefined,
        isRefreshing: isLoading && data !== undefined,
        error,
        mutate: () => mutate(),
        cancelLeave,
        requestApprovedCancellation,
        requestNotTaken,
    };
}
