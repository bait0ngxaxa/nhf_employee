import {
    IT_OPERATOR_QUEUE_ASSIGNEE_ME,
    IT_TICKET_PRIORITY_LABELS,
    IT_TICKET_TYPE_LABELS,
    type ITOperatorQueueAssigneeFilter,
    type ITOperatorReferenceData,
} from "../../contracts";
import type { ITOperatorQueueFilters } from "./operator-queue-url";
import {
    findITOperatorQueueView,
    getITOperatorQueueStatusLabel,
    withoutITOperatorQueueAssignment,
} from "./operator-queue-views";

export const IT_OPERATOR_QUEUE_UNLISTED_CATEGORY_LABEL = "หมวดหมู่ที่ปิดใช้งานหรือไม่อยู่ในรายการ";

export interface ITOperatorQueueFilterChip {
    readonly id: "status" | "type" | "category" | "priority" | "triage" | "assignee";
    readonly label: string;
    readonly remove: (current: ITOperatorQueueFilters) => ITOperatorQueueFilters;
}

export function getITOperatorQueueAssigneeLabel(
    assignee: ITOperatorQueueAssigneeFilter,
    reference: ITOperatorReferenceData | null,
): string {
    if (assignee === IT_OPERATOR_QUEUE_ASSIGNEE_ME) return "ฉัน";
    return reference?.assignableOperators.find((operator) => operator.userId === assignee)?.displayName
        ?? "ผู้รับผิดชอบที่ไม่อยู่ในรายการ";
}

/**
 * Active filters other than the search and whatever the selected view already
 * fixes. A status that belongs to no view is itself a removable filter.
 */
export function getITOperatorQueueFilterChips(
    filters: ITOperatorQueueFilters,
    reference: ITOperatorReferenceData | null,
): readonly ITOperatorQueueFilterChip[] {
    const view = findITOperatorQueueView(filters);
    const chips: ITOperatorQueueFilterChip[] = [];
    if (view === null) {
        chips.push({
            id: "status",
            label: `สถานะ: ${getITOperatorQueueStatusLabel(filters.status)}`,
            remove: (current) => ({ ...current, status: "ACTIVE" }),
        });
    }
    if (filters.type !== undefined) {
        chips.push({
            id: "type",
            label: `ประเภท: ${IT_TICKET_TYPE_LABELS[filters.type]}`,
            remove: ({ type: _type, ...rest }) => rest,
        });
    }
    if (filters.categoryId !== undefined) {
        const { categoryId } = filters;
        const name = categoryId === "uncategorized"
            ? "ยังไม่จัดหมวดหมู่"
            : reference?.categories.find((category) => category.id === categoryId)?.name
                ?? IT_OPERATOR_QUEUE_UNLISTED_CATEGORY_LABEL;
        chips.push({
            id: "category",
            label: `หมวดหมู่: ${name}`,
            remove: ({ categoryId: _categoryId, ...rest }) => rest,
        });
    }
    if (filters.priority !== undefined) {
        chips.push({
            id: "priority",
            label: `Priority: ${IT_TICKET_PRIORITY_LABELS[filters.priority]}`,
            remove: ({ priority: _priority, ...rest }) => rest,
        });
    }
    if (filters.triageState !== undefined) {
        chips.push({
            id: "triage",
            label: `การประเมิน: ${filters.triageState === "TRIAGED" ? "ประเมินแล้ว" : "ยังไม่ประเมิน"}`,
            remove: ({ triageState: _triageState, ...rest }) => rest,
        });
    }
    if (!view?.fixesAssignment
        && (filters.assigneeUserId !== undefined || filters.assignmentState !== undefined)) {
        const name = filters.assigneeUserId !== undefined
            ? getITOperatorQueueAssigneeLabel(filters.assigneeUserId, reference)
            : filters.assignmentState === "UNASSIGNED" ? "ยังไม่มีผู้รับผิดชอบ" : "มอบหมายแล้ว";
        chips.push({
            id: "assignee",
            label: `ผู้รับผิดชอบ: ${name}`,
            remove: withoutITOperatorQueueAssignment,
        });
    }
    return chips;
}

/** Clears the search and every extra filter, keeping the selected view (or the default one). */
export function clearITOperatorQueueFilters(filters: ITOperatorQueueFilters): ITOperatorQueueFilters {
    return findITOperatorQueueView(filters)?.filters ?? { status: "ACTIVE" };
}
