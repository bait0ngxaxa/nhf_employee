import type { ITTicketPriority, ITTicketType } from "@prisma/client";

import {
    APP_ROUTES,
    IT_DASHBOARD_TAB_QUERY_KEY,
    IT_DASHBOARD_TABS,
} from "@/lib/ssot/routes";

import {
    IT_OPERATOR_QUEUE_ASSIGNEE_ME,
    IT_TICKET_DATABASE_INT_MAX,
    IT_TICKET_PRIORITY_OPTIONS,
    IT_TICKET_STATUS_OPTIONS,
    IT_TICKET_TYPE_OPTIONS,
    normalizeITOperatorQueueSearch,
    type ITOperatorQueueAssigneeFilter,
    type ITOperatorQueueStatusFilter,
} from "../../contracts";

/** Applied operator-queue filters; mirrors the validated queue API input. */
export interface ITOperatorQueueFilters {
    readonly status: ITOperatorQueueStatusFilter;
    readonly type?: ITTicketType;
    readonly priority?: ITTicketPriority;
    readonly triageState?: "TRIAGED" | "UNTRIAGED";
    readonly categoryId?: number | "uncategorized";
    readonly assignmentState?: "ASSIGNED" | "UNASSIGNED";
    readonly assigneeUserId?: ITOperatorQueueAssigneeFilter;
    /** Trimmed and within the queue search limits. */
    readonly search?: string;
}

export const IT_OPERATOR_QUEUE_DEFAULT_FILTERS: ITOperatorQueueFilters = Object.freeze({
    status: "ACTIVE",
});

/**
 * Workspace URL keys. They are namespaced so they never collide with the
 * analytics report keys sharing the same `/dashboard/it` URL.
 */
export const IT_OPERATOR_QUEUE_URL_KEYS = Object.freeze({
    status: "queueStatus",
    type: "queueType",
    priority: "queuePriority",
    triageState: "queueTriage",
    categoryId: "queueCategory",
    assignmentState: "queueAssignment",
    assigneeUserId: "queueAssignee",
    search: "queueSearch",
} as const);

type SearchParamsReader = Pick<URLSearchParams, "get">;

function parsePositiveId(value: string | null): number | undefined {
    if (value === null || !/^[1-9]\d{0,9}$/.test(value)) return undefined;
    const id = Number(value);
    return id <= IT_TICKET_DATABASE_INT_MAX ? id : undefined;
}

function parseAssignee(value: string | null): ITOperatorQueueAssigneeFilter | undefined {
    return value === IT_OPERATOR_QUEUE_ASSIGNEE_ME ? value : parsePositiveId(value);
}

function parseStatus(value: string | null): ITOperatorQueueStatusFilter {
    if (value === "ACTIVE" || value === "ACTIONABLE" || value === "HISTORY" || value === "ALL") return value;
    return IT_TICKET_STATUS_OPTIONS.find((option) => option.value === value)?.value ?? "ACTIVE";
}

/**
 * Reads queue filters from the URL. Unknown or malformed values fall back to
 * "no filter" (or the ACTIVE view), never to a broader scope than requested
 * by a valid value. The server validates and authorizes every request again.
 */
export function parseITOperatorQueueUrlFilters(params: SearchParamsReader): ITOperatorQueueFilters {
    const keys = IT_OPERATOR_QUEUE_URL_KEYS;
    const type = IT_TICKET_TYPE_OPTIONS.find((option) => option.value === params.get(keys.type))?.value;
    const priority = IT_TICKET_PRIORITY_OPTIONS
        .find((option) => option.value === params.get(keys.priority))?.value;
    const triage = params.get(keys.triageState);
    const rawCategory = params.get(keys.categoryId);
    const categoryId = rawCategory === "uncategorized" ? "uncategorized" : parsePositiveId(rawCategory);
    const assignment = params.get(keys.assignmentState);
    const assignmentState = assignment === "ASSIGNED" || assignment === "UNASSIGNED" ? assignment : undefined;
    const assigneeUserId = assignmentState === "UNASSIGNED"
        ? undefined
        : parseAssignee(params.get(keys.assigneeUserId));
    const search = normalizeITOperatorQueueSearch(params.get(keys.search) ?? "");

    return {
        status: parseStatus(params.get(keys.status)),
        ...(type ? { type } : {}),
        ...(priority ? { priority } : {}),
        ...(triage === "TRIAGED" || triage === "UNTRIAGED" ? { triageState: triage } : {}),
        ...(categoryId !== undefined ? { categoryId } : {}),
        ...(assigneeUserId !== undefined
            ? { assignmentState: "ASSIGNED" as const, assigneeUserId }
            : assignmentState ? { assignmentState } : {}),
        ...(search !== null ? { search } : {}),
    };
}

/** True when the URL names at least one queue filter. */
export function hasITOperatorQueueUrlFilters(params: SearchParamsReader): boolean {
    return Object.values(IT_OPERATOR_QUEUE_URL_KEYS).some((key) => params.get(key) !== null);
}

/** Stable identity for a filter set, independent of property order. */
export function getITOperatorQueueFiltersKey(filters: ITOperatorQueueFilters): string {
    return JSON.stringify([
        filters.status,
        filters.type ?? null,
        filters.priority ?? null,
        filters.triageState ?? null,
        filters.categoryId ?? null,
        filters.assignmentState ?? null,
        filters.assigneeUserId ?? null,
        filters.search ?? null,
    ]);
}

/** Writes queue filters into a copy of the URL parameters, keeping every other key. */
export function writeITOperatorQueueUrlFilters(
    current: URLSearchParams,
    filters: ITOperatorQueueFilters,
): URLSearchParams {
    const keys = IT_OPERATOR_QUEUE_URL_KEYS;
    const params = new URLSearchParams(current.toString());
    for (const key of Object.values(keys)) params.delete(key);
    params.set(keys.status, filters.status);
    if (filters.type) params.set(keys.type, filters.type);
    if (filters.priority) params.set(keys.priority, filters.priority);
    if (filters.triageState) params.set(keys.triageState, filters.triageState);
    if (filters.categoryId !== undefined) params.set(keys.categoryId, String(filters.categoryId));
    if (filters.assignmentState) params.set(keys.assignmentState, filters.assignmentState);
    if (filters.assigneeUserId !== undefined) params.set(keys.assigneeUserId, String(filters.assigneeUserId));
    if (filters.search) params.set(keys.search, filters.search);
    return params;
}

/** Query string for `GET /api/it/operator/tickets`. */
export function toITOperatorQueueApiQuery(filters: ITOperatorQueueFilters, cursor?: string): string {
    const params = new URLSearchParams({ status: filters.status });
    if (filters.type) params.set("type", filters.type);
    if (filters.priority) params.set("priority", filters.priority);
    if (filters.triageState) params.set("triageState", filters.triageState);
    if (filters.categoryId !== undefined) params.set("categoryId", String(filters.categoryId));
    if (filters.assignmentState) params.set("assignmentState", filters.assignmentState);
    if (filters.assigneeUserId !== undefined) params.set("assigneeUserId", String(filters.assigneeUserId));
    if (filters.search) params.set("search", filters.search);
    if (cursor !== undefined) params.set("cursor", cursor);
    return params.toString();
}

/** Canonical Dashboard link that opens the operator queue tab with filters applied. */
export function buildITOperatorQueueHref(filters: ITOperatorQueueFilters): string {
    const params = writeITOperatorQueueUrlFilters(
        new URLSearchParams({ [IT_DASHBOARD_TAB_QUERY_KEY]: IT_DASHBOARD_TABS.queue }),
        filters,
    );
    return `${APP_ROUTES.dashboardIT}?${params.toString()}`;
}

/** Operator detail link that carries the queue filters, so its back link can restore them. */
export function buildITOperatorQueueTicketHref(ticketId: number, filters: ITOperatorQueueFilters): string {
    const path = `${APP_ROUTES.dashboardITQueue}/${ticketId}`;
    return getITOperatorQueueFiltersKey(filters) === getITOperatorQueueFiltersKey(IT_OPERATOR_QUEUE_DEFAULT_FILTERS)
        ? path
        : `${path}?${writeITOperatorQueueUrlFilters(new URLSearchParams(), filters).toString()}`;
}
