import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ManagerApprovalDashboard } from "./ManagerApprovalDashboard";
import { useManagerApprovalModel } from "./hooks/useManagerApprovalModel";
import type * as ManagerApprovalModel from "./hooks/useManagerApprovalModel";

vi.mock("./hooks/useManagerApprovalModel", async (importOriginal) => ({
    ...await importOriginal<typeof ManagerApprovalModel>(),
    useManagerApprovalModel: vi.fn(),
}));

function createMetadata() {
    return {
        currentPage: 1,
        totalPages: 0,
        totalItems: 0,
        itemsPerPage: 10,
        availableYears: [2026],
    };
}

function createModel(overrides: Record<string, unknown> = {}) {
    return {
        canReadAssignedApprovals: true,
        canApproveAssignedRequests: true,
        canConfirmAssignedNotTaken: true,
        canDecideAssignedCancellations: true,
        hasApprovalRelationship: true,
        canShowApprovalSurface: true,
        pending: [],
        notTakenPending: [],
        history: [],
        cancellationPending: [],
        metadata: {
            pending: createMetadata(),
            notTakenPending: createMetadata(),
            history: createMetadata(),
            cancellationPending: createMetadata(),
        },
        isLoading: false,
        isRefreshing: false,
        isFailed: false,
        failedGroups: { pending: false, notTakenPending: false, cancellationPending: false, history: false },
        retry: vi.fn(),
        isProcessing: false,
        setPendingPage: vi.fn(),
        setNotTakenPage: vi.fn(),
        setHistoryPage: vi.fn(),
        setCancellationPage: vi.fn(),
        historyQuery: "",
        historyLeaveType: "",
        historyStatus: "",
        historyYear: "",
        historyFilters: {},
        hasHistoryFilters: false,
        setHistoryQuery: vi.fn(),
        setHistoryLeaveType: vi.fn(),
        setHistoryStatus: vi.fn(),
        setHistoryYear: vi.fn(),
        resetHistoryFilters: vi.fn(),
        approveLeave: vi.fn(async () => true),
        confirmNotTaken: vi.fn(),
        confirmCancellation: vi.fn(),
        rejectCancellation: vi.fn(),
        rejectLeave: vi.fn(async () => true),
        ...overrides,
    } as ReturnType<typeof useManagerApprovalModel>;
}

describe("ManagerApprovalDashboard history filters", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useManagerApprovalModel).mockReturnValue(createModel());
    });

    it("renders filters only in the decision history section", () => {
        render(<ManagerApprovalDashboard />);

        expect(screen.getByRole("group", { name: "ตัวกรองประวัติการลา" })).toBeInTheDocument();
        expect(screen.getByRole("searchbox", { name: "ค้นหาชื่อพนักงานในประวัติการพิจารณา" })).toBeInTheDocument();
        expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "ค้นหาและกรอง" }));
        expect(screen.getAllByRole("combobox")).toHaveLength(3);
        expect(screen.getByRole("heading", { name: "รายการรอพิจารณา" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "ประวัติการพิจารณา" })).toBeInTheDocument();
    });
});
