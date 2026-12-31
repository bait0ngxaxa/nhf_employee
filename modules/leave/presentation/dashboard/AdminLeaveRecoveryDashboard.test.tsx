import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiGet } from "@/lib/client/api-client";
import { AdminLeaveRecoveryDashboard } from "./AdminLeaveRecoveryDashboard";
import * as api from "./api";
import type { PendingLeave } from "./hooks/useLeaveApprovals";

vi.mock("@/lib/client/api-client", () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./api", () => ({
    confirmLeaveCancellation: vi.fn(async () => undefined),
    rejectLeaveCancellation: vi.fn(async () => undefined),
    confirmLeaveNotTaken: vi.fn(async () => undefined),
}));

const REQUEST: PendingLeave = {
    id: "leave", employeeId: 1, leaveType: "SICK", startDate: "2099-03-23T00:00:00.000Z",
    endDate: "2099-03-23T00:00:00.000Z", period: "FULL_DAY", durationDays: 1, reason: "ป่วย",
    emergencyReason: null, specialReason: null, overQuotaDays: 0, status: "APPROVED",
    cancellationReason: null, cancellationRequestedAt: null, cancellationConfirmedAt: null,
    cancellationConfirmedById: null, notTakenReason: "มาทำงาน", notTakenRequestedAt: null, notTakenConfirmedAt: null,
    createdAt: "2099-01-01T00:00:00.000Z", attachments: [],
    employee: { firstName: "มาลี", lastName: "ศรีสุข", nickname: null, position: "เจ้าหน้าที่", departmentId: 1, dept: null },
};
const PAGE = { currentPage: 1, totalPages: 1, totalItems: 1, itemsPerPage: 10 };

function show(items: PendingLeave[]): void {
    const metadata = { ...PAGE, totalItems: items.length };
    vi.mocked(apiGet).mockResolvedValue({
        success: true,
        data: {
            notTakenPending: items.map((item) => ({ ...item, id: "not-taken" })),
            cancellationPending: items.map((item) => ({ ...item, id: "cancellation", status: "CANCELLATION_REQUESTED" })),
            metadata: { notTakenPending: metadata, cancellationPending: metadata },
        },
    } as never);
    render(
        <SWRConfig value={{ provider: () => new Map() }}>
            <AdminLeaveRecoveryDashboard />
        </SWRConfig>,
    );
}

describe("AdminLeaveRecoveryDashboard", () => {
    beforeEach(() => vi.clearAllMocks());

    it.each([
        ["ยืนยันคืนวันลา", "ยืนยันการกู้คืนโควต้า", "ยืนยันคืนโควต้า", api.confirmLeaveNotTaken, "not-taken"],
        ["ยืนยันยกเลิก", "ยืนยันการกู้คืนคำขอยกเลิก", "ยืนยันยกเลิกและคืนโควต้า", api.confirmLeaveCancellation, "cancellation"],
        ["คงวันลาเดิม", "ปิดคำขอกู้คืน", "ปิดคำขอ", api.rejectLeaveCancellation, "cancellation"],
    ])("opens one dialog for %s, which requires a reason", async (button, title, confirmLabel, submit, leaveId) => {
        show([REQUEST]);
        fireEvent.click(await screen.findByRole("button", { name: button }));

        expect(screen.getAllByRole("dialog", { hidden: true })).toHaveLength(1);
        const dialog = within(screen.getByRole("dialog", { name: title }));
        const confirm = dialog.getByRole("button", { name: confirmLabel });
        expect(confirm).toBeDisabled();
        expect(submit).not.toHaveBeenCalled();

        fireEvent.change(dialog.getByRole("textbox"), { target: { value: "ผู้อนุมัติลาออก" } });
        fireEvent.click(confirm);
        await waitFor(() => expect(submit).toHaveBeenCalledExactlyOnceWith({ leaveId, reason: "ผู้อนุมัติลาออก" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("keeps its headers, their order and the empty groups", async () => {
        show([]);
        expect(await screen.findByText("ไม่มีรายการรอยืนยันไม่ได้ใช้วันลา")).toBeInTheDocument();
        expect(screen.getByText("ไม่มีรายการรอยืนยันยกเลิกวันลา")).toBeInTheDocument();
        expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
            "รายการกู้คืนไม่ได้ใช้วันลา", "รายการกู้คืนคำขอยกเลิกวันลา",
        ]);
    });
});
