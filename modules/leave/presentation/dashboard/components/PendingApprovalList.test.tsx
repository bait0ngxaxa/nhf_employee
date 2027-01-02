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

describe("PendingApprovalList", () => {
    const renderCard = (item: PendingLeave, handlers = { onApprove: vi.fn(), onOpenReject: vi.fn() }) => render(
        <PendingApprovalList pending={[item]} isProcessing={false} {...handlers} canApproveAssignedRequests />,
    );

    it("passes the request to the decision, with the refusal before the confirmation", () => {
        const handlers = { onApprove: vi.fn(), onOpenReject: vi.fn() };
        renderCard(leave, handlers);
        expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["ไม่อนุมัติ", "อนุมัติ"]);
        fireEvent.click(screen.getByRole("button", { name: "อนุมัติ" }));
        fireEvent.click(screen.getByRole("button", { name: "ไม่อนุมัติ" }));
        expect(handlers.onApprove).toHaveBeenCalledExactlyOnceWith(leave);
        expect(handlers.onOpenReject).toHaveBeenCalledExactlyOnceWith(leave);
    });

    it("shows the stored duration and the reason, without the labels that repeat them", () => {
        const view = renderCard({ ...leave, durationDays: 4 });
        expect(screen.getByText("ลาป่วย 4 วัน")).toBeInTheDocument();
        expect(screen.getByText("พฤ. 9 พ.ค. – จ. 13 พ.ค. 2573")).toBeInTheDocument();
        expect(screen.getByText("พักรักษาตัว")).toBeInTheDocument();
        for (const label of ["ประเภทการลา", "วันที่ลา", "สถานะคำขอ", "ส่งคำขอเมื่อ"]) {
            expect(screen.queryByText(label)).not.toBeInTheDocument();
        }
        view.unmount();

        renderCard({ ...leave, endDate: leave.startDate, period: "MORNING", durationDays: 0.5 });
        expect(screen.getByText("ลาป่วย ครึ่งวันเช้า")).toBeInTheDocument();
    });

    it("never cuts a warning short", () => {
        const reason = "ก".repeat(1000);
        renderCard({ ...leave, emergencyReason: reason, specialReason: reason });
        for (const text of [`ลาย้อนหลัง: ${reason}`, `เกินสิทธิ์ 1 วัน เหตุผลพิเศษ: ${reason}`]) {
            expect(screen.getByText(text).className).not.toMatch(/truncate|line-clamp/);
        }
    });
});

describe("vacation approval notice", () => {
    const renderList = (item: PendingLeave) => render(
        <PendingApprovalList pending={[item]} isProcessing={false} onApprove={vi.fn()} onOpenReject={vi.fn()} canApproveAssignedRequests />,
    );
    const renderDialog = (item: PendingLeave) => render(
        <ApprovalDecisionDialog action="APPROVE" leave={item} isProcessing={false} fallbackFocusRef={{ current: null }} onClose={vi.fn()} onConfirm={vi.fn()} />,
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
        expect(screen.getByText("เกินสิทธิ์ 1 วัน เหตุผลพิเศษ: เหตุผลพิเศษ")).toBeInTheDocument();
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
