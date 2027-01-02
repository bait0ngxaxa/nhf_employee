import { API_ROUTES } from "@/lib/ssot/routes";
import type { LeaveApprovalHistoryItem, LeaveApprovalItem } from "../../types";
import type { LeavePaginationMetadata as LeaveApprovalPaginationMetadata } from "../../types";
import type { LeaveHistoryFilters, LeaveHistoryMetadata } from "../../../application/queries/history-filters";
import { useBridgedLeaveQuery } from "./useBridgedLeaveQuery";

export type { LeavePaginationMetadata as LeaveApprovalPaginationMetadata } from "../../types";

export type PendingLeave = LeaveApprovalItem;

export interface LeaveApprovalsResponse {
    pending: PendingLeave[];
    notTakenPending: PendingLeave[];
    history: LeaveApprovalHistoryItem[];
    cancellationPending: PendingLeave[];
    metadata: {
        pending: LeaveApprovalPaginationMetadata;
        notTakenPending: LeaveApprovalPaginationMetadata;
        history: LeaveHistoryMetadata;
        cancellationPending: LeaveApprovalPaginationMetadata;
    };
}

export type LeaveApprovalGroup = keyof LeaveApprovalsResponse["metadata"];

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
    history: LeaveApprovalHistoryItem[];
    cancellationPending: PendingLeave[];
    metadata: LeaveApprovalsResponse["metadata"] | undefined;
    /** The first load: there is nothing to show yet. */
    isLoading: boolean;
    /** Another page or filter is loading and the previous answer is still shown. */
    isRefreshing: boolean;
    /** The first load failed: nothing is known about any group. */
    isFailed: boolean;
    /** Groups whose own page or filter could not be loaded. The others keep their answer. */
    failedGroups: Record<LeaveApprovalGroup, boolean>;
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

/** One request loads every group; these are the parameters that change each of them. */
const GROUP_PARAMETERS: Record<LeaveApprovalGroup, readonly string[]> = {
    pending: ["pendingPage"],
    notTakenPending: ["notTakenPage"],
    cancellationPending: ["cancellationPage"],
    history: ["historyPage", "historyQuery", "historyLeaveType", "historyStatus", "historyYear"],
};

function hasSameParameters(group: LeaveApprovalGroup, left: string, right: string): boolean {
    const leftParams = new URLSearchParams(left.split("?")[1]);
    const rightParams = new URLSearchParams(right.split("?")[1]);
    return GROUP_PARAMETERS[group].every((name) => leftParams.get(name) === rightParams.get(name));
}

export function useLeaveApprovals({
    historyFilters,
    enabled = true,
    ...pages
}: UseLeaveApprovalsOptions): UseLeaveApprovalsResult {
    const url = enabled ? buildLeaveApprovalsUrl({ ...pages, historyFilters }) : null;
    const { last, error, isLoading, isRefreshing, isFailed, mutate } = useBridgedLeaveQuery<LeaveApprovalsResponse>(url);
    const isGroupFailed = (group: LeaveApprovalGroup): boolean =>
        isFailed && (!last || url === null || !hasSameParameters(group, last.url, url));
    const failedGroups: Record<LeaveApprovalGroup, boolean> = {
        pending: isGroupFailed("pending"),
        notTakenPending: isGroupFailed("notTakenPending"),
        cancellationPending: isGroupFailed("cancellationPending"),
        history: isGroupFailed("history"),
    };
    const itemsOf = <Group extends LeaveApprovalGroup>(group: Group): LeaveApprovalsResponse[Group] | [] =>
        (failedGroups[group] ? undefined : last?.data[group]) ?? [];
    const metadata = last?.data.metadata;

    return {
        pending: itemsOf("pending"),
        notTakenPending: itemsOf("notTakenPending"),
        history: itemsOf("history"),
        cancellationPending: itemsOf("cancellationPending"),
        // A group that failed stays on the page that was asked for, so that the user can go back.
        metadata: metadata && isFailed
            ? {
                pending: { ...metadata.pending, currentPage: pages.pendingPage },
                notTakenPending: { ...metadata.notTakenPending, currentPage: pages.notTakenPage },
                cancellationPending: { ...metadata.cancellationPending, currentPage: pages.cancellationPage },
                history: { ...metadata.history, currentPage: pages.historyPage },
            }
            : metadata,
        isLoading,
        isRefreshing,
        isFailed: isFailed && !last,
        failedGroups,
        isError: error,
        mutate,
    };
}
