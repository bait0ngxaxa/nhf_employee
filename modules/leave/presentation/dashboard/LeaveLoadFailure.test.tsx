import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { SWRConfig, type Cache } from "swr";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiGet } from "@/lib/client/api-client";
import { swrConfig } from "@/lib/client/swr";
import type { LeavePresentationCapabilities } from "../../application/types";
import type { LeaveRequestSummary } from "../types";
import { EmployeeLeaveDashboard } from "./EmployeeLeaveDashboard";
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

const REQUEST: LeaveRequestSummary = {
    id: "leave-1", employeeId: 1, leaveType: "SICK", startDate: "2027-01-04T00:00:00.000Z",
    endDate: "2027-01-04T00:00:00.000Z", period: "FULL_DAY", durationDays: 1, reason: "ป่วย",
    emergencyReason: null, specialReason: null, overQuotaDays: 0, status: "PENDING", approverId: 2,
    approvedAt: null, rejectReason: null, notTakenReason: null, notTakenRequestedAt: null,
    notTakenConfirmedAt: null, notTakenConfirmedById: null, cancellationReason: null,
    cancellationRequestedAt: null, cancellationConfirmedAt: null, cancellationConfirmedById: null,
    attachments: [], createdAt: "2027-01-01T00:00:00.000Z", updatedAt: "2027-01-01T00:00:00.000Z",
};
const PAGE = { currentPage: 1, totalPages: 2, totalItems: 11, itemsPerPage: 10, availableYears: [2027] };
const EMPTY_PAGE = { ...PAGE, totalPages: 0, totalItems: 0 };
const quotaOf = (leaveType: string, remainingDays: number) => ({
    id: leaveType, employeeId: 1, year: 2027, leaveType, totalDays: 30, carryBalanceDays: 0, carryCreditDays: 0,
    effectiveTotalDays: 30, usedDays: 0, remainingDays,
});
const waiting = {
    ...REQUEST,
    employee: { firstName: "สมชาย", lastName: "รอพิจารณา", nickname: null, position: "เจ้าหน้าที่", departmentId: 1, dept: null },
};
const decided = { ...waiting, id: "leave-2", status: "APPROVED", employee: { ...waiting.employee, lastName: "พิจารณาแล้ว" } };

const PAGES = [
    {
        name: "my leave",
        ui: <EmployeeLeaveDashboard leaveCapabilities={CAPABILITIES} />,
        answer: {
            quotas: [quotaOf("SICK", 21), quotaOf("PERSONAL", 22), quotaOf("VACATION", 23)],
            history: [REQUEST],
            metadata: PAGE,
        },
        firstError: "โหลดข้อมูลวันลาไม่สำเร็จ",
        filterError: "โหลดประวัติการลาไม่สำเร็จ",
        /** What a filter does not touch. */
        kept: "21",
        falseClaims: [/ยังไม่มีประวัติ/, /ไม่พบประวัติ/, /^0$/],
    },
    {
        name: "approvals",
        ui: <ManagerApprovalDashboard leaveCapabilities={CAPABILITIES} hasApprovalRelationship />,
        answer: {
            pending: [waiting], notTakenPending: [], cancellationPending: [], history: [decided],
            metadata: { pending: PAGE, notTakenPending: EMPTY_PAGE, cancellationPending: EMPTY_PAGE, history: PAGE },
        },
        firstError: "โหลดรายการอนุมัติการลาไม่สำเร็จ",
        filterError: "โหลดประวัติการพิจารณาไม่สำเร็จ",
        kept: "สมชาย รอพิจารณา",
        falseClaims: [/ยังไม่มีข้อมูลการพิจารณา/, /ไม่พบประวัติ/, /ไม่มีคำขอ/, /พิจารณาครบแล้ว/],
    },
];

describe.each(PAGES)("a failed load on $name", ({ ui, answer, firstError, filterError, kept, falseClaims }) => {
    let failing: boolean;
    let cache: Cache;

    const show = (): ReactElement => (
        <SWRConfig value={{ ...swrConfig, provider: () => cache }}>{ui}</SWRConfig>
    );
    /** Lets the answer arrive and the deduplication interval pass. */
    const settle = async (): Promise<void> => {
        await act(async () => vi.advanceTimersByTimeAsync(2_100));
    };
    const expectNoFalseClaim = (): void => {
        for (const claim of falseClaims) expect(screen.queryByText(claim)).not.toBeInTheDocument();
    };

    beforeEach(() => {
        vi.useFakeTimers();
        failing = false;
        cache = new Map();
        vi.mocked(apiGet).mockReset().mockImplementation(async () => (
            failing ? { success: false, error: "failed" } : { success: true, data: answer }
        ) as never);
        Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: vi.fn(), configurable: true });
    });

    afterEach(() => {
        vi.useRealTimers();
        Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    });

    it("says so instead of showing an empty page, and loads again on request", async () => {
        failing = true;
        render(show());
        await settle();

        const alert = screen.getByRole("alert");
        expect(alert).toHaveTextContent(firstError);
        expectNoFalseClaim();

        failing = false;
        fireEvent.click(within(alert).getByRole("button", { name: "ลองใหม่" }));
        await settle();
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(screen.getByText(kept)).toBeInTheDocument();
    });

    it("keeps the filters and what they do not touch after a failed filter, so the user can go back", async () => {
        render(show());
        await settle();
        failing = true;
        const statuses = within(screen.getByRole("group", { name: "กรองตามสถานะ", hidden: true }));
        fireEvent.click(statuses.getByRole("button", { name: "ไม่อนุมัติ", hidden: true }));
        await settle();

        expect(screen.getByText(filterError)).toBeInTheDocument();
        expect(screen.queryByText(firstError)).not.toBeInTheDocument();
        expect(screen.getByText(kept)).toBeInTheDocument();
        expectNoFalseClaim();

        fireEvent.click(statuses.getByRole("button", { name: "ทั้งหมด", hidden: true }));
        await settle();
        expect(screen.queryByText(filterError)).not.toBeInTheDocument();
    });

    it("offers the way back from a page that failed", async () => {
        render(show());
        await settle();
        failing = true;
        const next = screen.getAllByRole("button", { name: "ไปยังหน้าถัดไป", hidden: true });
        fireEvent.click(next[next.length - 1]);
        await settle();

        expect(screen.getByText(filterError)).toBeInTheDocument();
        const previous = screen.getAllByRole("button", { name: "ไปยังหน้าก่อนหน้า", hidden: true });
        fireEvent.click(previous[previous.length - 1]);
        await settle();
        expect(screen.queryByText(filterError)).not.toBeInTheDocument();
    });

    it("keeps the list on the screen when only its refresh in the background fails", async () => {
        const first = render(show());
        await settle();
        first.unmount();
        failing = true;
        const url = vi.mocked(apiGet).mock.calls.find(([path]) => path.includes("Page=1") || path.includes("page=1"))?.[0];
        vi.mocked(apiGet).mockClear();

        render(show());
        await settle();

        expect(apiGet).toHaveBeenCalledWith(url);
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(screen.getByText(kept)).toBeInTheDocument();
    });
});
