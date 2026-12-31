import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps, ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { EmployeeLeaveHistoryList } from "./EmployeeLeaveHistoryList";
import type { LeaveRequest } from "../hooks/useLeaveProfile";

function createLeaveRequest(overrides: Partial<LeaveRequest> = {}): LeaveRequest {
    return {
        id: "leave-approved-cancellation-requested",
        employeeId: 10,
        leaveType: "VACATION",
        startDate: "2099-01-10T00:00:00.000Z",
        endDate: "2099-01-10T00:00:00.000Z",
        period: "FULL_DAY",
        durationDays: 1,
        reason: "พักร้อน",
        emergencyReason: null,
        specialReason: null,
        overQuotaDays: 0,
        status: "APPROVED",
        approverId: 20,
        approvedAt: "2098-12-20T00:00:00.000Z",
        rejectReason: null,
        notTakenReason: null,
        notTakenRequestedAt: null,
        notTakenConfirmedAt: null,
        notTakenConfirmedById: null,
        cancellationReason: "เปลี่ยนแผนการเดินทาง",
        cancellationRequestedAt: "2098-12-21T00:00:00.000Z",
        cancellationConfirmedAt: null,
        cancellationConfirmedById: null,
        attachments: [],
        createdAt: "2098-12-20T00:00:00.000Z",
        updatedAt: "2098-12-21T00:00:00.000Z",
        ...overrides,
    };
}

type ListProps = ComponentProps<typeof EmployeeLeaveHistoryList>;

function createList(history: LeaveRequest[], props: Partial<ListProps> = {}): ReactElement {
    return (
        <EmployeeLeaveHistoryList
            history={history}
            isSubmitting={false}
            onCancelRequest={vi.fn()}
            onNotTakenRequest={vi.fn()}
            onPageChange={vi.fn()}
            canCancelOwnRequests
            canRequestOwnNotTaken
            canAmendOwnRequests
            onAmendSuccess={vi.fn()}
            {...props}
        />
    );
}

function getRows(): HTMLElement[] {
    return screen.getAllByRole("heading", { level: 3 }).map((heading) => within(heading).getByRole("button"));
}

/** The visible details that the row button controls. */
function openRow(row: HTMLElement): HTMLElement {
    fireEvent.click(row);
    const details = document.getElementById(row.getAttribute("aria-controls") ?? "");
    if (!details) throw new Error("แถวไม่ได้ควบคุมรายละเอียด");
    expect(details).toBeVisible();
    return details;
}

const PENDING: Partial<LeaveRequest> = { id: "leave-pending", status: "PENDING", cancellationReason: null, cancellationRequestedAt: null };
const PAST: Partial<LeaveRequest> = {
    id: "leave-past", startDate: "2020-01-01T00:00:00.000Z", endDate: "2020-01-01T00:00:00.000Z", cancellationRequestedAt: null,
};

describe("EmployeeLeaveHistoryList", () => {
    it("says the dates, the amount and the status on a closed row", () => {
        render(createList([createLeaveRequest({ ...PENDING, endDate: "2099-01-12T00:00:00.000Z", durationDays: 3 })]));

        const [row] = getRows();
        expect(row).toHaveTextContent("10–12 ม.ค. 2642 ลาพักร้อน 3 วัน รออนุมัติ");
        expect(row).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByText("พักร้อน")).not.toBeInTheDocument();
    });

    it.each<[Partial<LeaveRequest>, string]>([
        [{ status: "REJECTED", rejectReason: "วันนั้นมีประชุมใหญ่" }, "วันนั้นมีประชุมใหญ่"],
        [{ notTakenRequestedAt: "2099-01-11T00:00:00.000Z" }, "รอผู้อนุมัติยืนยันว่าไม่ได้ใช้วันลา"],
        [{}, "คำขอยกเลิกไม่ได้รับอนุมัติ"],
    ])("shows what the employee must know while the row is closed: %o", (overrides, note) => {
        render(createList([createLeaveRequest(overrides)]));

        expect(within(getRows()[0]).getByText(note)).toBeVisible();
    });

    it("opens and closes rows independently with real buttons that hold no other button", () => {
        render(createList([createLeaveRequest(PENDING), createLeaveRequest(PAST)]));
        const [first, second] = getRows();
        // A native button answers Enter and Space by itself.
        expect(first.tagName).toBe("BUTTON");
        expect(first.querySelector("button")).toBeNull();
        first.focus();
        expect(first).toHaveFocus();

        openRow(first);
        openRow(second);
        expect(first).toHaveAttribute("aria-expanded", "true");
        expect(second).toHaveAttribute("aria-expanded", "true");

        fireEvent.click(first);
        expect(first).toHaveAttribute("aria-expanded", "false");
        expect(second).toHaveAttribute("aria-expanded", "true");
        expect(document.getElementById(first.getAttribute("aria-controls") ?? "")).not.toBeVisible();
    });

    it("keeps every fact of the request in the details", () => {
        render(createList([createLeaveRequest({
            status: "REJECTED",
            endDate: "2099-01-12T00:00:00.000Z",
            durationDays: 1,
            rejectReason: "ช่วงนั้นมีงานใหญ่",
            emergencyReason: "ป่วยกะทันหัน",
            specialReason: "วันลาไม่พอ",
            approver: { firstName: "สมชาย", lastName: "ใจดี", nickname: null },
        })]));
        const details = within(openRow(getRows()[0]));

        for (const [label, value] of [["เหตุผล", "พักร้อน"], ["ผู้อนุมัติ", "สมชาย ใจดี"]]) {
            expect(details.getByText(label).nextElementSibling).toHaveTextContent(value);
        }
        expect(details.getByText("ส่งคำขอเมื่อ").nextElementSibling).toHaveTextContent(/20 ธันวาคม 2641 เวลา/);
        expect(details.getByText("จำนวนวันลาสุทธิตามปฏิทิน ณ วันที่ยื่นคำขอ")).toBeInTheDocument();
        for (const [label, value] of [
            ["เหตุผลที่ไม่อนุมัติ:", "ช่วงนั้นมีงานใหญ่"], ["เหตุผลในการลาย้อนหลัง:", "ป่วยกะทันหัน"], ["เหตุผลพิเศษ:", "วันลาไม่พอ"],
        ]) {
            expect(details.getByText(label).parentElement).toHaveTextContent(value);
        }
    });

    it.each<[Partial<LeaveRequest>, string, string]>([
        [{ notTakenRequestedAt: "x", notTakenReason: "มาทำงาน" }, "รอหัวหน้ายืนยันไม่ได้ใช้วันลา:", "มาทำงาน"],
        [{ status: "NOT_TAKEN", notTakenReason: "มาทำงาน" }, "ไม่ได้ใช้วันลา:", "มาทำงาน"],
        [{ status: "CANCELLATION_REQUESTED" }, "รอผู้อนุมัติยืนยันยกเลิกวันลา:", "เปลี่ยนแผนการเดินทาง"],
    ])("explains the later steps of a request in the details: %o", (overrides, label, value) => {
        render(createList([createLeaveRequest(overrides)]));

        expect(within(openRow(getRows()[0])).getByText(label).parentElement).toHaveTextContent(value);
    });

    it("does not show the cancellation request button when cancellation is already requested", () => {
        render(createList([createLeaveRequest()]));
        openRow(getRows()[0]);

        expect(screen.queryByRole("button", { name: "ขอยกเลิก" })).not.toBeInTheDocument();
        expect(screen.getByText("คำขอยกเลิกได้รับการพิจารณาแล้ว:")).toBeInTheDocument();
        expect(screen.getByText(
            "คำขอยกเลิกครั้งก่อนไม่ได้รับการอนุมัติ และไม่สามารถส่งคำขอยกเลิกซ้ำได้",
        )).toBeInTheDocument();
    });

    it("reaches every action of the capable employee through the details", () => {
        const onCancelRequest = vi.fn();
        const onNotTakenRequest = vi.fn();
        const pending = createLeaveRequest(PENDING);
        const approved = createLeaveRequest({ id: "leave-approved", cancellationRequestedAt: null });
        render(createList([pending, approved, createLeaveRequest(PAST)], { onCancelRequest, onNotTakenRequest }));
        const [pendingDetails, approvedDetails, pastDetails] = getRows().map(openRow);

        expect(within(pendingDetails).getByRole("button", { name: "เพิ่มเหตุผลกรณีลาเกินสิทธิ์" })).toBeInTheDocument();
        fireEvent.click(within(pendingDetails).getByRole("button", { name: "ยกเลิกคำขอ" }));
        fireEvent.click(within(approvedDetails).getByRole("button", { name: "ขอยกเลิก" }));
        fireEvent.click(within(pastDetails).getByRole("button", { name: "แจ้งไม่ได้ใช้วันลา" }));

        expect(onCancelRequest.mock.calls).toEqual([[pending], [approved]]);
        expect(onNotTakenRequest).toHaveBeenCalledWith("leave-past");
    });

    it("does not expose employee actions when their capabilities are absent", () => {
        render(createList(
            [createLeaveRequest(PENDING), createLeaveRequest({ id: "leave-approved", cancellationRequestedAt: null }), createLeaveRequest(PAST)],
            { canCancelOwnRequests: false, canRequestOwnNotTaken: false, canAmendOwnRequests: false },
        ));
        getRows().forEach(openRow);

        expect(screen.queryByRole("button", { name: "ยกเลิกคำขอ" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "ขอยกเลิก" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "แจ้งไม่ได้ใช้วันลา" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "เพิ่มเหตุผลกรณีลาเกินสิทธิ์" })).not.toBeInTheDocument();
    });

    it("keeps a reason being typed when the row closes, another row opens and the list refreshes", () => {
        const view = render(createList([createLeaveRequest(PENDING), createLeaveRequest(PAST)]));
        const [first, second] = getRows();
        openRow(first);
        fireEvent.click(screen.getByRole("button", { name: "เพิ่มเหตุผลกรณีลาเกินสิทธิ์" }));
        fireEvent.change(screen.getByLabelText("เหตุผลกรณีลาเกินสิทธิ์"), { target: { value: "ต้องดูแลครอบครัว" } });

        fireEvent.click(first);
        openRow(second);
        view.rerender(createList([createLeaveRequest(PENDING), createLeaveRequest(PAST)], { isRefreshing: true }));
        view.rerender(createList([createLeaveRequest({ ...PENDING, updatedAt: "2099-01-01T00:00:00.000Z" }), createLeaveRequest(PAST)]));
        openRow(first);

        expect(screen.getByLabelText("เหตุผลกรณีลาเกินสิทธิ์")).toHaveValue("ต้องดูแลครอบครัว");
    });

    it("shows a filtered empty state instead of the initial empty state", () => {
        render(createList([], { isFiltered: true }));

        expect(screen.getByText("ไม่พบประวัติการลาตามตัวกรองที่เลือก")).toBeInTheDocument();
        expect(screen.getByText("ลองปรับหรือล้างตัวกรองเพื่อดูรายการอื่น")).toBeInTheDocument();
        expect(screen.queryByText("ยังไม่มีประวัติการยื่นคำขอลา")).not.toBeInTheDocument();
    });

    it("does not claim that the history is empty while the next result loads", () => {
        render(createList([], { isRefreshing: true }));

        expect(screen.getByRole("status", { name: "กำลังโหลดประวัติการลา" })).toBeInTheDocument();
        expect(screen.queryByText("ยังไม่มีประวัติการยื่นคำขอลา")).not.toBeInTheDocument();
    });
});

describe("EmployeeLeaveHistoryList pagination", () => {
    it("asks for the adjacent page from previous and next", () => {
        const onPageChange = vi.fn();
        render(
            <EmployeeLeaveHistoryList
                history={[createLeaveRequest()]}
                metadata={{ currentPage: 2, totalPages: 3, totalItems: 30, itemsPerPage: 10 }}
                isSubmitting={false}
                onCancelRequest={vi.fn()}
                onNotTakenRequest={vi.fn()}
                onPageChange={onPageChange}
                canCancelOwnRequests
                canRequestOwnNotTaken
            />,
        );

        fireEvent.click(screen.getByRole("button", { name: "ไปยังหน้าก่อนหน้า" }));
        fireEvent.click(screen.getByRole("button", { name: "ไปยังหน้าถัดไป" }));
        fireEvent.click(screen.getByRole("button", { name: "ไปยังหน้า 3" }));

        expect(onPageChange.mock.calls).toEqual([[1], [3], [3]]);
    });
});
