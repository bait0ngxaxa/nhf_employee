import { describe, expect, it } from "vitest";

import { buildITOperatorQueueHref, parseITOperatorQueueUrlFilters } from "./operator-queue-url";
import {
    IT_OPERATOR_QUEUE_VIEWS,
    findITOperatorQueueView,
    selectITOperatorQueueView,
} from "./operator-queue-views";

describe("IT operator queue views", () => {
    it("lists the approved views in order", () => {
        expect(IT_OPERATOR_QUEUE_VIEWS.map(({ label, countKey }) => [label, countKey])).toEqual([
            ["รอรับงาน", "unclaimed"],
            ["งานของฉัน", "mine"],
            ["รอผู้แจ้ง", "waitingRequester"],
            ["รอปิดงาน", "awaitingClosure"],
            ["งานที่เปิดอยู่ทั้งหมด", "active"],
            ["ประวัติ", null],
        ]);
    });

    it("finds every view from its own filters, also after a URL round trip and with other filters", () => {
        for (const view of IT_OPERATOR_QUEUE_VIEWS) {
            expect(findITOperatorQueueView(view.filters)?.id).toBe(view.id);
            const href = buildITOperatorQueueHref({ ...view.filters, priority: "P1", search: "จอ" });
            const parsed = parseITOperatorQueueUrlFilters(new URL(href, "http://localhost").searchParams);
            expect(parsed).toEqual({ ...view.filters, priority: "P1", search: "จอ" });
            expect(findITOperatorQueueView(parsed)?.id).toBe(view.id);
        }
    });

    it("matches the status-only views whatever the assignment is", () => {
        expect(findITOperatorQueueView({ status: "ACTIVE", assignmentState: "UNASSIGNED" })?.id).toBe("active");
        expect(findITOperatorQueueView({ status: "RESOLVED", assigneeUserId: 51 })?.id).toBe("awaitingClosure");
    });

    it("selects no view for any other combination", () => {
        for (const filters of [
            { status: "ALL" },
            { status: "OPEN" },
            { status: "CLOSED" },
            { status: "ACTIONABLE" },
            { status: "ACTIONABLE", assignmentState: "ASSIGNED" },
            { status: "ACTIONABLE", assignmentState: "ASSIGNED", assigneeUserId: 51 },
        ] as const) {
            expect(findITOperatorQueueView(filters)).toBeNull();
        }
    });

    it("sets the view's status and assignment and keeps the other filters", () => {
        const filters = {
            status: "ACTIVE",
            type: "INCIDENT",
            priority: "P0",
            triageState: "UNTRIAGED",
            categoryId: 4,
            search: "จอ",
            assignmentState: "ASSIGNED",
            assigneeUserId: 51,
        } as const;
        const kept = { type: "INCIDENT", priority: "P0", triageState: "UNTRIAGED", categoryId: 4, search: "จอ" };
        for (const view of IT_OPERATOR_QUEUE_VIEWS) {
            expect(selectITOperatorQueueView(filters, view)).toEqual({ ...kept, ...view.filters });
        }
    });
});
