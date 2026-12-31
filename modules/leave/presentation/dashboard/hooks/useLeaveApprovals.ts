import { API_ROUTES } from "@/lib/ssot/routes";
import type { LeaveApprovalItem } from "../../types";
import type { LeavePaginationMetadata as LeaveApprovalPaginationMetadata } from "../../types";
import type { LeaveHistoryFilters, LeaveHistoryMetadata } from "../../../application/queries/history-filters";
import { useBridgedLeaveQuery } from "./useBridgedLeaveQuery";

export type { LeavePaginationMetadata as LeaveApprovalPaginationMetadata } from "../../types";

export type PendingLeave = LeaveApprovalItem;

export interface LeaveApprovalsResponse {
    pending: PendingLeave[];
    notTakenPending: PendingLeave[];
    history: PendingLeave[];
    cancellationPending: PendingLeave[];
    metadata: {
        pending: LeaveApprovalPaginationMetadata;
        notTakenPending: LeaveApprovalPaginationMetadata;
        history: LeaveHistoryMetadata;
        cancellationPending: LeaveApprovalPaginationMetadata;
    };
}

export interface UseLeaveApprovalsOptions {
    pendingPage: number;
    notTakenPage: number;
    historyPage: number;
    cancellationPage: number;
    historyFilters?: LeaveHistoryFilters;
    enabled?: boolean;
}

export interface UseLeaveApprovalsResult {
    pending: PendingLeave[];
    notTakenPending: PendingLeave[];
    history: PendingLeave[];
    cancellationPending: PendingLeave[];
    metadata: LeaveApprovalsResponse["metadata"] | undefined;
    /** The first load: there is nothing to show yet. */
    isLoading: boolean;
    /** Another page or filter is loading and the previous answer is still shown. */
    isRefreshing: boolean;
    isError: unknown;
    mutate: () => Promise<unknown>;
}

export function buildLeaveApprovalsUrl({
    pendingPage,
    notTakenPage,
    historyPage,
    cancellationPage,
    historyFilters = {},
}: UseLeaveApprovalsOptions): string {
    const searchParams = new URLSearchParams({
        pendingPage: String(pendingPage),
        notTakenPage: String(notTakenPage),
        historyPage: String(historyPage),
        cancellationPage: String(cancellationPage),
    });
    const query = historyFilters.query?.trim();

    if (query) {
        searchParams.set("historyQuery", query);
    }
    if (historyFilters.leaveType) {
        searchParams.set("historyLeaveType", historyFilters.leaveType);
    }
    if (historyFilters.status) {
        searchParams.set("historyStatus", historyFilters.status);
    }
    if (historyFilters.year !== undefined) {
        searchParams.set("historyYear", String(historyFilters.year));
    }

    return `${API_ROUTES.leave.approvals}?${searchParams.toString()}`;
}

export function useLeaveApprovals({
    historyFilters,
    enabled = true,
    ...pages
}: UseLeaveApprovalsOptions): UseLeaveApprovalsResult {
    const { data, error, isLoading, isRefreshing, mutate } = useBridgedLeaveQuery<LeaveApprovalsResponse>(
        enabled ? buildLeaveApprovalsUrl({ ...pages, historyFilters }) : null,
    );

    return {
        pending: data?.pending || [],
        notTakenPending: data?.notTakenPending || [],
        history: data?.history || [],
        cancellationPending: data?.cancellationPending || [],
        metadata: data?.metadata,
        isLoading,
        isRefreshing,
        isError: error,
        mutate,
    };
}
