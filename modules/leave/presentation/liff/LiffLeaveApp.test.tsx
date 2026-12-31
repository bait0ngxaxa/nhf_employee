import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaveHistoryFilters } from "../../application/queries/history-filters";
import type { LeavePresentationCapabilities } from "../../application/types";
import type { ApproverLeaveAction, EmployeeLeaveAction, LiffLeaveRequestDetail as LiffLeaveRequestDetailData } from "../types";
import type * as LineClient from "@/modules/line/client";
import type * as LiffApi from "./api";

const mocks = vi.hoisted(() => {
    return {
    search: "",
    fetchHome: vi.fn(),
    fetchProfile: vi.fn(),
    fetchApprovals: vi.fn(),
    fetchRequest: vi.fn(),
    cancelLeave: vi.fn(),
    confirmNotTaken: vi.fn(),
    decideCancellation: vi.fn(),
    requestNotTaken: vi.fn(),
        submitDecision: vi.fn(),

    };
});

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(mocks.search),
}));

vi.mock("./api", () => ({
    fetchLiffLeaveProfile: mocks.fetchProfile,
    fetchLiffLeaveApprovals: mocks.fetchApprovals,
    fetchLiffLeaveRequest: mocks.fetchRequest,
    cancelLiffLeave: mocks.cancelLeave,
    confirmLiffLeaveNotTaken: mocks.confirmNotTaken,
    decideLiffLeaveCancellation: mocks.decideCancellation,
    requestLiffLeaveNotTaken: mocks.requestNotTaken,
    submitLiffLeaveDecision: mocks.submitDecision,
}));

vi.mock("@/modules/line/client", async (importOriginal) => ({
    ...await importOriginal<typeof LineClient>(),
    fetchLiffHome: mocks.fetchHome,
}));

vi.mock("./LiffLeaveOverview", () => ({
    LiffLeaveOverview: ({
        onCreateRequest,
        canCreateRequests = true,
    }: {
        onCreateRequest: () => void;
        canCreateRequests?: boolean;
    }) => (
        <section>
            <h1>Leave</h1>
            {canCreateRequests ? (
                <button type="button" onClick={onCreateRequest}>ยื่นลา</button>
            ) : null}
            <p>สิทธิ์วันลาของฉัน</p>
        </section>
    ),
}));
vi.mock("./LiffLeaveHistory", () => ({
    LiffLeaveHistory: ({
        profile,
        onApplyFilters,
        onPageChange,
        onOpenDetail,
        openingRequestId,
    }: {
        openingRequestId?: string | null;
        profile: { history: Array<{ id: string }> };
        onApplyFilters: (filters: LeaveHistoryFilters) => void;
        onPageChange: (page: number) => void;
        onOpenDetail: (requestId: string) => void;
    }) => (
        <section>
            คำขอลาของฉัน
            <output data-testid="history-opening">{openingRequestId ?? "none"}</output>
            <span data-testid="history-current">
                {profile.history[0]?.id ?? "none"}
            </span>
            <button
                type="button"
                data-testid="history-filter-old"
                onClick={() => onApplyFilters({ query: "old" })}
            >
                filter-old
            </button>
            <button
                type="button"
                data-testid="history-filter-new"
                onClick={() => onApplyFilters({ query: "new" })}
            >
                filter-new
            </button>
            <button
                type="button"
                data-testid="history-page-two"
                onClick={() => onPageChange(2)}
            >
                page-two
            </button>
            <button
                type="button"
                data-testid="history-detail-a"
                onClick={() => onOpenDetail("leave-a")}
            >
                detail-a
            </button>
            <button
                type="button"
                data-testid="history-detail-b"
                onClick={() => onOpenDetail("leave-b")}
            >
                detail-b
            </button>
        </section>
    ),
}));
vi.mock("./LiffLeaveApprovals", async (importOriginal) => ({
    ...await importOriginal<typeof LiffLeaveApprovalsModule>(),
    LiffLeaveApprovals: ({
        approvals,
        openingRequestId,
        onOpenDetail,
        onPageChange,
    }: {
        openingRequestId: string | null;
        onOpenDetail: (requestId: string) => void;
        approvals: {
            metadata: { pending: { currentPage: number } };
        };
        onPageChange: (
            category: "pending" | "notTakenPending" | "cancellationPending",
            page: number,
        ) => void;
    }) => (
        <section>
            <output data-testid="approval-opening">{openingRequestId ?? "none"}</output>
            <button type="button" data-testid="approval-detail-a" onClick={() => onOpenDetail("leave-a")}>
                approval-detail-a
            </button>
            <span data-testid="approval-current-page">
                {approvals.metadata.pending.currentPage}
            </span>
            <button
                type="button"
                data-testid="approval-page-two"
                onClick={() => onPageChange("pending", 2)}
            >
                approval-page-two
            </button>
            <button
                type="button"
                data-testid="approval-page-three"
                onClick={() => onPageChange("pending", 3)}
            >
                approval-page-three
            </button>
        </section>
    ),
}));
vi.mock("./LiffLeaveRequestForm", () => ({
    LiffLeaveRequestForm: ({ open }: { open: boolean }) => open
        ? <div>แบบฟอร์มยื่นลา</div>
        : null,
}));
vi.mock("./LiffLeaveRequestDetail", () => ({
    LiffLeaveRequestDetail: ({
        detail,
        actionIntent,
        onOpenChange,
        onAction,
        canUseAction = () => true,
    }: {
        detail: LiffLeaveRequestDetailData | null;
        actionIntent: string | null;
        onOpenChange: (open: boolean) => void;
        onAction: (
            action: ApproverLeaveAction | EmployeeLeaveAction,
            detail: LiffLeaveRequestDetailData,
        ) => void;
        canUseAction?: (action: ApproverLeaveAction | EmployeeLeaveAction) => boolean;
    }) => detail
        ? (
            <div>
                รายละเอียด {detail.id} intent {actionIntent ?? "none"}
                {detail.availableActions?.filter(canUseAction).map((action) => (
                    <button
                        key={action}
                        type="button"
                        data-testid={`detail-${action.toLowerCase()}`}
                        onClick={() => onAction(action, detail)}
                    >
                        detail-{action.toLowerCase()}
                    </button>
                ))}
                <button
                    type="button"
                    data-testid="close-detail"
                    onClick={() => onOpenChange(false)}
                >
                    close-detail
                </button>
            </div>
        )
        : null,
}));
vi.mock("./LiffLeaveDecisionSheet", () => ({
    LiffLeaveDecisionSheet: ({
        intent,
        onConfirm,
        onOpenChange,
        error,
    }: {
        intent: LiffLeaveMutationIntent | null;
        onConfirm: (reason: string | undefined) => void | Promise<void>;
        onOpenChange: (open: boolean) => void;
        error: string | null;
    }) => intent
        ? (
            <div>
                {error ? <div role="alert">{error}</div> : null}
                <output data-testid="decision-intent">
                    {[intent.action, intent.employeeName, intent.title, intent.summary, ...(intent.warnings ?? [])].join(" | ")}
                </output>
                <button type="button" onClick={() => void onConfirm(undefined)}>
                    ยืนยันการทดสอบ
                </button>
                <button type="button" onClick={() => onOpenChange(false)}>
                    ปิดการทดสอบ
                </button>
            </div>
        )
        : null,
}));

import { VACATION_APPROVAL_NOTICE } from "../../domain/vacation-approval-notice";
import type * as LiffLeaveApprovalsModule from "./LiffLeaveApprovals";
import type { LiffLeaveMutationIntent } from "./LiffLeaveDecisionSheet";
import { LiffLeaveApp } from "./LiffLeaveApp";
import { LiffApiError } from "@/modules/line/client";

const PROFILE = {
    quotas: [],
    history: [],
    metadata: {
        currentPage: 1,
        totalPages: 0,
        totalItems: 0,
        itemsPerPage: 10,
        availableYears: [],
    },
};

const LEAVE_CAPABILITIES: LeavePresentationCapabilities = {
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

function leaveHome(
    name: string,
    leaveCapabilities: LeavePresentationCapabilities = LEAVE_CAPABILITIES,
    canApproveLeave = false,
) {
    return {
        workforce: { userId: 1, employeeId: 1, name },
        modules: {},
        capabilities: { canApproveLeave, leaveCapabilities },
    };
}

function approvals(hasActionableWork: boolean) {
    return {
        pending: [],
        notTakenPending: [],
        cancellationPending: [],
        metadata: {
            pending: { currentPage: 1, totalPages: 0, totalItems: 0, itemsPerPage: 10 },
            notTakenPending: { currentPage: 1, totalPages: 0, totalItems: 0, itemsPerPage: 10 },
            cancellationPending: { currentPage: 1, totalPages: 0, totalItems: 0, itemsPerPage: 10 },
        },
        hasActionableWork,
    };
}

function deferred<T>(): {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (reason?: unknown) => void;
} {
    let resolvePromise: (value: T) => void = () => undefined;
    let rejectPromise: (reason?: unknown) => void = () => undefined;
    const promise = new Promise<T>((resolve, reject) => {
        resolvePromise = resolve;
        rejectPromise = reject;
    });
    return { promise, resolve: resolvePromise, reject: rejectPromise };
}

describe("LIFF Leave app orchestration", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.search = "";
        mocks.fetchHome.mockResolvedValue({
            workforce: { userId: 1, employeeId: 1, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: {
                canApproveLeave: false,
                leaveCapabilities: LEAVE_CAPABILITIES,
            },
        });
        mocks.fetchProfile.mockResolvedValue(PROFILE);
        mocks.fetchApprovals.mockResolvedValue(approvals(false));
    });

    it("keeps initial loading and preserves home, profile, ready, approval order", async () => {
        const homeRequest = deferred<ReturnType<typeof leaveHome>>();
        const profileRequest = deferred<typeof PROFILE>();
        mocks.fetchHome.mockReturnValueOnce(homeRequest.promise);
        mocks.fetchProfile.mockReturnValueOnce(profileRequest.promise);
        mocks.fetchApprovals.mockResolvedValueOnce(approvals(true));

        render(<LiffLeaveApp />);

        expect(screen.getByText("กำลังโหลดข้อมูล Leave…")).toBeInTheDocument();
        expect(mocks.fetchProfile).not.toHaveBeenCalled();
        expect(mocks.fetchApprovals).not.toHaveBeenCalled();

        await act(async () => {
            homeRequest.resolve(leaveHome("หัวหน้า ทดสอบ", LEAVE_CAPABILITIES, true));
        });
        await waitFor(() => expect(mocks.fetchProfile).toHaveBeenCalledWith({ page: 1 }));
        expect(mocks.fetchApprovals).not.toHaveBeenCalled();

        await act(async () => {
            profileRequest.resolve(PROFILE);
        });
        expect(await screen.findByRole("heading", { name: "Leave" })).toBeInTheDocument();
        await waitFor(() => expect(mocks.fetchApprovals).toHaveBeenCalledWith({
            pendingPage: 1,
            notTakenPage: 1,
            cancellationPage: 1,
        }));
        expect(mocks.fetchHome.mock.invocationCallOrder[0]).toBeLessThan(
            mocks.fetchProfile.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER,
        );
        expect(mocks.fetchProfile.mock.invocationCallOrder[0]).toBeLessThan(
            mocks.fetchApprovals.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER,
        );
    });

    it("keeps the newer StrictMode bootstrap authoritative when an older home response resolves late", async () => {
        const olderHome = deferred<ReturnType<typeof leaveHome>>();
        const newerHome = deferred<ReturnType<typeof leaveHome>>();
        mocks.fetchHome
            .mockReturnValueOnce(olderHome.promise)
            .mockReturnValueOnce(newerHome.promise);

        render(
            <StrictMode>
                <LiffLeaveApp />
            </StrictMode>,
        );
        await waitFor(() => expect(mocks.fetchHome).toHaveBeenCalledTimes(2));

        await act(async () => {
            newerHome.resolve(leaveHome("บัญชีปัจจุบัน", {
                ...LEAVE_CAPABILITIES,
                canReadOwnRequests: false,
                canReadAssignedApprovals: false,
                canCreateOwnRequests: false,
            }));
        });
        expect(await screen.findByText("บัญชีนี้เปิดหน้าวันลานี้ไม่ได้"))
            .toBeInTheDocument();

        await act(async () => {
            olderHome.resolve(leaveHome("บัญชีเก่า"));
        });

        expect(screen.getByText("บัญชีนี้เปิดหน้าวันลานี้ไม่ได้"))
            .toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "ยื่นลา" })).not.toBeInTheDocument();
        expect(mocks.fetchProfile).not.toHaveBeenCalled();
    });

    it("retries through an explicit loading transition and restores the ready experience", async () => {
        const retryHome = deferred<ReturnType<typeof leaveHome>>();
        mocks.fetchHome
            .mockRejectedValueOnce(new Error("bootstrap failed"))
            .mockReturnValueOnce(retryHome.promise);

        render(<LiffLeaveApp />);
        fireEvent.click(await screen.findByRole("button", { name: "ลองใหม่" }));
        expect(screen.getByText("กำลังโหลดข้อมูล Leave…")).toBeInTheDocument();
        expect(screen.queryByRole("heading", { name: "เปิด Leave ไม่สำเร็จ" })).not.toBeInTheDocument();

        await act(async () => {
            retryHome.resolve(leaveHome("พนักงาน ทดสอบ"));
        });
        expect(await screen.findByRole("heading", { name: "Leave" })).toBeInTheDocument();
    });

    it("waits for a retried bootstrap before opening its valid deep link exactly once", async () => {
        const retryHome = deferred<ReturnType<typeof leaveHome>>();
        mocks.search = "requestId=leave_retry&action=approve";
        mocks.fetchHome
            .mockRejectedValueOnce(new Error("bootstrap failed"))
            .mockReturnValueOnce(retryHome.promise);
        mocks.fetchRequest.mockResolvedValue({
            id: "leave_retry",
            viewerRole: "APPROVER",
            availableActions: ["APPROVE", "REJECT"],
        });

        const view = render(<LiffLeaveApp />);
        fireEvent.click(await screen.findByRole("button", { name: "ลองใหม่" }));

        expect(screen.getByText("กำลังโหลดข้อมูล Leave…")).toBeInTheDocument();
        expect(mocks.fetchRequest).not.toHaveBeenCalled();
        await act(async () => {
            retryHome.resolve(leaveHome("หัวหน้า ทดสอบ"));
        });

        expect(await screen.findByText("รายละเอียด leave_retry intent approve"))
            .toBeInTheDocument();
        view.rerender(<LiffLeaveApp />);
        await waitFor(() => expect(mocks.fetchRequest).toHaveBeenCalledTimes(1));
    });

    it("ignores a bootstrap result that arrives after unmount", async () => {
        const request = deferred<ReturnType<typeof leaveHome>>();
        mocks.fetchHome.mockReturnValueOnce(request.promise);

        const view = render(<LiffLeaveApp />);
        expect(screen.getByText("กำลังโหลดข้อมูล Leave…")).toBeInTheDocument();
        view.unmount();

        await act(async () => {
            request.resolve(leaveHome("พนักงาน ทดสอบ"));
        });

        expect(screen.queryByRole("main")).not.toBeInTheDocument();
        expect(mocks.fetchProfile).not.toHaveBeenCalled();
    });

    it("shows the employee experience and hides an empty approver tab", async () => {
        render(<LiffLeaveApp />);

        expect(await screen.findByRole("heading", { name: "Leave" })).toBeInTheDocument();
        expect(screen.getByText("สิทธิ์วันลาของฉัน")).toBeInTheDocument();
        expect(screen.getByText("คำขอลาของฉัน")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "ยื่นลา" })).toBeInTheDocument();
        expect(screen.queryByRole("tab", { name: /รอพิจารณา/ })).not.toBeInTheDocument();
        expect(mocks.fetchApprovals).not.toHaveBeenCalled();
    });

    it("does not load own Leave data when own-read capability is unavailable", async () => {
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 1, employeeId: 1, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: {
                canApproveLeave: false,
                leaveCapabilities: {
                    ...LEAVE_CAPABILITIES,
                    canReadOwnRequests: false,
                    canReadAssignedApprovals: false,
                },
            },
        });

        render(<LiffLeaveApp />);

        expect(await screen.findByText("บัญชีนี้เปิดหน้าวันลานี้ไม่ได้"))
            .toBeInTheDocument();
        expect(mocks.fetchProfile).not.toHaveBeenCalled();
        expect(mocks.fetchApprovals).not.toHaveBeenCalled();
    });

    it("keeps the request form unavailable when create capability is absent", async () => {
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 1, employeeId: 1, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: {
                canApproveLeave: false,
                leaveCapabilities: {
                    ...LEAVE_CAPABILITIES,
                    canCreateOwnRequests: false,
                },
            },
        });

        render(<LiffLeaveApp />);

        expect(await screen.findByText("สิทธิ์วันลาของฉัน")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "ยื่นลา" })).not.toBeInTheDocument();
        expect(mocks.fetchProfile).toHaveBeenCalledWith({ page: 1 });
    });

    it("does not load assigned Leave data without assigned-read capability", async () => {
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 1, employeeId: 1, name: "หัวหน้า ทดสอบ" },
            modules: {},
            capabilities: {
                canApproveLeave: true,
                leaveCapabilities: {
                    ...LEAVE_CAPABILITIES,
                    canReadAssignedApprovals: false,
                },
            },
        });

        render(<LiffLeaveApp />);

        expect(await screen.findByText("สิทธิ์วันลาของฉัน")).toBeInTheDocument();
        expect(screen.queryByRole("tab", { name: /รอพิจารณา/ })).not.toBeInTheDocument();
        expect(mocks.fetchApprovals).not.toHaveBeenCalled();
    });

    it("loads approvals and shows the approver tab for a capable approver", async () => {
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 1, employeeId: 1, name: "หัวหน้า ทดสอบ" },
            modules: {},
            capabilities: {
                canApproveLeave: true,
                leaveCapabilities: LEAVE_CAPABILITIES,
            },
        });
        mocks.fetchApprovals.mockResolvedValueOnce(approvals(true));

        render(<LiffLeaveApp />);

        expect(await screen.findByRole("tab", { name: /รอพิจารณา/ })).toBeInTheDocument();
        expect(mocks.fetchApprovals).toHaveBeenCalledWith({
            pendingPage: 1,
            notTakenPage: 1,
            cancellationPage: 1,
        });
    });

    it("keeps employee Leave usable and localizes an approval loading failure", async () => {
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 1, employeeId: 1, name: "หัวหน้า ทดสอบ" },
            modules: {},
            capabilities: {
                canApproveLeave: true,
                leaveCapabilities: LEAVE_CAPABILITIES,
            },
        });
        mocks.fetchApprovals.mockRejectedValueOnce(new Error("approval unavailable"));

        render(<LiffLeaveApp />);

        expect(await screen.findByRole("heading", { name: "Leave" })).toBeInTheDocument();
        expect(screen.getByText("สิทธิ์วันลาของฉัน")).toBeInTheDocument();
        expect(screen.queryByRole("heading", { name: "เปิด Leave ไม่สำเร็จ" }))
            .not.toBeInTheDocument();
        const approvalsTab = screen.getByRole("tab", { name: /รอพิจารณา/ });
        expect(approvalsTab).toBeInTheDocument();
        fireEvent.mouseDown(approvalsTab, { button: 0, ctrlKey: false });
        expect(await screen.findByText("โหลดรายการรอพิจารณาไม่สำเร็จ"))
            .toBeInTheDocument();
        expect(await screen.findByRole("button", { name: "ลองโหลดรายการอีกครั้ง" }))
            .toBeInTheDocument();
    });

    it("opens a deep-linked request as presentation intent without mutating", async () => {
        mocks.search = "requestId=leave_1&action=approve";
        mocks.fetchRequest.mockResolvedValue({
            id: "leave_1",
            viewerRole: "APPROVER",
            availableActions: ["APPROVE", "REJECT"],
        });

        const view = render(<LiffLeaveApp />);

        expect(await screen.findByText("รายละเอียด leave_1 intent approve"))
            .toBeInTheDocument();
        view.rerender(<LiffLeaveApp />);
        expect(mocks.fetchRequest).toHaveBeenCalledTimes(1);
        expect(mocks.fetchRequest).toHaveBeenCalledWith("leave_1");
        mocks.search = "";
        view.rerender(<LiffLeaveApp />);
        mocks.search = "requestId=leave_1&action=approve";
        view.rerender(<LiffLeaveApp />);
        await waitFor(() => expect(mocks.fetchRequest).toHaveBeenCalledTimes(2));
        expect(mocks.fetchApprovals).not.toHaveBeenCalled();
        expect(screen.getByRole("tab", { name: /รอพิจารณา/ })).toBeInTheDocument();
        expect(mocks.submitDecision).not.toHaveBeenCalled();
        expect(mocks.cancelLeave).not.toHaveBeenCalled();
        expect(mocks.confirmNotTaken).not.toHaveBeenCalled();
        expect(mocks.decideCancellation).not.toHaveBeenCalled();
    });

    it("refreshes approval state after recovered decision ambiguity without deciding twice", async () => {
        mocks.search = "requestId=leave-1&action=approve";
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 1, employeeId: 1, name: "หัวหน้า ทดสอบ" },
            modules: {},
            capabilities: {
                canApproveLeave: true,
                leaveCapabilities: LEAVE_CAPABILITIES,
            },
        });
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 1, employeeId: 1, name: "หัวหน้า ทดสอบ" },
            modules: {},
            capabilities: {
                canApproveLeave: true,
                leaveCapabilities: {
                    ...LEAVE_CAPABILITIES,
                    canApproveAssignedRequests: false,
                },
            },
        });
        const detail = {
            id: "leave-1",
            viewerRole: "APPROVER" as const,
            availableActions: ["APPROVE"] as const,
            leaveType: "SICK" as const,
            startDate: "2031-01-01",
            endDate: "2031-01-01",
            overQuotaDays: 0,
            emergencyReason: null,
            specialReason: null,
        } as unknown as LiffLeaveRequestDetailData;
        mocks.fetchRequest
            .mockResolvedValueOnce(detail)
            .mockResolvedValueOnce({ ...detail, availableActions: ["APPROVE"] });
        mocks.submitDecision.mockRejectedValueOnce(
            new LiffApiError(
                "เชื่อมต่อกับ LINE ใหม่เรียบร้อยแล้ว",
                401,
                undefined,
                { recovered: true, replayed: false },
            ),
        );

        render(<LiffLeaveApp />);
        expect(await screen.findByTestId("detail-approve")).toBeInTheDocument();
        fireEvent.click(screen.getByTestId("detail-approve"));
        fireEvent.click(screen.getByRole("button", { name: "ยืนยันการทดสอบ" }));

        await waitFor(() => {
            expect(mocks.submitDecision).toHaveBeenCalledTimes(1);
            expect(mocks.fetchApprovals).toHaveBeenCalledTimes(2);
            expect(mocks.fetchRequest).toHaveBeenCalledTimes(2);
        });
        expect(screen.getByText(
            "เชื่อมต่อกับ LINE ใหม่เรียบร้อยแล้ว กรุณาตรวจสอบสถานะล่าสุดก่อนลองดำเนินการอีกครั้ง",
        )).toBeInTheDocument();
        expect(screen.queryByTestId("detail-approve")).not.toBeInTheDocument();
    });

    it("tells the decision whose leave it is and every warning, and flags plain vacation only as vacation", async () => {
        mocks.search = "requestId=leave-1&action=approve";
        mocks.fetchHome.mockResolvedValueOnce(leaveHome("หัวหน้า ทดสอบ", LEAVE_CAPABILITIES, true));
        mocks.fetchRequest.mockResolvedValueOnce({
            id: "leave-1", viewerRole: "APPROVER", availableActions: ["APPROVE"],
            leaveType: "VACATION", startDate: "2031-01-01", endDate: "2031-01-01",
            period: "FULL_DAY", durationDays: 1, overQuotaDays: 0, emergencyReason: null, specialReason: null,
            employee: { firstName: "มาลี", lastName: "ศรีสุข", nickname: "ลี", position: "เจ้าหน้าที่", dept: null },
        });

        render(<LiffLeaveApp />);
        fireEvent.click(await screen.findByTestId("detail-approve"));

        expect(screen.getByTestId("decision-intent")).toHaveTextContent(
            `APPROVE | มาลี ศรีสุข (ลี) | ลาพักร้อน 1 วัน | พ. 1 ม.ค. 2574 | ${VACATION_APPROVAL_NOTICE}`,
        );
    });

    it("shows the approval denial inside the pending action", async () => {
        mocks.search = "requestId=leave-1&action=approve";
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 1, employeeId: 1, name: "หัวหน้า ทดสอบ" },
            modules: {},
            capabilities: { canApproveLeave: true, leaveCapabilities: LEAVE_CAPABILITIES },
        });
        mocks.fetchRequest.mockResolvedValueOnce({
            id: "leave-1", viewerRole: "APPROVER", availableActions: ["APPROVE"],
            leaveType: "SICK", startDate: "2031-01-01", endDate: "2031-01-01",
        });
        const api = await vi.importActual<typeof LiffApi>("./api");
        const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
            Response.json({ error: "leave.request.approve ASSIGNED" }, { status: 403 }),
        );
        mocks.submitDecision.mockImplementationOnce(api.submitLiffLeaveDecision);
        try {
            render(<LiffLeaveApp />);
            fireEvent.click(await screen.findByTestId("detail-approve"));
            fireEvent.click(screen.getByRole("button", { name: "ยืนยันการทดสอบ" }));
            expect(await screen.findByText("บัญชีนี้พิจารณาคำขอลาไม่ได้")).toBeVisible();
            expect(screen.queryByText(/leave\.request\.approve/)).not.toBeInTheDocument();
            expect(fetchMock).toHaveBeenCalledTimes(1);
        } finally {
            fetchMock.mockRestore();
        }
    });

    it("fails an inaccessible deep link safely without revealing its request", async () => {
        mocks.search = "requestId=private_leave&action=approve";
        mocks.fetchRequest.mockRejectedValueOnce(new LiffApiError("private", 404));

        render(<LiffLeaveApp />);

        await waitFor(() => {
            expect(screen.getByText("ไม่พบคำขอลาที่เปิดดูได้"))
                .toBeInTheDocument();
        });
        expect(screen.queryByText(/รายละเอียด private_leave/)).not.toBeInTheDocument();
        expect(mocks.submitDecision).not.toHaveBeenCalled();
    });

    it("rejects malformed deep-link IDs without calling the detail API", async () => {
        mocks.search = "requestId=..%2Fprivate&action=approve";

        const view = render(<LiffLeaveApp />);

        expect(await screen.findByText("ลิงก์คำขอลาไม่ถูกต้อง กำลังแสดงรายการของคุณตามปกติ"))
            .toBeInTheDocument();
        expect(mocks.fetchRequest).not.toHaveBeenCalled();

        view.rerender(<LiffLeaveApp />);
        expect(mocks.fetchRequest).not.toHaveBeenCalled();

        mocks.search = "";
        view.rerender(<LiffLeaveApp />);
        expect(screen.queryByText("ลิงก์คำขอลาไม่ถูกต้อง กำลังแสดงรายการของคุณตามปกติ"))
            .not.toBeInTheDocument();

        mocks.search = "requestId=..%2Fprivate&action=approve";
        view.rerender(<LiffLeaveApp />);
        expect(await screen.findByText("ลิงก์คำขอลาไม่ถูกต้อง กำลังแสดงรายการของคุณตามปกติ"))
            .toBeInTheDocument();
        expect(mocks.fetchRequest).not.toHaveBeenCalled();
    });

    it("does not resurrect an acknowledged invalid-link notice while its URL remains", async () => {
        mocks.search = "requestId=..%2Fprivate&action=approve";
        mocks.fetchRequest.mockResolvedValueOnce({
            id: "leave-a",
            viewerRole: "REQUESTER",
            availableActions: [],
        });

        const view = render(<LiffLeaveApp />);

        expect(await screen.findByText("ลิงก์คำขอลาไม่ถูกต้อง กำลังแสดงรายการของคุณตามปกติ"))
            .toBeInTheDocument();
        expect(mocks.fetchRequest).not.toHaveBeenCalled();

        fireEvent.click(screen.getByTestId("history-detail-a"));
        expect(await screen.findByText("รายละเอียด leave-a intent none"))
            .toBeInTheDocument();
        expect(screen.queryByText("ลิงก์คำขอลาไม่ถูกต้อง กำลังแสดงรายการของคุณตามปกติ"))
            .not.toBeInTheDocument();
        expect(mocks.search).toBe("requestId=..%2Fprivate&action=approve");

        view.rerender(<LiffLeaveApp />);
        expect(screen.queryByText("ลิงก์คำขอลาไม่ถูกต้อง กำลังแสดงรายการของคุณตามปกติ"))
            .not.toBeInTheDocument();
        expect(mocks.fetchRequest).toHaveBeenCalledTimes(1);
        expect(mocks.fetchRequest).toHaveBeenCalledWith("leave-a");
    });

    it("keeps the newest history response when filters change quickly", async () => {
        type ProfileWithHistory = Omit<typeof PROFILE, "history"> & {
            history: Array<{ id: string }>;
        };
        const oldProfile = deferred<ProfileWithHistory>();
        const newProfile = deferred<ProfileWithHistory>();
        mocks.fetchProfile.mockImplementation((input: { filters?: LeaveHistoryFilters }) => {
            if (input.filters?.query === "old") return oldProfile.promise;
            if (input.filters?.query === "new") return newProfile.promise;
            return Promise.resolve(PROFILE);
        });

        render(<LiffLeaveApp />);
        await screen.findByRole("heading", { name: "Leave" });
        fireEvent.click(screen.getByTestId("history-filter-old"));
        fireEvent.click(screen.getByTestId("history-filter-new"));

        newProfile.resolve({ ...PROFILE, history: [{ id: "new" }] });
        expect(await screen.findByTestId("history-current")).toHaveTextContent("new");
        oldProfile.resolve({ ...PROFILE, history: [{ id: "old" }] });
        await waitFor(() => {
            expect(screen.getByTestId("history-current")).toHaveTextContent("new");
        });
    });

    it("does not let an older Leave detail replace the selected request", async () => {
        type TestDetail = {
            id: string;
            viewerRole: "REQUESTER";
            availableActions: [];
        };
        const detailA = deferred<TestDetail>();
        const detailB = deferred<TestDetail>();
        mocks.fetchRequest.mockImplementation((requestId: string) =>
            requestId === "leave-a" ? detailA.promise : detailB.promise,
        );

        render(<LiffLeaveApp />);
        await screen.findByRole("heading", { name: "Leave" });
        fireEvent.click(screen.getByTestId("history-detail-a"));
        fireEvent.click(screen.getByTestId("history-detail-b"));

        detailB.resolve({ id: "leave-b", viewerRole: "REQUESTER", availableActions: [] });
        expect(await screen.findByText("รายละเอียด leave-b intent none")).toBeInTheDocument();
        detailA.resolve({ id: "leave-a", viewerRole: "REQUESTER", availableActions: [] });
        await waitFor(() => {
            expect(screen.getByText("รายละเอียด leave-b intent none")).toBeInTheDocument();
        });
        expect(screen.queryByText("รายละเอียด leave-a intent none")).not.toBeInTheDocument();
    });

    it("marks the tapped row until its detail opens, also when another row was tapped first", async () => {
        const detailA = deferred<unknown>();
        const detailB = deferred<unknown>();
        mocks.fetchRequest.mockImplementation((requestId: string) =>
            requestId === "leave-a" ? detailA.promise : detailB.promise,
        );

        render(<LiffLeaveApp />);
        expect(await screen.findByTestId("history-opening")).toHaveTextContent("none");
        fireEvent.click(screen.getByTestId("history-detail-a"));
        expect(screen.getByTestId("history-opening")).toHaveTextContent("leave-a");
        fireEvent.click(screen.getByTestId("history-detail-b"));
        await act(async () => detailA.resolve({ id: "leave-a", viewerRole: "REQUESTER", availableActions: [] }));
        expect(screen.getByTestId("history-opening")).toHaveTextContent("leave-b");

        await act(async () => detailB.resolve({ id: "leave-b", viewerRole: "REQUESTER", availableActions: [] }));
        expect(screen.getByText("รายละเอียด leave-b intent none")).toBeInTheDocument();
        expect(screen.getByTestId("history-opening")).toHaveTextContent("none");
    });

    it("releases the tapped row when its detail fails to load", async () => {
        const detail = deferred<unknown>();
        mocks.fetchRequest.mockReturnValueOnce(detail.promise);

        render(<LiffLeaveApp />);
        fireEvent.click(await screen.findByTestId("history-detail-a"));
        expect(screen.getByTestId("history-opening")).toHaveTextContent("leave-a");
        await act(async () => detail.reject(new LiffApiError("missing", 404)));

        expect(screen.getByText("ไม่พบคำขอลาที่เปิดดูได้")).toBeInTheDocument();
        expect(screen.getByTestId("history-opening")).toHaveTextContent("none");
    });

    it("counts every waiting request in the tab and marks the card that is opening", async () => {
        const detail = deferred<unknown>();
        mocks.fetchRequest.mockReturnValueOnce(detail.promise);
        mocks.fetchHome.mockResolvedValueOnce(leaveHome("หัวหน้า ทดสอบ", LEAVE_CAPABILITIES, true));
        const page = { currentPage: 1, totalPages: 2, itemsPerPage: 10 };
        mocks.fetchApprovals.mockResolvedValueOnce({
            ...approvals(true),
            metadata: {
                pending: { ...page, totalItems: 14 },
                notTakenPending: { ...page, totalItems: 1 },
                cancellationPending: { ...page, totalItems: 2 },
            },
        });

        render(<LiffLeaveApp />);
        fireEvent.mouseDown(await screen.findByRole("tab", { name: "รอพิจารณา 17" }), { button: 0, ctrlKey: false });
        expect(await screen.findByRole("heading", { level: 1, name: "คำขอที่รอคุณพิจารณา" })).toBeInTheDocument();

        fireEvent.click(screen.getByTestId("approval-detail-a"));
        expect(screen.getByTestId("approval-opening")).toHaveTextContent("leave-a");
        await act(async () => detail.reject(new LiffApiError("missing", 404)));
        expect(screen.getByTestId("approval-opening")).toHaveTextContent("none");
    });

    it("keeps the current approver page when an older page response arrives late", async () => {
        const pageTwo = deferred<ReturnType<typeof approvals>>();
        const pageThree = deferred<ReturnType<typeof approvals>>();
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 1, employeeId: 1, name: "หัวหน้า ทดสอบ" },
            modules: {},
            capabilities: {
                canApproveLeave: true,
                leaveCapabilities: LEAVE_CAPABILITIES,
            },
        });
        mocks.fetchApprovals.mockResolvedValue(approvals(true));

        render(<LiffLeaveApp />);
        const approvalsTab = await screen.findByRole("tab", { name: /รอพิจารณา/ });
        fireEvent.mouseDown(approvalsTab, { button: 0, ctrlKey: false });
        expect(await screen.findByTestId("approval-current-page")).toHaveTextContent("1");

        mocks.fetchApprovals.mockImplementation((pages: { pendingPage: number }) =>
            pages.pendingPage === 2 ? pageTwo.promise : pageThree.promise,
        );
        fireEvent.click(screen.getByTestId("approval-page-two"));
        fireEvent.click(screen.getByTestId("approval-page-three"));

        pageThree.resolve({
            ...approvals(true),
            metadata: {
                ...approvals(true).metadata,
                pending: { ...approvals(true).metadata.pending, currentPage: 3 },
            },
        });
        expect(await screen.findByTestId("approval-current-page")).toHaveTextContent("3");
        pageTwo.resolve({
            ...approvals(true),
            metadata: {
                ...approvals(true).metadata,
                pending: { ...approvals(true).metadata.pending, currentPage: 2 },
            },
        });
        await waitFor(() => {
            expect(screen.getByTestId("approval-current-page")).toHaveTextContent("3");
        });
    });

    it("clears a deep-link action intent before opening another Leave request", async () => {
        mocks.search = "requestId=leave-a&action=approve";
        mocks.fetchRequest
            .mockResolvedValueOnce({
                id: "leave-a",
                viewerRole: "APPROVER",
                availableActions: ["APPROVE"],
            })
            .mockResolvedValueOnce({
                id: "leave-b",
                viewerRole: "REQUESTER",
                availableActions: [],
            });

        render(<LiffLeaveApp />);
        expect(await screen.findByText("รายละเอียด leave-a intent approve")).toBeInTheDocument();
        fireEvent.click(screen.getByTestId("close-detail"));
        fireEvent.mouseDown(screen.getByRole("tab", { name: "วันลาของฉัน" }), {
            button: 0,
            ctrlKey: false,
        });
        fireEvent.click(screen.getByTestId("history-detail-b"));

        expect(await screen.findByText("รายละเอียด leave-b intent none")).toBeInTheDocument();
    });
});
