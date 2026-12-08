import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LiffLeaveApprovals } from "./LiffLeaveApprovals";
import { LiffLeaveDecisionSheet } from "./LiffLeaveDecisionSheet";
import { LiffLeaveHistory } from "./LiffLeaveHistory";
import { LiffLeaveQuotaCards } from "./LiffLeaveQuotaCards";
import { LiffLeaveRequestDetail } from "./LiffLeaveRequestDetail";
import { canUseLiffLeaveAction } from "./LiffLeaveApp";
import type { LeavePresentationCapabilities } from "../../application/types";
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
    it("shows all quota cards with effective remaining and used amounts", () => {
        render(<LiffLeaveQuotaCards quotas={QUOTAS} />);

        expect(screen.getByRole("heading", { name: "สิทธิ์วันลาของฉัน" })).toBeInTheDocument();
        expect(screen.getByText("ลาป่วย")).toBeInTheDocument();
        expect(screen.getByText("ลากิจ")).toBeInTheDocument();
        expect(screen.getByText("ลาพักร้อน")).toBeInTheDocument();
        expect(screen.getByLabelText("ใช้แล้ว 3 จาก 10 วัน")).toBeInTheDocument();
        expect(screen.queryByText(/ยอดสะสมเดิม/)).not.toBeInTheDocument();
    });

    it("shows the legacy carry credit line with Dashboard parity", () => {
        render(<LiffLeaveQuotaCards quotas={QUOTAS.map((quota) => quota.leaveType === "VACATION"
            ? { ...quota, carryBalanceDays: 5, carryCreditDays: 5, effectiveTotalDays: 13, remainingDays: 10 }
            : quota)}
        />);

        expect(screen.getByText("รวมยอดสะสมเดิม +5 วัน")).toBeInTheDocument();
    });

    it("renders history cards and only server-authorized employee actions", () => {
        const onAction = vi.fn();
        const onPageChange = vi.fn();
        render(
            <LiffLeaveHistory
                profile={PROFILE}
                filters={{}}
                isLoading={false}
                onApplyFilters={vi.fn()}
                onPageChange={onPageChange}
                onOpenDetail={vi.fn()}
                onAction={onAction}
            />,
        );

        expect(screen.getByText("พักรักษาตัวตามคำแนะนำแพทย์")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "ยกเลิก" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "แจ้งไม่ได้ใช้วันลา" })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
        expect(onAction).toHaveBeenCalledWith("CANCEL", HISTORY_ITEM);
        fireEvent.click(screen.getByRole("button", { name: "หน้าถัดไป" }));
        expect(onPageChange).toHaveBeenCalledWith(2);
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
                onAction={vi.fn()}
            />,
        );

        fireEvent.click(screen.getByRole("button", { name: "ตัวกรอง · ใช้งาน" }));
        fireEvent.change(screen.getByLabelText("ค้นหาเหตุผล"), { target: { value: "ร่างที่ผู้ใช้แก้" } });
        view.rerender(
            <LiffLeaveHistory
                profile={PROFILE}
                filters={{ query: "ล่าสุด", leaveType: "VACATION", status: "APPROVED", year: 2025 }}
                isLoading
                onApplyFilters={onApplyFilters}
                onPageChange={vi.fn()}
                onOpenDetail={vi.fn()}
                onAction={vi.fn()}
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
                onAction={vi.fn()}
            />,
        );

        fireEvent.click(screen.getByRole("button", { name: "ตัวกรอง · ใช้งาน" }));
        expect(screen.getByLabelText("ค้นหาเหตุผล")).toHaveValue("หลังปิด");
        expect(screen.getByLabelText("ประเภทการลา")).toHaveValue("PERSONAL");
        fireEvent.click(screen.getByRole("button", { name: "ล้างตัวกรอง" }));
        expect(screen.getByLabelText("ค้นหาเหตุผล")).toHaveValue("");
        expect(onApplyFilters).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "แสดงผล" }));
        expect(onApplyFilters).toHaveBeenCalledWith({});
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

        expect(screen.getByRole("heading", { name: "ไม่มีรายการรอพิจารณา" }))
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

        const confirm = screen.getByRole("button", { name: "ยืนยันไม่อนุมัติ" });
        expect(confirm).toBeDisabled();
        fireEvent.change(screen.getByPlaceholderText("ระบุเหตุผลให้พนักงานทราบ"), {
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
        expect(screen.getByPlaceholderText("ระบุเหตุผลให้พนักงานทราบ"))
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

        fireEvent.change(screen.getByPlaceholderText("ระบุเหตุผลให้พนักงานทราบ"), {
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

        expect(screen.getByRole("button", { name: "ยืนยันยกเลิกและคืนโควต้า" }))
            .toBeInTheDocument();
        expect(screen.getByRole("button", { name: "ไม่ยืนยันการยกเลิก" }))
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


it("explains consistent stored duration in approval cards and direct detail", () => {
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
    expect(screen.getByText(/จำนวนวันตามปฏิทิน 5 วัน/)).toHaveTextContent("วันเสาร์–อาทิตย์ 2 วัน = วันลาที่นับ 3 วัน");
    fireEvent.click(screen.getByRole("button", { name: "อนุมัติ" }));
    expect(onAction).toHaveBeenCalledWith("APPROVE", item);
    view.unmount();
    const detail: LiffLeaveRequestDetailData = { ...item, viewerRole: "APPROVER" };
    const detailView = render(<LiffLeaveRequestDetail detail={detail} actionIntent="approve" onOpenChange={vi.fn()} onAction={onAction} />);
    expect(screen.getByText(/จำนวนวันตามปฏิทิน 5 วัน/)).toHaveTextContent("วันลาที่นับ 3 วัน");
    detailView.rerender(<LiffLeaveRequestDetail detail={{ ...detail, durationDays: 4 }} actionIntent="approve" onOpenChange={vi.fn()} onAction={onAction} />);
    expect(screen.queryByText(/จำนวนวันตามปฏิทิน/)).not.toBeInTheDocument();
    expect(screen.getByText(/4 วัน/)).toBeInTheDocument();
});
