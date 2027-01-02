import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { SWRConfig, type Cache } from "swr";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiGet } from "@/lib/client/api-client";
import { swrConfig } from "@/lib/client/swr";
import type { LeavePresentationCapabilities } from "../application/types";
import { EmployeeLeaveDashboard } from "./dashboard/EmployeeLeaveDashboard";
import { LiffLeaveApp } from "./liff/LiffLeaveApp";

// Only the transport is mocked: real pages, real forms and a real SWR cache.
vi.mock("@/lib/client/api-client", () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const WARNING_TITLE = "ยังยื่นคำขอลาไม่ได้";
const WARNING_TEXT = "คุณยังไม่มีผู้อนุมัติที่ใช้งานได้ในระบบ กรุณาติดต่อผู้ดูแลระบบให้กำหนดผู้อนุมัติก่อน";
const INFO_TITLE = "บัญชีนี้ไม่ได้ตั้งค่าให้ยื่นลา";
const INFO_TEXT = "คุณอนุมัติการลาของพนักงานได้ตามปกติ หากต้องการยื่นลาของตัวเองในระบบ กรุณาติดต่อผู้ดูแลระบบ";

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

const REQUEST = {
    id: "leave-1", employeeId: 1, leaveType: "SICK", startDate: "2027-01-04T00:00:00.000Z",
    endDate: "2027-01-04T00:00:00.000Z", period: "FULL_DAY", durationDays: 1, reason: "ป่วย",
    emergencyReason: null, specialReason: null, overQuotaDays: 0, status: "PENDING", approverId: 2,
    approvedAt: null, rejectReason: null, notTakenReason: null, notTakenRequestedAt: null,
    notTakenConfirmedAt: null, notTakenConfirmedById: null, cancellationReason: null,
    cancellationRequestedAt: null, cancellationConfirmedAt: null, cancellationConfirmedById: null,
    attachments: [], availableActions: [], createdAt: "2027-01-01T00:00:00.000Z", updatedAt: "2027-01-01T00:00:00.000Z",
};

const CHANNELS = [
    { channel: "dashboard", nextPage: "ไปยังหน้าถัดไป" },
    { channel: "liff", nextPage: "หน้าถัดไป" },
] as const;

let submissionState: string | undefined;
let capabilities: LeavePresentationCapabilities;
let failing: boolean;
let cache: Cache;

function answer(url: string): unknown {
    if (url.startsWith("/api/line/home")) {
        return {
            workforce: { userId: 1, employeeId: 1, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: { canApproveLeave: false, leaveCapabilities: capabilities },
        };
    }
    if (url.includes("/holidays")) return { year: 2027, revision: "fixture", events: [] };
    return {
        quotas: ["SICK", "PERSONAL", "VACATION"].map((leaveType) => ({
            id: leaveType, employeeId: 1, year: 2027, leaveType, totalDays: 30, carryBalanceDays: 0,
            carryCreditDays: 0, effectiveTotalDays: 30, usedDays: 0, remainingDays: 30,
        })),
        history: [REQUEST],
        metadata: { currentPage: 1, totalPages: 3, totalItems: 21, itemsPerPage: 10, availableYears: [2027] },
        ...(submissionState === undefined ? {} : { submissionState }),
    };
}

/** Lets the answers arrive and the deduplication interval pass. */
async function settle(): Promise<void> {
    await act(async () => vi.advanceTimersByTimeAsync(2_100));
}

const requestButton = (): HTMLElement | null => screen.queryByRole("button", { name: "ยื่นคำขอลา" });

function expectNoNotice(): void {
    expect(screen.queryByText(WARNING_TITLE)).not.toBeInTheDocument();
    expect(screen.queryByText(INFO_TITLE)).not.toBeInTheDocument();
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-04T05:00:00Z"));
    submissionState = undefined;
    capabilities = CAPABILITIES;
    failing = false;
    cache = new Map();
    vi.mocked(apiGet).mockReset().mockImplementation(async (url) => (
        failing ? { success: false, error: "failed" } : { success: true, data: answer(String(url)) }
    ) as never);
    Object.defineProperty(Element.prototype, "scrollIntoView", { value: vi.fn(), configurable: true });
});

afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

describe.each(CHANNELS)("whether a request can be submitted, on $channel", ({ channel, nextPage }) => {
    const page = (): ReactElement => (
        <SWRConfig value={{ ...swrConfig, provider: () => cache }}>
            {channel === "liff" ? <LiffLeaveApp /> : <EmployeeLeaveDashboard leaveCapabilities={capabilities} />}
        </SWRConfig>
    );
    const show = async (state: string | undefined): Promise<ReturnType<typeof render>> => {
        submissionState = state;
        const view = render(page());
        await settle();
        return view;
    };
    const goToNextPage = async (): Promise<void> => {
        fireEvent.click(screen.getAllByRole("button", { name: nextPage, hidden: true })[0]);
        await settle();
    };

    it("warns about a missing approver between the heading and the quota, and disables the button", async () => {
        await show("NO_APPROVER");

        const notice = screen.getByText(WARNING_TITLE).closest("[role='status']");
        expect(notice).toHaveTextContent(`${WARNING_TITLE}${WARNING_TEXT}`);
        expect(notice?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
        expect(requestButton()).toBeDisabled();
        expect(requestButton()).toHaveAccessibleDescription(`${WARNING_TITLE} ${WARNING_TEXT}`);
        const heading = screen.getByRole("heading", { name: "วันลาคงเหลือ ปี 2570" });
        const quota = screen.getAllByText("ลาป่วย")[0];
        expect(heading.compareDocumentPosition(notice as Element)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect((notice as Element).compareDocumentPosition(quota)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("informs an approver without an approver, without the warning or the button", async () => {
        await show("APPROVER_ONLY");

        expect(screen.getByText(INFO_TITLE).closest("[role='status']")).toHaveTextContent(`${INFO_TITLE}${INFO_TEXT}`);
        expect(screen.queryByText(WARNING_TITLE)).not.toBeInTheDocument();
        expect(requestButton()).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "ไปหน้าอนุมัติการลา" })).not.toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "ประวัติการลา" })).toBeInTheDocument();
    });

    it.each(["READY", undefined, "FUTURE_STATE"])("changes nothing for the value %s", async (state) => {
        await show(state);

        expectNoNotice();
        expect(requestButton()).toBeEnabled();
        expect(requestButton()).not.toHaveAttribute("aria-describedby");
    });

    it.each(["NO_APPROVER", "APPROVER_ONLY"])("says nothing for %s without the capability to create requests", async (state) => {
        capabilities = { ...CAPABILITIES, canCreateOwnRequests: false };
        await show(state);

        expect(screen.getByRole("heading", { name: "วันลาคงเหลือ ปี 2570" })).toBeInTheDocument();
        expectNoNotice();
        expect(requestButton()).not.toBeInTheDocument();
    });

    it("says nothing while loading or after a failed load", async () => {
        submissionState = "NO_APPROVER";
        failing = true;
        render(page());
        expectNoNotice();
        await settle();
        expectNoNotice();
    });

    it("keeps the message on another page, also when that page fails", async () => {
        await show("NO_APPROVER");
        await goToNextPage();
        expect(screen.getByText(WARNING_TITLE)).toBeInTheDocument();

        failing = true;
        await goToNextPage();
        expect(screen.getByText(WARNING_TITLE)).toBeInTheDocument();
        expect(requestButton()).toBeDisabled();
    });

    it("removes the message and enables the button on the next load after an approver is assigned", async () => {
        const first = await show("NO_APPROVER");
        first.unmount();

        await show("READY");
        expectNoNotice();
        expect(requestButton()).toBeEnabled();
    });

    it.each(["NO_APPROVER", "APPROVER_ONLY"])("keeps an open form and its text when the value becomes %s", async (state) => {
        await show("READY");
        fireEvent.click(requestButton() as HTMLElement);
        await settle();
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัวที่บ้าน" } });

        submissionState = state;
        await goToNextPage();

        expect(screen.getByText(state === "NO_APPROVER" ? WARNING_TITLE : INFO_TITLE)).toBeInTheDocument();
        expect(within(screen.getByRole("dialog")).getByLabelText(/^เหตุผลการลา/)).toHaveValue("พักรักษาตัวที่บ้าน");
    });
});

describe("the Dashboard message", () => {
    const show = (onOpenApprovals?: () => void): void => {
        render(
            <SWRConfig value={{ ...swrConfig, provider: () => cache }}>
                <EmployeeLeaveDashboard leaveCapabilities={CAPABILITIES} onOpenApprovals={onOpenApprovals} />
            </SWRConfig>,
        );
    };

    it.each([false, true])("stays after the filter changes (the filter fails: %s)", async (filterFails) => {
        submissionState = "NO_APPROVER";
        show();
        await settle();
        failing = filterFails;
        const statuses = within(screen.getByRole("group", { name: "กรองตามสถานะ", hidden: true }));
        fireEvent.click(statuses.getByRole("button", { name: "ไม่อนุมัติ", hidden: true }));
        expect(screen.getByText(WARNING_TITLE)).toBeInTheDocument();
        await settle();

        expect(screen.queryAllByText("โหลดประวัติการลาไม่สำเร็จ")).toHaveLength(filterFails ? 1 : 0);
        expect(screen.getByText(WARNING_TITLE)).toBeInTheDocument();
        expect(requestButton()).toBeDisabled();
    });

    it("opens the approvals tab for an approver, and offers that only there", async () => {
        const onOpenApprovals = vi.fn();
        submissionState = "APPROVER_ONLY";
        show(onOpenApprovals);
        await settle();

        fireEvent.click(screen.getByRole("button", { name: "ไปหน้าอนุมัติการลา" }));
        expect(onOpenApprovals).toHaveBeenCalledOnce();
    });

    it("has no approvals button in the warning", async () => {
        submissionState = "NO_APPROVER";
        show(vi.fn());
        await settle();

        expect(screen.getByText(WARNING_TITLE)).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "ไปหน้าอนุมัติการลา" })).not.toBeInTheDocument();
    });
});
