import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { apiGet } from "@/lib/client/api-client";
import type { LeavePresentationCapabilities } from "../../application/types";
import type { LeaveApprovalsResponse, PendingLeave } from "./hooks/useLeaveApprovals";
import { ManagerApprovalDashboard } from "./ManagerApprovalDashboard";

vi.mock("@/lib/client/api-client", () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn() }));

const CAPABILITIES: LeavePresentationCapabilities = {
    canReadOwnRequests: true,
    canReadAssignedApprovals: true,
    canCreateOwnRequests: true,
    canCancelOwnRequests: true,
    canApproveAssignedRequests: true,
    canDecideAssignedCancellations: true,
    canRequestOwnNotTaken: true,
    canConfirmAssignedNotTaken: true,
    canManageApprovers: false,
    canManageCarryCredits: false,
    canReadLeaveReports: { assigned: false, organization: false },
    canExportLeaveReports: { assigned: false, organization: false },
    canManageRecovery: false,
};

function leaveOf(firstName: string, status: PendingLeave["status"]): PendingLeave {
    return {
        id: firstName, employeeId: 1, leaveType: "SICK", startDate: "2027-01-04T00:00:00.000Z",
        endDate: "2027-01-04T00:00:00.000Z", period: "FULL_DAY", durationDays: 1, reason: "ป่วย",
        emergencyReason: null, specialReason: null, overQuotaDays: 0, status, cancellationReason: null,
        cancellationRequestedAt: null, cancellationConfirmedAt: null, cancellationConfirmedById: null,
        notTakenReason: null, notTakenRequestedAt: null, notTakenConfirmedAt: null,
        createdAt: "2027-01-01T00:00:00.000Z", attachments: [],
        employee: { firstName, lastName: "ใจดี", nickname: null, position: "เจ้าหน้าที่", departmentId: 1, dept: null },
    };
}

function answerOf(decided: string[], waiting = "รอพิจารณา", pendingPage = 1): { success: true; data: LeaveApprovalsResponse } {
    const metadata = { currentPage: 1, totalPages: 1, totalItems: 1, itemsPerPage: 10 };
    return {
        success: true,
        data: {
            pending: [leaveOf(waiting, "PENDING")],
            notTakenPending: [],
            cancellationPending: [],
            history: decided.map((name) => ({ ...leaveOf(name, "APPROVED"), rejectReason: null })),
            metadata: {
                pending: { ...metadata, currentPage: pendingPage, totalPages: 2 },
                notTakenPending: metadata,
                cancellationPending: metadata,
                history: { ...metadata, availableYears: [2027] },
            },
        },
    };
}

function choose(select: string, option: string): void {
    fireEvent.click(screen.getByRole("combobox", { name: select }));
    fireEvent.click(screen.getByRole("option", { name: option }));
}

function openView(name: string | RegExp): void {
    fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0, ctrlKey: false });
}

function getSearch(): HTMLElement {
    return screen.getByRole("searchbox", { name: "ค้นหาชื่อพนักงานในประวัติการพิจารณา" });
}

/** The nearest element that says whether the text is being replaced. */
function isBusy(text: string): boolean {
    return screen.getByText(text).closest("[aria-busy='true']") !== null;
}

describe("ManagerApprovalDashboard while another filter or page loads", () => {
    let answers: ((value: unknown) => Promise<void>)[];
    let scrollIntoView: Mock<() => void>;

    beforeEach(() => {
        answers = [];
        vi.mocked(apiGet).mockReset().mockImplementation(() => new Promise((resolve) => {
            answers.push(async (value) => act(async () => resolve(value as never)));
        }));
        scrollIntoView = vi.fn<() => void>();
        Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: scrollIntoView, configurable: true });
        vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
    });

    afterEach(() => {
        Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
        vi.unstubAllGlobals();
    });

    async function openPage(decided = ["ผลเดิม"]) {
        const ui = (capabilities = CAPABILITIES): ReactElement => (
            <SWRConfig value={{ provider: () => new Map() }}>
                <ManagerApprovalDashboard leaveCapabilities={capabilities} hasApprovalRelationship />
            </SWRConfig>
        );
        const view = render(ui());
        expect(screen.getByRole("status", { name: "กำลังโหลดรายการอนุมัติการลา" })).toBeInTheDocument();
        await answers[0](answerOf(decided));
        openView("ประวัติการพิจารณา");
        fireEvent.click(screen.getByRole("button", { name: "ค้นหาและกรอง" }));
        return { rerender: (capabilities: LeavePresentationCapabilities) => view.rerender(ui(capabilities)) };
    }

    function expectOnlyHistoryBusy(): void {
        expect(isBusy("ผลเดิม ใจดี")).toBe(true);
        expect(screen.getByRole("button", { name: "ค้นหาและกรอง", hidden: true })).toHaveAttribute("aria-expanded", "true");
        openView(/^รอพิจารณา/);
        expect(isBusy("รอพิจารณา ใจดี")).toBe(false);
        expect(screen.getByRole("button", { name: "อนุมัติ" })).toBeEnabled();
    }

    it.each([
        ["type", () => choose("ประเภทการลา", "ลาป่วย"), "historyLeaveType=SICK"],
        ["year", () => choose("ปีที่ลา", "2570"), "historyYear=2027"],
    ])("keeps the panel open and the waiting requests after a change of %s", async (_case, change, parameter) => {
        await openPage();

        change();

        expect(vi.mocked(apiGet).mock.lastCall?.[0]).toContain(parameter);
        expectOnlyHistoryBusy();
        openView("ประวัติการพิจารณา");
        await answers[1](answerOf(["ผลใหม่"]));
        expect(isBusy("ผลใหม่ ใจดี")).toBe(false);
        expect(screen.queryByText("ผลเดิม ใจดี")).not.toBeInTheDocument();
        expect(screen.getAllByRole("combobox")).toHaveLength(3);
    });

    it("keeps the focus in the search by name through the debounce and the load", async () => {
        await openPage();
        const search = getSearch();
        search.focus();

        fireEvent.change(search, { target: { value: "สมชาย" } });
        await waitFor(() => expect(answers).toHaveLength(2));

        expect(isBusy("ผลเดิม ใจดี")).toBe(true);
        expect(search).toHaveFocus();
        await answers[1](answerOf(["ผลใหม่"]));
        expect(screen.getByText("ผลใหม่ ใจดี")).toBeInTheDocument();
        expect(getSearch()).toBe(search);
        expect(search).toHaveFocus();
        expect(search).toHaveValue("สมชาย");
    });

    it("does not claim an empty history while the next result loads", async () => {
        await openPage([]);

        choose("ประเภทการลา", "ลาป่วย");

        expect(screen.getByRole("status", { name: "กำลังโหลดประวัติการพิจารณา" })).toBeInTheDocument();
        expect(screen.queryByText("ไม่พบประวัติการพิจารณาตามตัวกรองที่เลือก")).not.toBeInTheDocument();
        await answers[1](answerOf([]));
        expect(screen.getByText("ไม่พบประวัติการพิจารณาตามตัวกรองที่เลือก")).toBeInTheDocument();
    });

    it("keeps the filters of the history over a look at the waiting requests", async () => {
        await openPage();
        choose("ประเภทการลา", "ลาป่วย");
        await answers[1](answerOf(["ผลใหม่"]));

        openView(/^รอพิจารณา/);
        expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
        openView("ประวัติการพิจารณา");

        expect(screen.getByRole("combobox", { name: "ประเภทการลา" })).toHaveTextContent("ลาป่วย");
        expect(screen.getByText("ผลใหม่ ใจดี")).toBeVisible();
        expect(answers).toHaveLength(2);
    });

    it("changes the page of a waiting group in place and scrolls that group", async () => {
        await openPage();
        openView(/^รอพิจารณา/);
        const anchor = screen.getByRole("heading", { name: /^คำขอลา/ }).closest(".scroll-mt-4");

        fireEvent.click(screen.getByRole("button", { name: "ไปยังหน้าถัดไป" }));

        expect(vi.mocked(apiGet).mock.lastCall?.[0]).toContain("pendingPage=2");
        expectOnlyHistoryBusy();
        expect(anchor).toBeInTheDocument();
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(anchor);
        await answers[1](answerOf(["ผลเดิม"], "คนถัดไป", 2));
        expect(screen.getByText("คนถัดไป ใจดี")).toBeInTheDocument();
        expect(screen.queryByText("รอพิจารณา ใจดี")).not.toBeInTheDocument();
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
    });

    it("keeps the filters but not the previous rows after a failed load", async () => {
        await openPage();

        choose("ประเภทการลา", "ลาป่วย");
        await answers[1]({ success: false, error: "failed" });

        expect(screen.queryByText("ผลเดิม ใจดี")).not.toBeInTheDocument();
        expect(screen.getByRole("combobox", { name: "ประเภทการลา" })).toHaveTextContent("ลาป่วย");
    });

    it("hides everything once the capability to read is lost, also during a load", async () => {
        const { rerender } = await openPage();
        choose("ประเภทการลา", "ลาป่วย");

        rerender({ ...CAPABILITIES, canReadAssignedApprovals: false });

        expect(screen.getByText("บัญชีนี้ยังไม่มีรายการอนุมัติการลาที่พร้อมให้แสดง")).toBeInTheDocument();
        expect(screen.queryByText("ผลเดิม ใจดี")).not.toBeInTheDocument();
        expect(screen.queryByText("รอพิจารณา ใจดี")).not.toBeInTheDocument();
    });
});
