import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ManagerApprovalDashboard } from "./ManagerApprovalDashboard";
import { useManagerApprovalModel } from "./hooks/useManagerApprovalModel";
import type { PendingLeave } from "./hooks/useLeaveApprovals";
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

const request: PendingLeave = {
    id: "leave", employeeId: 1, leaveType: "SICK", startDate: "2099-01-05", endDate: "2099-01-05", period: "FULL_DAY",
    durationDays: 1, reason: "เหตุผลที่ลา", emergencyReason: null, specialReason: null, overQuotaDays: 0,
    status: "PENDING", cancellationReason: null, cancellationRequestedAt: null, cancellationConfirmedAt: null,
    cancellationConfirmedById: null, notTakenReason: null, notTakenRequestedAt: null, notTakenConfirmedAt: null,
    createdAt: "2099-01-01", attachments: [],
    employee: { firstName: "มาลี", lastName: "ศรีสุข", nickname: null, position: "เจ้าหน้าที่", departmentId: 1, dept: null },
};

function openView(name: string | RegExp): void {
    fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0, ctrlKey: false });
}

function groupOf(title: RegExp): HTMLElement {
    const group = screen.getByRole("heading", { level: 2, name: title }).parentElement;
    if (!group) throw new Error("missing group");
    return group;
}

describe("ManagerApprovalDashboard waiting requests", () => {
    beforeEach(() => vi.clearAllMocks());

    const pageOf = (totalItems: number) => ({ ...createMetadata(), totalItems, totalPages: Math.ceil(totalItems / 10) });

    it("opens on them and counts every page of the three groups", () => {
        vi.mocked(useManagerApprovalModel).mockReturnValue(createModel({
            pending: [request], cancellationPending: [request], notTakenPending: [request],
            metadata: {
                pending: pageOf(21), cancellationPending: pageOf(1), notTakenPending: pageOf(2), history: pageOf(50),
            },
        }));
        render(<ManagerApprovalDashboard />);

        expect(screen.getByRole("tab", { name: "รอพิจารณา 24" })).toHaveAttribute("aria-selected", "true");
        expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
            "คำขอลา 21 รายการ", "ขอยกเลิกวันลาที่อนุมัติแล้ว 1 รายการ", "แจ้งว่าไม่ได้ใช้วันลา 2 รายการ",
        ]);
        expect(screen.queryByText("พิจารณาครบแล้ว")).not.toBeInTheDocument();
    });

    it("hides a group without requests", () => {
        vi.mocked(useManagerApprovalModel).mockReturnValue(createModel({
            notTakenPending: [request],
            metadata: {
                pending: createMetadata(), cancellationPending: createMetadata(), notTakenPending: pageOf(1), history: createMetadata(),
            },
        }));
        render(<ManagerApprovalDashboard />);
        expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
            "แจ้งว่าไม่ได้ใช้วันลา 1 รายการ",
        ]);
    });

    it("says once that everything is decided", () => {
        vi.mocked(useManagerApprovalModel).mockReturnValue(createModel());
        render(<ManagerApprovalDashboard />);
        expect(screen.getAllByText("พิจารณาครบแล้ว")).toHaveLength(1);
        expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
        expect(screen.getByRole("tab", { name: "รอพิจารณา" })).toBeInTheDocument();
    });

    it.each([
        [/^คำขอลา/, "setPendingPage", "pending"],
        [/^ขอยกเลิก/, "setCancellationPage", "cancellationPending"],
        [/^แจ้งว่า/, "setNotTakenPage", "notTakenPending"],
    ] as const)("pages and scrolls only the group %s", (title, setter, group) => {
        const scrollIntoView = vi.fn<() => void>();
        Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: scrollIntoView, configurable: true });
        const setPage = vi.fn();
        vi.mocked(useManagerApprovalModel).mockReturnValue(createModel({
            [group]: [request],
            [setter]: setPage,
            metadata: {
                pending: pageOf(21), cancellationPending: pageOf(21), notTakenPending: pageOf(21), history: createMetadata(),
            },
        }));
        render(<ManagerApprovalDashboard />);

        fireEvent.click(within(groupOf(title)).getByRole("button", { name: "ไปยังหน้าถัดไป" }));

        expect(setPage).toHaveBeenCalledExactlyOnceWith(2);
        expect(scrollIntoView.mock.contexts).toEqual([groupOf(title)]);
        Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    });

    it.each([
        ["with a reason", "เลื่อนการเดินทาง", "เหตุผลที่ขอยกเลิก: เลื่อนการเดินทาง"],
        ["without a reason", null, "ไม่ได้ระบุเหตุผลที่ขอยกเลิก"],
    ])("shows the reason of the request that waits, for a cancellation %s", (_case, cancellationReason, expected) => {
        vi.mocked(useManagerApprovalModel).mockReturnValue(createModel({
            pending: [request],
            cancellationPending: [{ ...request, cancellationReason }],
            notTakenPending: [{ ...request, notTakenReason: "มาทำงานตามปกติ" }],
            metadata: {
                pending: pageOf(1), cancellationPending: pageOf(1), notTakenPending: pageOf(1), history: createMetadata(),
            },
        }));
        render(<ManagerApprovalDashboard />);

        expect(within(groupOf(/^คำขอลา/)).getByText("เหตุผลที่ลา")).toBeInTheDocument();
        expect(within(groupOf(/^ขอยกเลิก/)).getByText(expected)).toBeInTheDocument();
        expect(within(groupOf(/^แจ้งว่า/)).getByText("มาทำงานตามปกติ")).toBeInTheDocument();
        expect(screen.getAllByText("เหตุผลที่ลา")).toHaveLength(1);
    });

    it("keeps a cancellation of a started leave impossible to confirm, and says why", () => {
        vi.mocked(useManagerApprovalModel).mockReturnValue(createModel({
            cancellationPending: [{ ...request, startDate: "2020-01-06", endDate: "2020-01-06" }],
            metadata: {
                pending: createMetadata(), cancellationPending: pageOf(1), notTakenPending: createMetadata(), history: createMetadata(),
            },
        }));
        render(<ManagerApprovalDashboard />);
        expect(screen.getByText("วันลาเริ่มแล้ว ไม่สามารถยืนยันการยกเลิกและคืนโควต้าได้")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "ยืนยันยกเลิก" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "คงวันลาเดิม" })).toBeEnabled();
        expect(screen.queryByText(/ถ้ายืนยัน/)).not.toBeInTheDocument();
    });

    it("shows no decision without its capability", () => {
        vi.mocked(useManagerApprovalModel).mockReturnValue(createModel({
            canApproveAssignedRequests: false, canDecideAssignedCancellations: false, canConfirmAssignedNotTaken: false,
            pending: [request], cancellationPending: [request], notTakenPending: [request],
            metadata: {
                pending: pageOf(1), cancellationPending: pageOf(1), notTakenPending: pageOf(1), history: createMetadata(),
            },
        }));
        render(<ManagerApprovalDashboard />);
        expect(screen.getAllByText("มาลี ศรีสุข")).toHaveLength(3);
        expect(screen.queryByRole("button")).not.toBeInTheDocument();
    });
});

describe("ManagerApprovalDashboard history filters", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useManagerApprovalModel).mockReturnValue(createModel());
    });

    it("renders filters only in the decision history section", () => {
        render(<ManagerApprovalDashboard />);
        expect(screen.queryByRole("group", { name: "ตัวกรองประวัติการลา" })).not.toBeInTheDocument();
        openView("ประวัติการพิจารณา");

        expect(screen.getByRole("group", { name: "ตัวกรองประวัติการลา" })).toBeInTheDocument();
        expect(screen.getByRole("searchbox", { name: "ค้นหาชื่อพนักงานในประวัติการพิจารณา" })).toBeInTheDocument();
        expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "ค้นหาและกรอง" }));
        expect(screen.getAllByRole("combobox")).toHaveLength(3);
        expect(screen.getByRole("heading", { name: "ประวัติการพิจารณา" })).toBeInTheDocument();
    });
});
