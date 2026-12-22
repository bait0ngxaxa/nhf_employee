import {
    IT_OPERATOR_QUEUE_ASSIGNEE_ME,
    IT_TICKET_STATUS_LABELS,
    type ITOperatorQueueStatusFilter,
    type ITOperatorQueueViewCounts,
} from "../../contracts";
import type { ITOperatorQueueFilters } from "./operator-queue-url";

export type ITOperatorQueueViewId =
    | "unclaimed"
    | "mine"
    | "waitingRequester"
    | "awaitingClosure"
    | "active"
    | "history";

export interface ITOperatorQueueView {
    readonly id: ITOperatorQueueViewId;
    readonly label: string;
    readonly filters: Pick<ITOperatorQueueFilters, "status" | "assignmentState" | "assigneeUserId">;
    readonly countKey: keyof ITOperatorQueueViewCounts | null;
    /** The view itself fixes the assignment, so no assignee filter applies. */
    readonly fixesAssignment: boolean;
    readonly emptyMessage: string;
}

/** The operator queue views, in display order. */
export const IT_OPERATOR_QUEUE_VIEWS: readonly ITOperatorQueueView[] = Object.freeze([
    {
        id: "unclaimed",
        label: "รอรับงาน",
        filters: { status: "ACTIONABLE", assignmentState: "UNASSIGNED" },
        countKey: "unclaimed",
        fixesAssignment: true,
        emptyMessage: "ไม่มีงานรอรับ",
    },
    {
        id: "mine",
        label: "งานของฉัน",
        filters: {
            status: "ACTIONABLE",
            assignmentState: "ASSIGNED",
            assigneeUserId: IT_OPERATOR_QUEUE_ASSIGNEE_ME,
        },
        countKey: "mine",
        fixesAssignment: true,
        emptyMessage: "คุณไม่มีงานที่ต้องทำต่อ",
    },
    {
        id: "waitingRequester",
        label: "รอผู้แจ้ง",
        filters: { status: "WAITING_REQUESTER" },
        countKey: "waitingRequester",
        fixesAssignment: false,
        emptyMessage: "ไม่มี Ticket ที่รอข้อมูลจากผู้แจ้ง",
    },
    {
        id: "awaitingClosure",
        label: "รอปิดงาน",
        filters: { status: "RESOLVED" },
        countKey: "awaitingClosure",
        fixesAssignment: false,
        emptyMessage: "ไม่มี Ticket ที่รอปิดงาน",
    },
    {
        id: "active",
        label: "งานที่เปิดอยู่ทั้งหมด",
        filters: { status: "ACTIVE" },
        countKey: "active",
        fixesAssignment: false,
        emptyMessage: "ไม่มี Ticket ที่เปิดอยู่",
    },
    {
        id: "history",
        label: "ประวัติ",
        filters: { status: "HISTORY" },
        countKey: null,
        fixesAssignment: false,
        emptyMessage: "ยังไม่มี Ticket ในประวัติ",
    },
] satisfies readonly ITOperatorQueueView[]);

/** Finds the view a filter set belongs to; `null` when no view covers it. */
export function findITOperatorQueueView(filters: ITOperatorQueueFilters): ITOperatorQueueView | null {
    return IT_OPERATOR_QUEUE_VIEWS.find((view) => view.filters.status === filters.status
        && (!view.fixesAssignment || (
            view.filters.assigneeUserId === filters.assigneeUserId
            // A named assignee already implies an assigned Ticket.
            && (view.filters.assigneeUserId !== undefined
                || view.filters.assignmentState === filters.assignmentState)
        ))) ?? null;
}

/** Applies a view's status and assignment while keeping the search and the other filters. */
export function selectITOperatorQueueView(
    filters: ITOperatorQueueFilters,
    view: ITOperatorQueueView,
): ITOperatorQueueFilters {
    return {
        ...withoutITOperatorQueueAssignment(filters),
        ...view.filters,
    };
}

export function withoutITOperatorQueueAssignment(filters: ITOperatorQueueFilters): ITOperatorQueueFilters {
    const { assignmentState: _assignmentState, assigneeUserId: _assigneeUserId, ...rest } = filters;
    return rest;
}

export function getITOperatorQueueStatusLabel(status: ITOperatorQueueStatusFilter): string {
    switch (status) {
        case "ALL": return "ทุกสถานะ";
        case "ACTIONABLE": return "รอ IT ดำเนินการ";
        case "ACTIVE": return "งานที่เปิดอยู่ทั้งหมด";
        case "HISTORY": return "ประวัติ";
        default: return IT_TICKET_STATUS_LABELS[status];
    }
}
