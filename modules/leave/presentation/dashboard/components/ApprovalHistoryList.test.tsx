import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { LeaveApprovalHistoryItem, LeaveStatusValue } from "../../types";
import { ApprovalHistoryList } from "./ApprovalHistoryList";

describe("ApprovalHistoryList", () => {
    it("shows a filtered empty state when the history query has no matches", () => {
        render(<ApprovalHistoryList history={[]} isFiltered />);

        expect(
            screen.getByText("ไม่พบประวัติการพิจารณาตามตัวกรองที่เลือก"),
        ).toBeInTheDocument();
        expect(
            screen.getByText("ลองปรับหรือล้างตัวกรองเพื่อดูรายการอื่น"),
        ).toBeInTheDocument();
        expect(screen.queryByText("ยังไม่มีข้อมูลการพิจารณาในระบบ")).not.toBeInTheDocument();
    });

    const decided: LeaveApprovalHistoryItem = {
        id: "leave", employeeId: 1, leaveType: "VACATION", startDate: "2027-03-22T00:00:00.000Z",
        endDate: "2027-03-24T00:00:00.000Z", period: "FULL_DAY", durationDays: 3, reason: "พักผ่อน",
        emergencyReason: null, specialReason: null, overQuotaDays: 0, status: "APPROVED", rejectReason: null,
        cancellationReason: null, cancellationRequestedAt: null, cancellationConfirmedAt: null,
        cancellationConfirmedById: null, notTakenReason: null, notTakenRequestedAt: null, notTakenConfirmedAt: null,
        createdAt: "2027-02-15T04:02:00.000Z", attachments: [],
        employee: { firstName: "มาลี", lastName: "ศรีสุข", nickname: "ลี", position: "เจ้าหน้าที่", departmentId: 1, dept: null },
    };

    it("shows one request as one row and its details on request", () => {
        render(<ApprovalHistoryList history={[decided]} />);
        const row = screen.getByRole("button", { expanded: false });
        expect(row).toHaveTextContent("มาลี ศรีสุข (ลี) ลาพักร้อน 3 วัน 22–24 มี.ค. 2570 อนุมัติแล้ว");
        expect(screen.queryByText("พักผ่อน")).not.toBeInTheDocument();

        fireEvent.click(row);
        expect(row).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByText("พักผ่อน")).toBeVisible();
        expect(screen.getByText("ส่งคำขอเมื่อ")).toBeVisible();
        expect(screen.queryByText(/เหตุผลที่|เหตุผลพิเศษ|เหตุผลใน/)).not.toBeInTheDocument();

        fireEvent.click(row);
        expect(screen.getByText("พักผ่อน")).not.toBeVisible();
    });

    it("shows every other reason that exists", () => {
        render(<ApprovalHistoryList history={[{
            ...decided, status: "NOT_TAKEN", emergencyReason: "ลืมส่ง", specialReason: "ดูแลแม่",
            cancellationReason: "เลื่อนการเดินทาง", notTakenReason: "มาทำงาน",
        }]} />);
        fireEvent.click(screen.getByRole("button"));
        const item = within(screen.getByRole("listitem"));
        for (const reason of ["ลืมส่ง", "ดูแลแม่", "เลื่อนการเดินทาง", "มาทำงาน"]) {
            expect(item.getByText(reason)).toBeVisible();
        }
    });

    it("shows why a request was refused before the other notes", () => {
        render(<ApprovalHistoryList history={[{
            ...decided, status: "REJECTED", rejectReason: "ทีมมีคนลาครบแล้ว", specialReason: "ดูแลแม่",
        }]} />);
        expect(screen.queryByText("ทีมมีคนลาครบแล้ว")).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button"));
        const note = screen.getByText("ทีมมีคนลาครบแล้ว");
        expect(note.parentElement).toHaveTextContent("เหตุผลที่ไม่อนุมัติ: ทีมมีคนลาครบแล้ว");
        expect(note.compareDocumentPosition(screen.getByText("ดูแลแม่")))
            .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it.each<LeaveStatusValue>(["APPROVED", "NOT_TAKEN", "CANCELLED_AFTER_APPROVAL"])(
        "shows no refusal reason for a request that is %s",
        (status) => {
            render(<ApprovalHistoryList history={[{ ...decided, status, rejectReason: "เหตุผลค้าง" }]} />);
            fireEvent.click(screen.getByRole("button"));
            expect(screen.getByText("พักผ่อน")).toBeVisible();
            expect(screen.queryByText(/เหตุผลที่ไม่อนุมัติ|เหตุผลค้าง/)).not.toBeInTheDocument();
        },
    );

    it("shows no empty note when a refused request has no reason", () => {
        render(<ApprovalHistoryList history={[{ ...decided, status: "REJECTED" }]} />);
        fireEvent.click(screen.getByRole("button"));
        expect(screen.queryByText(/เหตุผลที่ไม่อนุมัติ/)).not.toBeInTheDocument();
    });
});
