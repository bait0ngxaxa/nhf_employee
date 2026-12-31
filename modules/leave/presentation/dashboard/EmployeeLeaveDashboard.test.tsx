import { render, screen, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import type { ReactNode } from "react";

import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";

import type { EmployeeLeaveDashboardModel } from "./hooks/useEmployeeLeaveDashboardModel";
import { useEmployeeLeaveDashboardModel } from "./hooks/useEmployeeLeaveDashboardModel";
import type { LeaveRequest } from "./hooks/useLeaveProfile";

vi.mock("./hooks/useEmployeeLeaveDashboardModel", () => ({
    useEmployeeLeaveDashboardModel: vi.fn(),
}));

vi.mock("./LeaveRequestForm", () => ({
    LeaveRequestForm: ({ open }: { open: boolean }) => (
        <output data-testid="leave-request-form">{String(open)}</output>
    ),
}));

vi.mock("./components/LeaveQuotaCards", () => ({
    LeaveQuotaCards: () => <div data-testid="leave-quotas" />,
}));

vi.mock("./components/LeaveHistoryFilters", () => ({
    LeaveHistoryFilters: ({ heading }: { heading?: ReactNode }) => (
        <div data-testid="leave-history-filters">{heading}</div>
    ),
}));

vi.mock("./components/EmployeeLeaveHistoryList", () => ({
    EmployeeLeaveHistoryList: ({
        history,
        metadata,
        onCancelRequest,
        onNotTakenRequest,
        onPageChange,
    }: {
        history: LeaveRequest[];
        metadata?: { currentPage: number };
        onCancelRequest: (request: LeaveRequest) => void;
        onNotTakenRequest: (leaveId: string) => void;
        onPageChange: (page: number) => void;
    }) => (
        <div>
            {metadata ? (
                <>
                    <output data-testid="history-page">{metadata.currentPage}</output>
                    <button type="button" onClick={() => onPageChange(metadata.currentPage + 1)}>
                        ไปยังหน้าถัดไป
                    </button>
                </>
            ) : null}
            <button
                type="button"
                onClick={() => {
                    const request = history[0];
                    if (request) onCancelRequest(request);
                }}
            >
                เปิดยกเลิกคำขอลา
            </button>
            <button
                type="button"
                onClick={() => {
                    const request = history[1];
                    if (request) onNotTakenRequest(request.id);
                }}
            >
                เปิดไม่ได้ใช้วันลา
            </button>
        </div>
    ),
}));

vi.mock("./components/CancelLeaveDialog", () => ({
    CancelLeaveDialog: ({ open }: { open: boolean }) => (
        <output data-testid="cancel-dialog">{String(open)}</output>
    ),
}));

vi.mock("./components/NotTakenRequestDialog", () => ({
    NotTakenRequestDialog: ({ open }: { open: boolean }) => (
        <output data-testid="not-taken-dialog">{String(open)}</output>
    ),
}));

import { EmployeeLeaveDashboard } from "./EmployeeLeaveDashboard";

const requestHistory: LeaveRequest[] = [
    {
        id: "pending-leave",
        employeeId: 10,
        leaveType: "SICK",
        startDate: "2030-01-01T00:00:00.000Z",
        endDate: "2030-01-01T00:00:00.000Z",
        period: "FULL_DAY",
        durationDays: 1,
        reason: "ลาป่วย",
        emergencyReason: null,
        specialReason: null,
        overQuotaDays: 0,
        status: "PENDING",
        approverId: 20,
        approvedAt: null,
        rejectReason: null,
        notTakenReason: null,
        notTakenRequestedAt: null,
        notTakenConfirmedAt: null,
        notTakenConfirmedById: null,
        cancellationReason: null,
        cancellationRequestedAt: null,
        cancellationConfirmedAt: null,
        cancellationConfirmedById: null,
        attachments: [],
        createdAt: "2029-12-01T00:00:00.000Z",
        updatedAt: "2029-12-01T00:00:00.000Z",
    },
    {
        id: "approved-leave",
        employeeId: 10,
        leaveType: "VACATION",
        startDate: "2020-01-01T00:00:00.000Z",
        endDate: "2020-01-03T00:00:00.000Z",
        period: "FULL_DAY",
        durationDays: 3,
        reason: "พักผ่อน",
        emergencyReason: null,
        specialReason: null,
        overQuotaDays: 0,
        status: "APPROVED",
        approverId: 20,
        approvedAt: "2029-12-02T00:00:00.000Z",
        rejectReason: null,
        notTakenReason: null,
        notTakenRequestedAt: null,
        notTakenConfirmedAt: null,
        notTakenConfirmedById: null,
        cancellationReason: null,
        cancellationRequestedAt: null,
        cancellationConfirmedAt: null,
        cancellationConfirmedById: null,
        attachments: [],
        createdAt: "2029-12-01T00:00:00.000Z",
        updatedAt: "2029-12-01T00:00:00.000Z",
    },
];

const baseModel: EmployeeLeaveDashboardModel = {
    canReadOwnRequests: true,
    canCreateOwnRequests: false,
    canCancelOwnRequests: false,
    canRequestOwnNotTaken: false,
    isLoading: false,
    isRefreshing: false,
    isFailed: false,
    hasAnswer: true,
    retry: vi.fn(),
    quotas: [],
    history: requestHistory,
    metadata: undefined,
    page: 1,
    isSubmitting: false,
    historyQuery: "",
    historyLeaveType: "",
    historyStatus: "",
    historyYear: "",
    historyFilters: {},
    hasHistoryFilters: false,
    sickQuota: {
        totalDays: 0,
        carryBalanceDays: 0,
        carryCreditDays: 0,
        effectiveTotalDays: 0,
        usedDays: 0,
        remainingDays: 0,
    },
    personalQuota: {
        totalDays: 0,
        carryBalanceDays: 0,
        carryCreditDays: 0,
        effectiveTotalDays: 0,
        usedDays: 0,
        remainingDays: 0,
    },
    vacationQuota: {
        totalDays: 0,
        carryBalanceDays: 0,
        carryCreditDays: 0,
        effectiveTotalDays: 0,
        usedDays: 0,
        remainingDays: 0,
    },
    setPage: vi.fn(),
    setHistoryQuery: vi.fn(),
    setHistoryLeaveType: vi.fn(),
    setHistoryStatus: vi.fn(),
    setHistoryYear: vi.fn(),
    resetHistoryFilters: vi.fn(),
    onRequestSuccess: vi.fn(async () => undefined),
    confirmCancelLeave: vi.fn(async () => undefined),
    confirmNotTakenRequest: vi.fn(async () => undefined),
};

function modelWith(overrides: Partial<EmployeeLeaveDashboardModel>): EmployeeLeaveDashboardModel {
    return { ...baseModel, ...overrides };
}

describe("EmployeeLeaveDashboard capability-owned workflows", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(modelWith({}));
    });

    it("destroys and recreates the request form session across capability loss", () => {
        const { rerender } = render(<EmployeeLeaveDashboard />);

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(
            modelWith({ canCreateOwnRequests: true }),
        );
        rerender(<EmployeeLeaveDashboard />);
        fireEvent.click(screen.getByRole("button", { name: "ยื่นคำขอลา" }));
        expect(screen.getByTestId("leave-request-form")).toHaveTextContent("true");

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(modelWith({}));
        rerender(<EmployeeLeaveDashboard />);
        expect(screen.queryByTestId("leave-request-form")).not.toBeInTheDocument();

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(
            modelWith({ canCreateOwnRequests: true }),
        );
        rerender(<EmployeeLeaveDashboard />);
        expect(screen.getByTestId("leave-request-form")).toHaveTextContent("false");
    });

    it("destroys the cancel session without affecting the not-taken capability", () => {
        const { rerender } = render(<EmployeeLeaveDashboard />);

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(
            modelWith({ canCancelOwnRequests: true }),
        );
        rerender(<EmployeeLeaveDashboard />);
        fireEvent.click(screen.getByRole("button", { name: "เปิดยกเลิกคำขอลา" }));
        expect(screen.getByTestId("cancel-dialog")).toHaveTextContent("true");

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(modelWith({}));
        rerender(<EmployeeLeaveDashboard />);
        expect(screen.getByTestId("cancel-dialog")).toHaveTextContent("false");

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(
            modelWith({ canCancelOwnRequests: true }),
        );
        rerender(<EmployeeLeaveDashboard />);
        expect(screen.getByTestId("cancel-dialog")).toHaveTextContent("false");
    });

    it("destroys the not-taken session without affecting the cancel capability", () => {
        const { rerender } = render(<EmployeeLeaveDashboard />);

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(
            modelWith({ canRequestOwnNotTaken: true }),
        );
        rerender(<EmployeeLeaveDashboard />);
        fireEvent.click(screen.getByRole("button", { name: "เปิดไม่ได้ใช้วันลา" }));
        expect(screen.getByTestId("not-taken-dialog")).toHaveTextContent("true");

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(modelWith({}));
        rerender(<EmployeeLeaveDashboard />);
        expect(screen.getByTestId("not-taken-dialog")).toHaveTextContent("false");

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(
            modelWith({ canRequestOwnNotTaken: true }),
        );
        rerender(<EmployeeLeaveDashboard />);
        expect(screen.getByTestId("not-taken-dialog")).toHaveTextContent("false");
    });

    it("keeps each leave action session alive when the other capability changes", () => {
        const { rerender } = render(<EmployeeLeaveDashboard />);

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(
            modelWith({
                canCancelOwnRequests: true,
                canRequestOwnNotTaken: true,
            }),
        );
        rerender(<EmployeeLeaveDashboard />);
        fireEvent.click(screen.getByRole("button", { name: "เปิดยกเลิกคำขอลา" }));
        fireEvent.click(screen.getByRole("button", { name: "เปิดไม่ได้ใช้วันลา" }));
        expect(screen.getByTestId("cancel-dialog")).toHaveTextContent("true");
        expect(screen.getByTestId("not-taken-dialog")).toHaveTextContent("true");

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(
            modelWith({ canRequestOwnNotTaken: true }),
        );
        rerender(<EmployeeLeaveDashboard />);
        expect(screen.getByTestId("cancel-dialog")).toHaveTextContent("false");
        expect(screen.getByTestId("not-taken-dialog")).toHaveTextContent("true");

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(
            modelWith({ canCancelOwnRequests: true }),
        );
        rerender(<EmployeeLeaveDashboard />);
        expect(screen.getByTestId("cancel-dialog")).toHaveTextContent("false");
        expect(screen.getByTestId("not-taken-dialog")).toHaveTextContent("false");
    });
});

it("names the quota year of the rows, not of the browser clock", () => {
    vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(modelWith({
        quotas: [{
            id: "quota", employeeId: 10, year: 2027, leaveType: "SICK", totalDays: 30, carryBalanceDays: 0,
            carryCreditDays: 0, effectiveTotalDays: 30, usedDays: 0, remainingDays: 30,
        }],
    }));
    render(<EmployeeLeaveDashboard />);

    expect(screen.getByRole("heading", { name: "วันลาคงเหลือ ปี 2570" })).toBeInTheDocument();
});

describe("EmployeeLeaveDashboard history pagination scroll", () => {
    let scrollIntoView: Mock<(arg?: boolean | ScrollIntoViewOptions) => void>;

    function historyModel(currentPage: number, setPage = vi.fn()): EmployeeLeaveDashboardModel {
        return modelWith({
            history: requestHistory,
            metadata: { currentPage, totalPages: 3, totalItems: 30, itemsPerPage: 10, availableYears: [] },
            page: currentPage,
            setPage,
        });
    }

    function getHistorySection(): HTMLElement {
        return screen.getByRole("region", { name: "ประวัติการลา" });
    }

    beforeEach(() => {
        vi.clearAllMocks();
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

    it("changes page and scrolls the history section from the list's pagination", () => {
        const setPage = vi.fn();
        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(historyModel(1, setPage));
        render(<EmployeeLeaveDashboard />);
        const section = getHistorySection();
        expect(section).toHaveClass(...DASHBOARD_SCROLL_ANCHOR_CLASS.split(" "));

        fireEvent.click(screen.getByRole("button", { name: "ไปยังหน้าถัดไป" }));

        expect(setPage).toHaveBeenCalledWith(2);
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(section);
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    });

    it("does not scroll when the page changes without a pagination action", () => {
        const setPage = vi.fn();
        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(historyModel(1, setPage));
        const { rerender } = render(<EmployeeLeaveDashboard />);

        vi.mocked(useEmployeeLeaveDashboardModel).mockReturnValue(historyModel(2, setPage));
        rerender(<EmployeeLeaveDashboard />);

        expect(screen.getByTestId("history-page")).toHaveTextContent("2");
        expect(setPage).not.toHaveBeenCalled();
        expect(scrollIntoView).not.toHaveBeenCalled();
    });
});
