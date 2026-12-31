import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { VACATION_APPROVAL_NOTICE } from "../../../domain/vacation-approval-notice";
import { ApprovalDecisionDialog } from "./ApprovalDecisionDialog";
import { PendingApprovalList } from "./PendingApprovalList";
import type { PendingLeave } from "../hooks/useLeaveApprovals";

const leave: PendingLeave = {
    id: "leave-1", employeeId: 1, leaveType: "SICK",
    startDate: "2030-05-09", endDate: "2030-05-13", period: "FULL_DAY", durationDays: 3,
    reason: "พักรักษาตัว", emergencyReason: null, specialReason: "เหตุผลพิเศษ", overQuotaDays: 1,
    status: "PENDING", cancellationReason: null, cancellationRequestedAt: null,
    cancellationConfirmedAt: null, cancellationConfirmedById: null,
    notTakenReason: null, notTakenRequestedAt: null, notTakenConfirmedAt: null,
    createdAt: "2030-05-01", attachments: [],
    employee: { firstName: "ทดสอบ", lastName: "พนักงาน", nickname: null, position: "เจ้าหน้าที่", departmentId: 1, dept: null },
};

it("shows the explanation before approval without altering stored duration or warnings", () => {
    const onApprove = vi.fn(async () => undefined);
    const onOpenReject = vi.fn();
    const renderList = (item: PendingLeave) => <PendingApprovalList pending={[item]} isProcessing={false} onApprove={onApprove} onOpenReject={onOpenReject} canApproveAssignedRequests />;
    const { rerender } = render(renderList(leave));
    expect(screen.getByText(/จำนวนวันลาสุทธิตามปฏิทิน/)).toBeInTheDocument();
    expect(screen.getByText(/เกินสิทธิ์ 1 วัน/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "อนุมัติ" }));
    fireEvent.click(screen.getByRole("button", { name: "ไม่อนุมัติ" }));
    expect(onApprove).toHaveBeenCalledWith(leave);
    expect(onOpenReject).toHaveBeenCalledWith(leave);
    rerender(renderList({ ...leave, durationDays: 4 }));
    expect(screen.getByText(/เต็มวัน \(4 วัน\)/)).toBeInTheDocument();
    expect(screen.queryByText(/จำนวนวันตามปฏิทิน/)).not.toBeInTheDocument();
    rerender(renderList({ ...leave, endDate: leave.startDate, period: "MORNING", durationDays: 0.5 }));
    expect(screen.getByText(/เช้า \(0.5 วัน\)/)).toBeInTheDocument();
    expect(screen.queryByText(/จำนวนวันตามปฏิทิน/)).not.toBeInTheDocument();
});

describe("vacation approval notice", () => {
    const renderList = (item: PendingLeave) => render(
        <PendingApprovalList pending={[item]} isProcessing={false} onApprove={vi.fn()} onOpenReject={vi.fn()} canApproveAssignedRequests />,
    );
    const renderDialog = (item: PendingLeave) => render(
        <ApprovalDecisionDialog action="APPROVE" leave={item} isProcessing={false} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );

    it("shows on a plain vacation card without an over-quota flag", () => {
        renderList({ ...leave, leaveType: "VACATION", specialReason: null, overQuotaDays: 0 });
        expect(screen.getByText(VACATION_APPROVAL_NOTICE)).toBeInTheDocument();
        expect(screen.queryByText(/เกินสิทธิ์/)).not.toBeInTheDocument();
    });

    it("shows next to the existing warning on an over-quota vacation card and dialog", () => {
        const item: PendingLeave = { ...leave, leaveType: "VACATION" };
        const list = renderList(item);
        expect(screen.getByText(VACATION_APPROVAL_NOTICE)).toBeInTheDocument();
        expect(screen.getByText("เกินสิทธิ์ 1 วัน")).toBeInTheDocument();
        list.unmount();

        renderDialog(item);
        expect(screen.getByText(VACATION_APPROVAL_NOTICE)).toBeInTheDocument();
        expect(screen.getByText("เกินสิทธิ์ 1 วัน เหตุผลพิเศษ: เหตุผลพิเศษ")).toBeInTheDocument();
    });

    it.each(["SICK", "PERSONAL"] as const)("stays hidden for %s", (leaveType) => {
        const list = renderList({ ...leave, leaveType });
        expect(screen.queryByText(VACATION_APPROVAL_NOTICE)).not.toBeInTheDocument();
        list.unmount();

        renderDialog({ ...leave, leaveType });
        expect(screen.queryByText(VACATION_APPROVAL_NOTICE)).not.toBeInTheDocument();
    });
});
