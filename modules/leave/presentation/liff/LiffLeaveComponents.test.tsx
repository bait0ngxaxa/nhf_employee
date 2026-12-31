import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

import { LiffLeaveApprovals } from "./LiffLeaveApprovals";
import { LiffLeaveDecisionSheet, type LiffLeaveMutationIntent } from "./LiffLeaveDecisionSheet";
import { LiffLeaveHistory } from "./LiffLeaveHistory";
import { LiffLeaveOverview } from "./LiffLeaveOverview";
import { LiffLeaveQuotaCards } from "./LiffLeaveQuotaCards";
import { LiffLeaveRequestDetail } from "./LiffLeaveRequestDetail";
import { canUseLiffLeaveAction } from "./LiffLeaveApp";
import type { ComponentProps, ReactElement } from "react";

import { LIFF_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { VACATION_APPROVAL_NOTICE } from "../../domain/vacation-approval-notice";
import { ALL_LEAVE_STATUSES } from "../../domain/constants";
import type { LeavePresentationCapabilities } from "../../application/types";
import { getLeaveRequestStatusMeta } from "../status-meta";
import type { LiffEmployeeLeaveRequest, LiffLeaveApprovalsResponse, LiffLeaveProfileResponse, LiffLeaveQuotaSummary, LiffLeaveRequestDetail as LiffLeaveRequestDetailData } from "../types";

const QUOTAS: LiffLeaveQuotaSummary[] = [
    {
        year: 2026,
        leaveType: "SICK",
        totalDays: 30,
        carryBalanceDays: 0,
        carryCreditDays: 0,
        effectiveTotalDays: 30,
        usedDays: 2,
        remainingDays: 28,
    },
    {
        year: 2026,
        leaveType: "PERSONAL",
        totalDays: 6,
        carryBalanceDays: 0,
        carryCreditDays: 0,
        effectiveTotalDays: 6,
        usedDays: 1,
        remainingDays: 5,
    },
    {
        year: 2026,
        leaveType: "VACATION",
        totalDays: 8,
        carryBalanceDays: 2,
        carryCreditDays: 0,
        effectiveTotalDays: 10,
        usedDays: 3,
        remainingDays: 7,
    },
];

const HISTORY_ITEM: LiffEmployeeLeaveRequest = {
    id: "leave_1",
    leaveType: "SICK",
    startDate: "2026-09-01T00:00:00.000Z",
    endDate: "2026-09-01T00:00:00.000Z",
    period: "FULL_DAY",
    durationDays: 1,
    reason: "พักรักษาตัวตามคำแนะนำแพทย์",
    emergencyReason: null,
    specialReason: null,
    overQuotaDays: 0,
    status: "PENDING",
    approvedAt: null,
    rejectReason: null,
    notTakenReason: null,
    notTakenRequestedAt: null,
    notTakenConfirmedAt: null,
    cancellationReason: null,
    cancellationRequestedAt: null,
    cancellationConfirmedAt: null,
    attachments: [],
    createdAt: "2026-08-30T10:00:00.000Z",
    updatedAt: "2026-08-30T10:00:00.000Z",
    approver: { firstName: "หัวหน้า", lastName: "ทดสอบ", nickname: null },
    availableActions: ["CANCEL"],
};

const PROFILE: LiffLeaveProfileResponse = {
    quotas: QUOTAS,
    history: [HISTORY_ITEM],
    metadata: {
        currentPage: 1,
        totalPages: 2,
        totalItems: 11,
        itemsPerPage: 10,
        availableYears: [2026, 2025],
    },
};

const EMPTY_APPROVALS: LiffLeaveApprovalsResponse = {
    pending: [],
    notTakenPending: [],
    cancellationPending: [],
    metadata: {
        pending: { currentPage: 1, totalPages: 0, totalItems: 0, itemsPerPage: 10 },
        notTakenPending: { currentPage: 1, totalPages: 0, totalItems: 0, itemsPerPage: 10 },
        cancellationPending: { currentPage: 1, totalPages: 0, totalItems: 0, itemsPerPage: 10 },
    },
    hasActionableWork: false,
};

// jsdom has neither scrollIntoView nor matchMedia; LIFF pagination scrolls its section.
let scrollIntoView: Mock<(arg?: boolean | ScrollIntoViewOptions) => void>;

beforeEach(() => {
    scrollIntoView = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
        value: scrollIntoView,
        configurable: true,
    });
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
});

afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    vi.unstubAllGlobals();
});

const LIFF_CAPABILITIES: LeavePresentationCapabilities = {
    canReadOwnRequests: true,
    canReadAssignedApprovals: true,
    canCreateOwnRequests: true,
    canCancelOwnRequests: true,
    canApproveAssignedRequests: true,
    canDecideAssignedCancellations: false,
    canRequestOwnNotTaken: true,
    canConfirmAssignedNotTaken: true,
    canManageApprovers: false,
    canManageCarryCredits: false,
    canReadLeaveReports: { assigned: false, organization: false },
    canExportLeaveReports: { assigned: false, organization: false },
    canManageRecovery: false,
};

describe("LIFF Leave mobile components", () => {
    it("introduces the page with the remaining days of the quota year and one full-width request button", () => {
        const onCreateRequest = vi.fn();
        const view = render(<LiffLeaveOverview quotas={QUOTAS} onCreateRequest={onCreateRequest} />);

        expect(screen.getByRole("heading", { level: 1, name: "วันลาคงเหลือ ปี 2569" })).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "ยื่นคำขอลา" }));
        expect(onCreateRequest).toHaveBeenCalledTimes(1);

        view.rerender(<LiffLeaveOverview quotas={QUOTAS} onCreateRequest={onCreateRequest} canCreateRequests={false} />);
        expect(screen.queryByRole("button", { name: "ยื่นคำขอลา" })).not.toBeInTheDocument();
    });

    it("shows what is left of each type in the number and in the bar", () => {
        const { container } = render(<LiffLeaveQuotaCards quotas={QUOTAS} />);

        const [columns] = screen.getAllByRole("list");
        expect(within(columns).getAllByRole("listitem").map((column) => column.textContent)).toEqual([
            "ลาป่วย28 วัน จาก 30 วัน", "ลากิจ5 วัน จาก 6 วัน", "ลาพักร้อน7 วัน จาก 10 วัน",
        ]);
        const bars = container.querySelectorAll("[data-slot='leave-quota-bar']");
        expect(bars).toHaveLength(3);
        expect(bars[2]).toHaveAttribute("aria-hidden", "true");
        expect(bars[2]?.firstElementChild).toHaveStyle({ width: "70%" });
    });

    it.each([
        ["SICK", { carryBalanceDays: -5 }, "ลาป่วยหักวันที่ใช้เกินจากปีก่อน 5 วัน", true],
        ["VACATION", {}, "ลาพักร้อนรวมยกมาจากปีก่อน 2 วัน", false],
        ["VACATION", { carryBalanceDays: 4, carryCreditDays: 4 }, "ลาพักร้อนรวมยอดสะสมเดิม 4 วัน", false],
        ["VACATION", { carryBalanceDays: 5, carryCreditDays: 3 }, "ลาพักร้อนรวมยอดลาสะสมเดิม +3 วัน", false],
        ["VACATION", { effectiveTotalDays: 20 }, "ลาพักร้อนครบเพดาน 20 วันต่อปี", false],
    ] as const)("names the type in the line below the columns: %s %o", (leaveType, overrides, text, isDanger) => {
        render(<LiffLeaveQuotaCards quotas={QUOTAS.map((quota) => quota.leaveType === leaveType
            ? { ...quota, ...overrides }
            : quota)}
        />);

        const line = screen.getByText(text);
        expect(line.classList.contains("text-status-danger-strong")).toBe(isDanger);
    });

    it.each([
        [10, "ลากิจเกินสิทธิ์ 2 วัน จาก 10 วัน"],
        [0, "ลากิจเกินสิทธิ์ 2 วัน "],
        [-2, "ลากิจเกินสิทธิ์ 2 วัน "],
    ])("replaces the number and empties the bar when over an entitlement of %s days", (effectiveTotalDays, text) => {
        const { container } = render(<LiffLeaveQuotaCards quotas={QUOTAS.map((quota) => quota.leaveType === "PERSONAL"
            ? { ...quota, effectiveTotalDays, remainingDays: -2 }
            : quota)}
        />);

        expect(screen.getAllByRole("listitem")[1]?.textContent).toBe(text);
        expect(container.querySelectorAll("[data-slot='leave-quota-bar']")[1]?.firstElementChild).toHaveStyle({ width: "0%" });
    });

    function renderHistory(
        request: Partial<LiffEmployeeLeaveRequest>,
        props: Partial<ComponentProps<typeof LiffLeaveHistory>> = {},
    ): HTMLElement {
        render(
            <LiffLeaveHistory
                profile={{ ...PROFILE, history: [{ ...HISTORY_ITEM, ...request }] }}
                filters={{}}
                isLoading={false}
                onApplyFilters={vi.fn()}
                onPageChange={vi.fn()}
                onOpenDetail={vi.fn()}
                {...props}
            />,
        );
        return within(screen.getByRole("list")).getByRole("button");
    }

    it("shows one request as one row that opens the detail and holds no other button", () => {
        const onOpenDetail = vi.fn();
        const row = renderHistory({}, { onOpenDetail });

        expect(row).toHaveTextContent("ลาป่วย 1 วัน 1 ก.ย. 2569 รออนุมัติ");
        fireEvent.click(row);
        expect(onOpenDetail).toHaveBeenCalledTimes(1);
        expect(onOpenDetail).toHaveBeenCalledWith("leave_1");
    });

    it.each([
        [{ status: "REJECTED", rejectReason: "วันนั้นมีประชุมใหญ่" }, "วันนั้นมีประชุมใหญ่"],
        [{ status: "APPROVED", notTakenRequestedAt: "2026-09-02T00:00:00.000Z" }, "รอผู้อนุมัติยืนยันว่าไม่ได้ใช้วันลา"],
        [{ status: "APPROVED", cancellationRequestedAt: "2026-08-31T00:00:00.000Z" }, "คำขอยกเลิกไม่ได้รับอนุมัติ"],
    ] as const)("shows what the employee must know on the row: %o", (request, note) => {
        expect(within(renderHistory(request)).getByText(note)).toHaveClass("truncate");
    });

    it("marks the tapped row as busy and ignores a second tap", () => {
        const onOpenDetail = vi.fn();
        const row = renderHistory({}, { onOpenDetail, openingRequestId: "leave_1" });

        expect(row).toHaveAttribute("aria-busy", "true");
        expect(screen.getByRole("status")).toHaveTextContent("กำลังเปิดรายละเอียดคำขอลา");
        fireEvent.click(row);
        expect(onOpenDetail).not.toHaveBeenCalled();
    });

    it("keeps the Leave filter draft independent from refreshed committed filters", () => {
        const onApplyFilters = vi.fn();
        const view = render(
            <LiffLeaveHistory
                profile={PROFILE}
                filters={{ query: "เดิม", leaveType: "SICK", status: "PENDING", year: 2026 }}
                isLoading={false}
                onApplyFilters={onApplyFilters}
                onPageChange={vi.fn()}
                onOpenDetail={vi.fn()}
            />,
        );

        fireEvent.click(screen.getByRole("button", { name: "กรอง · ใช้งาน" }));
        fireEvent.change(screen.getByLabelText("ค้นหาเหตุผล"), { target: { value: "ร่างที่ผู้ใช้แก้" } });
        view.rerender(
            <LiffLeaveHistory
                profile={PROFILE}
                filters={{ query: "ล่าสุด", leaveType: "VACATION", status: "APPROVED", year: 2025 }}
                isLoading
                onApplyFilters={onApplyFilters}
                onPageChange={vi.fn()}
                onOpenDetail={vi.fn()}
            />,
        );
        expect(screen.getByLabelText("ค้นหาเหตุผล")).toHaveValue("ร่างที่ผู้ใช้แก้");
        expect(screen.getByLabelText("ประเภทการลา")).toHaveValue("SICK");

        fireEvent.click(screen.getByRole("button", { name: "ปิดตัวกรองประวัติการลา" }));
        expect(onApplyFilters).not.toHaveBeenCalled();
        view.rerender(
            <LiffLeaveHistory
                profile={PROFILE}
                filters={{ query: "หลังปิด", leaveType: "PERSONAL", status: "REJECTED", year: 2024 }}
                isLoading={false}
                onApplyFilters={onApplyFilters}
                onPageChange={vi.fn()}
                onOpenDetail={vi.fn()}
            />,
        );

        fireEvent.click(screen.getByRole("button", { name: "กรอง · ใช้งาน" }));
        expect(screen.getByLabelText("ค้นหาเหตุผล")).toHaveValue("หลังปิด");
        expect(screen.getByLabelText("ประเภทการลา")).toHaveValue("PERSONAL");
        fireEvent.click(screen.getByRole("button", { name: "ล้างตัวกรอง" }));
        expect(screen.getByLabelText("ค้นหาเหตุผล")).toHaveValue("");
        expect(onApplyFilters).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "แสดงผล" }));
        expect(onApplyFilters).toHaveBeenCalledWith({});
    });

    it("names the statuses like the badge and shows Buddhist-era years but sends the Gregorian one", () => {
        const onApplyFilters = vi.fn();
        render(
            <LiffLeaveHistory
                profile={{ ...PROFILE, metadata: { ...PROFILE.metadata, availableYears: [2027] } }}
                filters={{}}
                isLoading={false}
                onApplyFilters={onApplyFilters}
                onPageChange={vi.fn()}
                onOpenDetail={vi.fn()}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "กรอง" }));

        const statusOptions = within(screen.getByLabelText("สถานะ")).getAllByRole("option");
        expect(statusOptions.map((option) => option.textContent)).toEqual([
            "ทุกสถานะ",
            ...ALL_LEAVE_STATUSES.map((status) => getLeaveRequestStatusMeta(status).label),
        ]);

        const year = screen.getByLabelText("ปี");
        expect(within(year).queryByRole("option", { name: "2027" })).not.toBeInTheDocument();
        fireEvent.change(year, { target: { value: "2027" } });
        expect(within(year).getByRole("option", { name: "2570", selected: true })).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "แสดงผล" }));
        expect(onApplyFilters).toHaveBeenCalledWith({ year: 2027 });
    });

    it("treats an empty approver queue as a healthy completed state", () => {
        render(
            <LiffLeaveApprovals
                approvals={EMPTY_APPROVALS}
                isLoading={false}
                onOpenDetail={vi.fn()}
                onAction={vi.fn()}
                onPageChange={vi.fn()}
            />,
        );

        expect(screen.getByRole("heading", { name: "พิจารณาครบแล้ว" }))
            .toBeInTheDocument();
    });

    it("requires a rejection reason and exposes a clear mutation busy state", () => {
        const onConfirm = vi.fn();
        const { rerender } = render(
            <LiffLeaveDecisionSheet
                intent={{
                    requestId: "leave_1",
                    action: "REJECT",
                    title: "ลาป่วย",
                    summary: "1 ก.ย. 2569",
                }}
                busy={false}
                error={null}
                onOpenChange={vi.fn()}
                onConfirm={onConfirm}
            />,
        );

        const confirm = screen.getByRole("button", { name: "ไม่อนุมัติ" });
        expect(confirm).toBeDisabled();
        fireEvent.change(screen.getByPlaceholderText("พนักงานจะเห็นข้อความนี้"), {
            target: { value: "ไม่" },
        });
        fireEvent.click(confirm);
        expect(onConfirm).toHaveBeenCalledWith("ไม่");

        rerender(
            <LiffLeaveDecisionSheet
                intent={{
                    requestId: "leave_1",
                    action: "REJECT",
                    title: "ลาป่วย",
                    summary: "1 ก.ย. 2569",
                }}
                busy
                error={null}
                onOpenChange={vi.fn()}
                onConfirm={onConfirm}
            />,
        );
        expect(screen.getByPlaceholderText("พนักงานจะเห็นข้อความนี้"))
            .toHaveValue("ไม่");
        expect(screen.getByRole("button", { name: "กำลังดำเนินการ…" })).toBeDisabled();
    });

    it("resets the reason when the leave decision session changes or closes", () => {
        const onOpenChange = vi.fn();
        const { rerender } = render(
            <LiffLeaveDecisionSheet
                intent={{
                    requestId: "leave_1",
                    action: "REJECT",
                    title: "ลาป่วย",
                    summary: "1 ก.ย. 2569",
                }}
                busy={false}
                error={null}
                onOpenChange={onOpenChange}
                onConfirm={vi.fn()}
            />,
        );

        fireEvent.change(screen.getByPlaceholderText("พนักงานจะเห็นข้อความนี้"), {
            target: { value: "เหตุผลเดิม" },
        });

        rerender(
            <LiffLeaveDecisionSheet
                intent={{
                    requestId: "leave_1",
                    action: "REQUEST_CANCELLATION",
                    title: "ลาป่วย",
                    summary: "1 ก.ย. 2569",
                }}
                busy={false}
                error={null}
                onOpenChange={onOpenChange}
                onConfirm={vi.fn()}
            />,
        );
        expect(screen.getByPlaceholderText("ระบุเหตุผลที่ต้องการยกเลิก"))
            .toHaveValue("");

        fireEvent.change(screen.getByPlaceholderText("ระบุเหตุผลที่ต้องการยกเลิก"), {
            target: { value: "เหตุผลคำขอใหม่" },
        });
        rerender(
            <LiffLeaveDecisionSheet
                intent={{
                    requestId: "leave_2",
                    action: "REQUEST_CANCELLATION",
                    title: "ลากิจ",
                    summary: "2 ก.ย. 2569",
                }}
                busy={false}
                error={null}
                onOpenChange={onOpenChange}
                onConfirm={vi.fn()}
            />,
        );
        expect(screen.getByPlaceholderText("ระบุเหตุผลที่ต้องการยกเลิก"))
            .toHaveValue("");

        fireEvent.click(screen.getByRole("button", { name: "กลับ" }));
        expect(onOpenChange).toHaveBeenCalledWith(false);
        rerender(
            <LiffLeaveDecisionSheet
                intent={null}
                busy={false}
                error={null}
                onOpenChange={onOpenChange}
                onConfirm={vi.fn()}
            />,
        );
        rerender(
            <LiffLeaveDecisionSheet
                intent={{
                    requestId: "leave_2",
                    action: "REQUEST_CANCELLATION",
                    title: "ลากิจ",
                    summary: "2 ก.ย. 2569",
                }}
                busy={false}
                error={null}
                onOpenChange={onOpenChange}
                onConfirm={vi.fn()}
            />,
        );
        expect(screen.getByPlaceholderText("ระบุเหตุผลที่ต้องการยกเลิก"))
            .toHaveValue("");
    });

    it("validates an optional cancellation request reason only when provided", () => {
        const onConfirm = vi.fn();
        render(
            <LiffLeaveDecisionSheet
                intent={{
                    requestId: "leave_1",
                    action: "REQUEST_CANCELLATION",
                    title: "ลาป่วย",
                    summary: "1 ก.ย. 2569",
                }}
                busy={false}
                error={null}
                onOpenChange={vi.fn()}
                onConfirm={onConfirm}
            />,
        );

        const confirm = screen.getByRole("button", { name: "ส่งคำขอยกเลิก" });
        const reason = screen.getByPlaceholderText("ระบุเหตุผลที่ต้องการยกเลิก");
        expect(confirm).toBeEnabled();

        fireEvent.change(reason, { target: { value: "abc" } });
        expect(confirm).toBeDisabled();
        expect(screen.getByText("หากระบุเหตุผล กรุณาระบุอย่างน้อย 5 ตัวอักษร"))
            .toBeInTheDocument();

        fireEvent.change(reason, { target: { value: "abcde" } });
        expect(confirm).toBeEnabled();
        fireEvent.click(confirm);
        expect(onConfirm).toHaveBeenCalledWith("abcde");
    });

    it("keeps the not-taken request reason minimum at five characters", () => {
        render(
            <LiffLeaveDecisionSheet
                intent={{
                    requestId: "leave_1",
                    action: "REQUEST_NOT_TAKEN",
                    title: "ลาป่วย",
                    summary: "1 ก.ย. 2569",
                }}
                busy={false}
                error={null}
                onOpenChange={vi.fn()}
                onConfirm={vi.fn()}
            />,
        );

        const confirm = screen.getByRole("button", { name: "ส่งคำขอ" });
        const reason = screen.getByPlaceholderText("ระบุว่าเหตุใดจึงไม่ได้ใช้วันลา");
        fireEvent.change(reason, { target: { value: "abcd" } });
        expect(confirm).toBeDisabled();
        fireEvent.change(reason, { target: { value: "abcde" } });
        expect(confirm).toBeEnabled();
    });

    it("shows authorized approval actions for an approver deep link", () => {
        const onAction = vi.fn();
        const detail: LiffLeaveRequestDetailData = {
            ...HISTORY_ITEM,
            viewerRole: "APPROVER",
            employee: {
                firstName: "พนักงาน",
                lastName: "ทดสอบ",
                nickname: null,
                position: "หัวหน้างาน",
            },
            availableActions: ["APPROVE", "REJECT"],
        };

        render(
            <LiffLeaveRequestDetail
                detail={detail}
                actionIntent="approve"
                onOpenChange={vi.fn()}
                onAction={onAction}
            />,
        );

        expect(screen.getByText(
            "เปิดจากลิงก์เพื่อพิจารณา กรุณาตรวจรายละเอียดและกดยืนยันด้วยตนเอง",
        )).toBeInTheDocument();
        const detailDialog = screen.getByRole("dialog");
        const detailScrollArea = detailDialog.querySelector('[data-slot="sheet-scroll-area"]');
        const approveButton = screen.getByRole("button", { name: "อนุมัติ" });
        const rejectButton = screen.getByRole("button", { name: "ไม่อนุมัติ" });
        expect(detailDialog.querySelectorAll('[data-slot="sheet-scroll-area"]')).toHaveLength(1);
        expect(detailScrollArea).not.toContainElement(approveButton);
        expect(detailScrollArea).not.toContainElement(rejectButton);

        fireEvent.click(approveButton);
        expect(onAction).toHaveBeenCalledWith("APPROVE", detail);
    });

    it("does not turn approve deep-link intent into requester approval UI", () => {
        render(
            <LiffLeaveRequestDetail
                detail={{
                    ...HISTORY_ITEM,
                    viewerRole: "REQUESTER",
                    availableActions: ["CANCEL"],
                }}
                actionIntent="approve"
                onOpenChange={vi.fn()}
                onAction={vi.fn()}
            />,
        );

        expect(screen.getByRole("button", { name: "ยกเลิกคำขอลา" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "อนุมัติ" })).not.toBeInTheDocument();
        expect(screen.queryByText(/เปิดจากลิงก์เพื่อพิจารณา/)).not.toBeInTheDocument();
    });

    it("keeps LIFF cancellation decisions available through the server action exception", () => {
        const detail: LiffLeaveRequestDetailData = {
            ...HISTORY_ITEM,
            status: "CANCELLATION_REQUESTED",
            viewerRole: "APPROVER",
            availableActions: ["CONFIRM_CANCELLATION", "REJECT_CANCELLATION"],
        };

        render(
            <LiffLeaveRequestDetail
                detail={detail}
                onOpenChange={vi.fn()}
                onAction={vi.fn()}
                canUseAction={(action) => canUseLiffLeaveAction(action, LIFF_CAPABILITIES)}
            />,
        );

        expect(screen.getByRole("button", { name: "ยืนยันยกเลิก" }))
            .toBeInTheDocument();
        expect(screen.getByRole("button", { name: "คงวันลาเดิม" }))
            .toBeInTheDocument();
        expect(LIFF_CAPABILITIES.canDecideAssignedCancellations).toBe(false);
    });

    it("maps each LIFF mutation action to its own capability", () => {
        expect(canUseLiffLeaveAction("APPROVE", {
            ...LIFF_CAPABILITIES,
            canApproveAssignedRequests: false,
        })).toBe(false);
        expect(canUseLiffLeaveAction("CONFIRM_NOT_TAKEN", {
            ...LIFF_CAPABILITIES,
            canConfirmAssignedNotTaken: false,
        })).toBe(false);
        expect(canUseLiffLeaveAction("REQUEST_NOT_TAKEN", {
            ...LIFF_CAPABILITIES,
            canRequestOwnNotTaken: false,
        })).toBe(false);
        expect(canUseLiffLeaveAction("CANCEL", {
            ...LIFF_CAPABILITIES,
            canCancelOwnRequests: false,
        })).toBe(false);
        expect(canUseLiffLeaveAction("CONFIRM_CANCELLATION", LIFF_CAPABILITIES)).toBe(true);
        expect(canUseLiffLeaveAction("REJECT_CANCELLATION", LIFF_CAPABILITIES)).toBe(true);
    });
});


it("explains the stored duration in the detail, not on the card", () => {
    const item = {
        ...HISTORY_ITEM,
        startDate: "2030-05-09T00:00:00.000Z",
        endDate: "2030-05-13T00:00:00.000Z",
        durationDays: 3,
        employee: { firstName: "พนักงาน", lastName: "ทดสอบ", nickname: null, position: "เจ้าหน้าที่", departmentId: 1, dept: null },
        availableActions: ["APPROVE", "REJECT"] as ("APPROVE" | "REJECT")[],
    };
    const onAction = vi.fn();
    const approvals: LiffLeaveApprovalsResponse = {
        ...EMPTY_APPROVALS,
        pending: [item],
        metadata: { ...EMPTY_APPROVALS.metadata, pending: { currentPage: 1, totalPages: 1, totalItems: 1, itemsPerPage: 10 } },
        hasActionableWork: true,
    };
    const view = render(<LiffLeaveApprovals approvals={approvals} isLoading={false} onOpenDetail={vi.fn()} onAction={onAction} onPageChange={vi.fn()} />);
    expect(screen.queryByText(/จำนวนวันลาสุทธิตามปฏิทิน/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "อนุมัติ" }));
    expect(onAction).toHaveBeenCalledWith("APPROVE", item);
    view.unmount();
    const detail: LiffLeaveRequestDetailData = { ...item, viewerRole: "APPROVER" };
    const detailView = render(<LiffLeaveRequestDetail detail={detail} actionIntent="approve" onOpenChange={vi.fn()} onAction={onAction} />);
    expect(screen.getByText(/จำนวนวันลาสุทธิตามปฏิทิน/)).toBeInTheDocument();
    detailView.rerender(<LiffLeaveRequestDetail detail={{ ...detail, durationDays: 4 }} actionIntent="approve" onOpenChange={vi.fn()} onAction={onAction} />);
    expect(screen.queryByText(/จำนวนวันตามปฏิทิน/)).not.toBeInTheDocument();
    expect(screen.getByText(/4 วัน/)).toBeInTheDocument();
});

describe("vacation approval notice", () => {
    const OVER_WARNING = "เกินสิทธิ์ 2 วัน เหตุผลพิเศษ: ดูแลแม่";
    const VACATION_ITEM: LiffLeaveApprovalsResponse["pending"][number] = {
        ...HISTORY_ITEM,
        leaveType: "VACATION",
        employee: { firstName: "พนักงาน", lastName: "ทดสอบ", nickname: null, position: "เจ้าหน้าที่", dept: null },
        availableActions: ["APPROVE", "REJECT"],
    };
    const ONE_ITEM_PAGE = { currentPage: 1, totalPages: 1, totalItems: 1, itemsPerPage: 10 };

    const renderCard = (
        category: "pending" | "notTakenPending" | "cancellationPending",
        item: LiffLeaveApprovalsResponse["pending"][number],
    ) => render(
        <LiffLeaveApprovals
            approvals={{
                ...EMPTY_APPROVALS,
                [category]: [item],
                metadata: { ...EMPTY_APPROVALS.metadata, [category]: ONE_ITEM_PAGE },
                hasActionableWork: true,
            }}
            isLoading={false}
            onOpenDetail={vi.fn()}
            onAction={vi.fn()}
            onPageChange={vi.fn()}
        />,
    );
    const renderDetail = (overrides: Partial<LiffLeaveRequestDetailData>) => render(
        <LiffLeaveRequestDetail
            detail={{ ...HISTORY_ITEM, ...VACATION_ITEM, viewerRole: "APPROVER", ...overrides }}
            onOpenChange={vi.fn()}
            onAction={vi.fn()}
        />,
    );
    const renderDecision = (
        intent: Pick<LiffLeaveMutationIntent, "action" | "warnings">,
    ) => render(
        <LiffLeaveDecisionSheet
            intent={{ requestId: "leave_1", title: "คำขอลา", summary: "1 ก.ย. 2569", ...intent }}
            busy={false}
            error={null}
            onOpenChange={vi.fn()}
            onConfirm={vi.fn()}
        />,
    );

    it("shows on a pending vacation card, with the over-quota warning when both apply", () => {
        const plain = renderCard("pending", VACATION_ITEM);
        expect(screen.getByText(VACATION_APPROVAL_NOTICE)).toBeInTheDocument();
        expect(screen.queryByText(/เกินสิทธิ์/)).not.toBeInTheDocument();
        plain.unmount();

        renderCard("pending", { ...VACATION_ITEM, overQuotaDays: 2 });
        expect(screen.getByText(VACATION_APPROVAL_NOTICE)).toBeInTheDocument();
        expect(screen.getByText("เกินสิทธิ์ 2 วัน")).toBeInTheDocument();
    });

    it.each([
        ["notTakenPending", "APPROVED"],
        ["cancellationPending", "CANCELLATION_REQUESTED"],
    ] as const)("stays hidden on a vacation card in %s", (category, status) => {
        renderCard(category, { ...VACATION_ITEM, status });
        expect(screen.getByRole("heading", { name: "พนักงาน ทดสอบ ดูรายละเอียด" })).toBeInTheDocument();
        expect(screen.queryByText(VACATION_APPROVAL_NOTICE)).not.toBeInTheDocument();
    });

    it("shows on the approver's pending detail, with the over-quota row when both apply", () => {
        renderDetail({ overQuotaDays: 2 });
        expect(screen.getByText(VACATION_APPROVAL_NOTICE)).toBeInTheDocument();
        expect(screen.getByText("เกินสิทธิ์")).toBeInTheDocument();
    });

    it.each([
        ["the requester's own pending request", { viewerRole: "REQUESTER", availableActions: ["CANCEL"] }],
        ["an already approved request", { status: "APPROVED", availableActions: [] }],
    ] satisfies [string, Partial<LiffLeaveRequestDetailData>][])("stays hidden on %s", (_label, overrides) => {
        renderDetail(overrides);
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(screen.queryByText(VACATION_APPROVAL_NOTICE)).not.toBeInTheDocument();
    });

    it("shows alone when approving plain vacation leave", () => {
        renderDecision({ action: "APPROVE", warnings: [VACATION_APPROVAL_NOTICE] });
        expect(screen.getByText(VACATION_APPROVAL_NOTICE)).toBeInTheDocument();
        expect(screen.queryByText(OVER_WARNING)).not.toBeInTheDocument();
    });

    it("shows with the special-condition warning when approving over-quota vacation leave", () => {
        renderDecision({ action: "APPROVE", warnings: [OVER_WARNING, VACATION_APPROVAL_NOTICE] });
        expect(screen.getByText(VACATION_APPROVAL_NOTICE)).toBeInTheDocument();
        expect(screen.getByText(OVER_WARNING)).toBeInTheDocument();
    });

    it.each(["REJECT", "CONFIRM_NOT_TAKEN", "CONFIRM_CANCELLATION", "CANCEL"] as const)("stays hidden for the %s decision", (action) => {
        renderDecision({ action, warnings: [VACATION_APPROVAL_NOTICE] });
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(screen.queryByText(VACATION_APPROVAL_NOTICE)).not.toBeInTheDocument();
    });

    it.each(["SICK", "PERSONAL"] as const)("stays hidden on every surface for %s", (leaveType) => {
        const card = renderCard("pending", { ...VACATION_ITEM, leaveType });
        expect(screen.queryByText(VACATION_APPROVAL_NOTICE)).not.toBeInTheDocument();
        card.unmount();

        const detail = renderDetail({ leaveType });
        expect(screen.queryByText(VACATION_APPROVAL_NOTICE)).not.toBeInTheDocument();
        detail.unmount();
    });
});

it.each([
    ["pending", {}, "พักรักษาตัวตามคำแนะนำแพทย์"],
    ["cancellationPending", { cancellationReason: "เลื่อนการเดินทาง" }, "เหตุผลที่ขอยกเลิก: เลื่อนการเดินทาง"],
    ["cancellationPending", { cancellationReason: null }, "ไม่ได้ระบุเหตุผลที่ขอยกเลิก"],
    ["notTakenPending", { notTakenReason: "มาทำงานตามปกติ" }, "มาทำงานตามปกติ"],
] as const)("shows the approver the reason of the request that waits in %s: %o", (category, request, expected) => {
    const item = {
        ...HISTORY_ITEM,
        ...request,
        employee: { firstName: "พนักงาน", lastName: "ทดสอบ", nickname: null, position: "เจ้าหน้าที่", dept: null },
        availableActions: [],
    };
    render(
        <LiffLeaveApprovals
            approvals={{
                ...EMPTY_APPROVALS,
                [category]: [item],
                metadata: {
                    ...EMPTY_APPROVALS.metadata,
                    [category]: { currentPage: 1, totalPages: 1, totalItems: 1, itemsPerPage: 10 },
                },
                hasActionableWork: true,
            }}
            isLoading={false}
            onOpenDetail={vi.fn()}
            onAction={vi.fn()}
            onPageChange={vi.fn()}
        />,
    );

    expect(screen.getByText(expected)).toBeInTheDocument();
    if (category !== "pending") expect(screen.queryByText(HISTORY_ITEM.reason)).not.toBeInTheDocument();
});

describe("LIFF approval card", () => {
    const ITEM: LiffLeaveApprovalsResponse["pending"][number] = {
        ...HISTORY_ITEM,
        employee: { firstName: "มาลี", lastName: "ศรีสุข", nickname: "ลี", position: "เจ้าหน้าที่", dept: { name: "การเงิน" } },
        availableActions: ["APPROVE", "REJECT"],
    };
    const renderCards = (
        items: Partial<Pick<LiffLeaveApprovalsResponse, "pending" | "cancellationPending" | "notTakenPending">>,
        props: Partial<ComponentProps<typeof LiffLeaveApprovals>> = {},
    ) => render(
        <LiffLeaveApprovals
            approvals={{
                ...EMPTY_APPROVALS,
                ...items,
                metadata: {
                    ...EMPTY_APPROVALS.metadata,
                    ...Object.fromEntries(Object.entries(items).map(([group, list]) => [
                        group, { currentPage: 1, totalPages: 1, totalItems: list.length, itemsPerPage: 10 },
                    ])),
                },
            }}
            isLoading={false}
            onOpenDetail={vi.fn()}
            onAction={vi.fn()}
            onPageChange={vi.fn()}
            {...props}
        />,
    );

    it("opens the detail from one named button and never from a decision", () => {
        const onOpenDetail = vi.fn();
        const onAction = vi.fn();
        renderCards({ pending: [{ ...ITEM, attachments: [{
            id: "a", contentType: "image/webp", sizeBytes: 1, width: 1, height: 1, viewUrl: "/a",
        }] }] }, { onOpenDetail, onAction });

        expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
            "มาลี ศรีสุข (ลี) ดูรายละเอียด", "ไม่อนุมัติ", "อนุมัติ",
        ]);
        expect(screen.getByText("ลาป่วย 1 วัน")).toBeInTheDocument();
        expect(screen.getByText("อ. 1 ก.ย. 2569")).toBeInTheDocument();
        expect(screen.getByText("แนบ 1 ไฟล์ แตะเพื่อเปิดดู")).toBeInTheDocument();
        expect(screen.queryByText(/เจ้าหน้าที่/)).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "ไม่อนุมัติ" }));
        fireEvent.click(screen.getByRole("button", { name: "อนุมัติ" }));
        expect(onAction.mock.calls.map(([action]) => action)).toEqual(["REJECT", "APPROVE"]);
        expect(onOpenDetail).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: /^มาลี/ }));
        expect(onOpenDetail).toHaveBeenCalledExactlyOnceWith("leave_1");
        expect(onAction).toHaveBeenCalledTimes(2);
    });

    it("marks the tapped card as busy and ignores a second tap", () => {
        const onOpenDetail = vi.fn();
        renderCards({ pending: [ITEM, { ...ITEM, id: "leave_2" }] }, { onOpenDetail, openingRequestId: "leave_1" });
        const [opening, other] = screen.getAllByRole("button", { name: /^มาลี/ });

        expect(opening).toHaveAttribute("aria-busy", "true");
        expect(other).toHaveAttribute("aria-busy", "false");
        expect(screen.getByRole("status")).toHaveTextContent("กำลังเปิดรายละเอียดคำขอลา");
        fireEvent.click(opening);
        expect(onOpenDetail).not.toHaveBeenCalled();
    });

    it("uses the same words and order for every kind", () => {
        renderCards({
            notTakenPending: [{ ...ITEM, id: "n", availableActions: ["CONFIRM_NOT_TAKEN"] }],
            cancellationPending: [{
                ...ITEM, id: "c", startDate: "2099-01-05", endDate: "2099-01-05",
                availableActions: ["CONFIRM_CANCELLATION", "REJECT_CANCELLATION"],
            }],
            pending: [ITEM],
        });
        expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
            "คำขอลา 1", "ขอยกเลิกวันลาที่อนุมัติแล้ว 1", "แจ้งว่าไม่ได้ใช้วันลา 1",
        ]);
        const decisions = screen.getAllByRole("button").map((button) => button.textContent)
            .filter((text) => !text?.startsWith("มาลี"));
        expect(decisions).toEqual(["ไม่อนุมัติ", "อนุมัติ", "คงวันลาเดิม", "ยืนยันยกเลิก", "ยืนยันคืนวันลา"]);
        expect(screen.getAllByText("ถ้ายืนยัน ระบบจะคืนวันลา 1 วันให้พนักงาน")).toHaveLength(2);
    });

    it("never cuts a warning short and hides decisions that are not allowed", () => {
        const reason = "ก".repeat(1000);
        renderCards({ pending: [{ ...ITEM, emergencyReason: reason }] }, { canUseAction: () => false });
        expect(screen.getByText(`ลาย้อนหลัง: ${reason}`).className).not.toMatch(/truncate|line-clamp/);
        expect(screen.getAllByRole("button")).toHaveLength(1);
    });

    it("does not say that all is decided before the first answer", () => {
        renderCards({}, { isLoading: true });
        expect(screen.queryByText("พิจารณาครบแล้ว")).not.toBeInTheDocument();
        expect(screen.getByRole("status", { name: "กำลังโหลดรายการรอพิจารณา…" })).toBeInTheDocument();
    });

    it("shows the position in the detail", () => {
        render(
            <LiffLeaveRequestDetail
                detail={{ ...HISTORY_ITEM, employee: ITEM.employee, viewerRole: "APPROVER", availableActions: [] }}
                onOpenChange={vi.fn()}
                onAction={vi.fn()}
            />,
        );
        expect(screen.getByText("เจ้าหน้าที่ · การเงิน")).toBeInTheDocument();
    });

    it.each([
        ["APPROVE", "อนุมัติคำขอนี้?", "อนุมัติ"],
        ["REJECT", "ไม่อนุมัติคำขอนี้?", "ไม่อนุมัติ"],
        ["CONFIRM_CANCELLATION", "ยืนยันยกเลิกวันลา?", "ยืนยันยกเลิก"],
        ["REJECT_CANCELLATION", "คงวันลาเดิมไว้?", "คงวันลาเดิม"],
        ["CONFIRM_NOT_TAKEN", "ยืนยันว่าไม่ได้ใช้วันลา?", "ยืนยันคืนวันลา"],
    ] as const)("confirms %s in the words of the Dashboard", (action, question, label) => {
        render(
            <LiffLeaveDecisionSheet
                intent={{
                    requestId: "leave_1", action, title: "ลาป่วย 1 วัน", summary: "อ. 1 ก.ย. 2569",
                    employeeName: "มาลี ศรีสุข (ลี)", effect: "ผลของการตัดสินใจ",
                }}
                busy={false}
                error={null}
                onOpenChange={vi.fn()}
                onConfirm={vi.fn()}
            />,
        );
        expect(screen.getByRole("heading", { name: question })).toBeInTheDocument();
        expect(screen.getByText("มาลี ศรีสุข (ลี)")).toBeInTheDocument();
        expect(screen.getByText("ผลของการตัดสินใจ")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    });
});

describe("LIFF Leave pagination scroll", () => {
    const APPROVAL_ITEM = {
        ...HISTORY_ITEM,
        employee: { firstName: "พนักงาน", lastName: "ทดสอบ", nickname: null, position: "เจ้าหน้าที่", departmentId: 1, dept: null },
        availableActions: ["APPROVE", "REJECT"] as ("APPROVE" | "REJECT")[],
    };

    function renderHistory(currentPage: number, onPageChange: (page: number) => void): ReactElement {
        return (
            <LiffLeaveHistory
                profile={{ ...PROFILE, metadata: { ...PROFILE.metadata, currentPage, totalPages: 3 } }}
                filters={{}}
                isLoading={false}
                onApplyFilters={vi.fn()}
                onPageChange={onPageChange}
                onOpenDetail={vi.fn()}
            />
        );
    }

    function approvalsWith(cancellationItems: number): LiffLeaveApprovalsResponse {
        return {
            ...EMPTY_APPROVALS,
            pending: [APPROVAL_ITEM],
            notTakenPending: [{ ...APPROVAL_ITEM, id: "leave_2" }],
            cancellationPending: cancellationItems > 0 ? [{ ...APPROVAL_ITEM, id: "leave_3" }] : [],
            metadata: {
                pending: { currentPage: 1, totalPages: 2, totalItems: 11, itemsPerPage: 10 },
                notTakenPending: { currentPage: 2, totalPages: 3, totalItems: 21, itemsPerPage: 10 },
                cancellationPending: {
                    currentPage: 1,
                    totalPages: cancellationItems > 0 ? 2 : 0,
                    totalItems: cancellationItems,
                    itemsPerPage: 10,
                },
            },
            hasActionableWork: true,
        };
    }

    function sectionOf(title: string): HTMLElement {
        const section = screen.getByRole("heading", { level: 2, name: new RegExp(`^${title}`) }).closest("section");
        if (!section) throw new Error(`missing section for ${title}`);
        return section;
    }

    it("changes history page and scrolls the history section from the next control", () => {
        const onPageChange = vi.fn();
        render(renderHistory(1, onPageChange));
        const section = screen.getByRole("region", { name: "ประวัติการลา" });
        expect(section).toHaveClass(LIFF_SCROLL_ANCHOR_CLASS);

        fireEvent.click(screen.getByRole("button", { name: "หน้าถัดไป" }));

        expect(onPageChange).toHaveBeenCalledTimes(1);
        expect(onPageChange).toHaveBeenCalledWith(2);
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(section);
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    });

    it("does not scroll when the parent changes the history page", () => {
        const onPageChange = vi.fn();
        const view = render(renderHistory(1, onPageChange));

        view.rerender(renderHistory(2, onPageChange));

        expect(screen.getByText("หน้า 2 / 3")).toBeInTheDocument();
        expect(onPageChange).not.toHaveBeenCalled();
        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("pages one approval category and scrolls only that section", () => {
        const onPageChange = vi.fn();
        render(
            <LiffLeaveApprovals
                approvals={approvalsWith(1)}
                isLoading={false}
                onOpenDetail={vi.fn()}
                onAction={vi.fn()}
                onPageChange={onPageChange}
            />,
        );
        const notTaken = sectionOf("แจ้งว่าไม่ได้ใช้วันลา");
        expect(notTaken).toHaveClass(LIFF_SCROLL_ANCHOR_CLASS);

        fireEvent.click(within(notTaken).getByRole("button", { name: "หน้าก่อนหน้าของแจ้งว่าไม่ได้ใช้วันลา" }));

        expect(onPageChange).toHaveBeenCalledTimes(1);
        expect(onPageChange).toHaveBeenCalledWith("notTakenPending", 1);
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(notTaken);
    });

    it("keeps hook order when an empty category later receives items", () => {
        const onPageChange = vi.fn();
        const view = render(
            <LiffLeaveApprovals
                approvals={approvalsWith(0)}
                isLoading={false}
                onOpenDetail={vi.fn()}
                onAction={vi.fn()}
                onPageChange={onPageChange}
            />,
        );
        expect(screen.queryByRole("heading", { name: /^ขอยกเลิกวันลาที่อนุมัติแล้ว/ })).not.toBeInTheDocument();

        view.rerender(
            <LiffLeaveApprovals
                approvals={approvalsWith(11)}
                isLoading={false}
                onOpenDetail={vi.fn()}
                onAction={vi.fn()}
                onPageChange={onPageChange}
            />,
        );
        const cancellation = sectionOf("ขอยกเลิกวันลาที่อนุมัติแล้ว");
        expect(scrollIntoView).not.toHaveBeenCalled();

        fireEvent.click(within(cancellation).getByRole("button", { name: "หน้าถัดไปของขอยกเลิกวันลาที่อนุมัติแล้ว" }));

        expect(onPageChange).toHaveBeenCalledWith("cancellationPending", 2);
        expect(scrollIntoView.mock.contexts[0]).toBe(cancellation);
    });
});

