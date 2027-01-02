import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig, type Cache } from "swr";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

import { apiGet } from "@/lib/client/api-client";
import type { LeavePresentationCapabilities } from "../../application/types";
import { VACATION_APPROVAL_NOTICE } from "../../domain/vacation-approval-notice";
import * as api from "./api";
import type { PendingLeave } from "./hooks/useLeaveApprovals";
import { ManagerApprovalDashboard } from "./ManagerApprovalDashboard";

vi.mock("@/lib/client/api-client", () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./api", () => ({
    submitLeaveDecision: vi.fn(),
    confirmLeaveCancellation: vi.fn(),
    rejectLeaveCancellation: vi.fn(),
    confirmLeaveNotTaken: vi.fn(),
}));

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

const REQUEST: PendingLeave = {
    id: "leave", employeeId: 1, leaveType: "VACATION", startDate: "2099-03-23T00:00:00.000Z",
    endDate: "2099-03-24T00:00:00.000Z", period: "FULL_DAY", durationDays: 2, reason: "พักผ่อน",
    emergencyReason: null, specialReason: null, overQuotaDays: 0, status: "PENDING",
    cancellationReason: null, cancellationRequestedAt: null, cancellationConfirmedAt: null,
    cancellationConfirmedById: null, notTakenReason: null, notTakenRequestedAt: null, notTakenConfirmedAt: null,
    createdAt: "2099-01-01T00:00:00.000Z", attachments: [],
    employee: { firstName: "มาลี", lastName: "ศรีสุข", nickname: "ลี", position: "เจ้าหน้าที่", departmentId: 1, dept: null },
};
const PAGE = { currentPage: 1, totalPages: 1, totalItems: 1, itemsPerPage: 10 };

type Capability = "canApproveAssignedRequests" | "canDecideAssignedCancellations" | "canConfirmAssignedNotTaken";

const DECISIONS: {
    button: string;
    question: string;
    alsoSays: string;
    submit: () => ReturnType<typeof vi.fn>;
    sent: Record<string, unknown>;
    capability: Capability;
}[] = [
    {
        button: "อนุมัติ", question: "อนุมัติคำขอนี้?", alsoSays: VACATION_APPROVAL_NOTICE,
        submit: () => vi.mocked(api.submitLeaveDecision),
        sent: { leaveId: "waiting", action: "APPROVE", expectedSpecialReason: null },
        capability: "canApproveAssignedRequests",
    },
    {
        button: "ยืนยันยกเลิก", question: "ยืนยันยกเลิกวันลา?", alsoSays: "ระบบจะคืนวันลา 2 วันให้พนักงาน",
        submit: () => vi.mocked(api.confirmLeaveCancellation), sent: { leaveId: "cancellation" },
        capability: "canDecideAssignedCancellations",
    },
    {
        button: "คงวันลาเดิม", question: "คงวันลาเดิมไว้?", alsoSays: "พนักงานจะขอยกเลิกใบนี้ซ้ำอีกไม่ได้",
        submit: () => vi.mocked(api.rejectLeaveCancellation), sent: { leaveId: "cancellation" },
        capability: "canDecideAssignedCancellations",
    },
    {
        button: "ยืนยันคืนวันลา", question: "ยืนยันว่าไม่ได้ใช้วันลา?", alsoSays: "ระบบจะคืนวันลา 2 วันให้พนักงาน",
        submit: () => vi.mocked(api.confirmLeaveNotTaken), sent: { leaveId: "not-taken" },
        capability: "canConfirmAssignedNotTaken",
    },
];
const CAPABILITY_NAMES: Capability[] = [
    "canApproveAssignedRequests", "canDecideAssignedCancellations", "canConfirmAssignedNotTaken",
];

describe("ManagerApprovalDashboard decisions", () => {
    let waiting: PendingLeave;
    /** The server no longer lists a request after its decision. */
    let decided: string[];
    let cache: Cache;

    beforeEach(() => {
        vi.clearAllMocks();
        cache = new Map();
        decided = [];
        waiting = { ...REQUEST, id: "waiting" };
        const isWaiting = ({ id }: { id: string }): boolean => !decided.includes(id);
        vi.mocked(apiGet).mockImplementation(async () => ({
            success: true,
            data: {
                pending: [waiting].filter(isWaiting),
                cancellationPending: [{ ...REQUEST, id: "cancellation", status: "CANCELLATION_REQUESTED" as const }].filter(isWaiting),
                notTakenPending: [{ ...REQUEST, id: "not-taken", status: "APPROVED", notTakenReason: "มาทำงาน" }].filter(isWaiting),
                history: [],
                metadata: {
                    pending: PAGE, cancellationPending: PAGE, notTakenPending: PAGE,
                    history: { ...PAGE, totalPages: 0, totalItems: 0, availableYears: [] },
                },
            },
        }) as never);
        for (const { submit } of DECISIONS) submit().mockReset().mockResolvedValue(undefined);
    });

    const ui = (capabilities: Partial<LeavePresentationCapabilities>, hasApprovalRelationship = true): ReactElement => (
        <SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}>
            <ManagerApprovalDashboard
                leaveCapabilities={{ ...CAPABILITIES, ...capabilities }}
                hasApprovalRelationship={hasApprovalRelationship}
            />
        </SWRConfig>
    );

    async function openDecision(button: string) {
        const view = render(ui({}));
        fireEvent.click(await screen.findByRole("button", { name: button }));
        return { ...view, dialog: within(screen.getByRole("dialog")) };
    }

    it.each(DECISIONS)("asks before $button and sends it once", async ({ button, question, alsoSays, submit, sent }) => {
        let finish: () => void = () => undefined;
        submit().mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
        const { dialog } = await openDecision(button);

        expect(dialog.getByRole("heading", { name: question })).toBeInTheDocument();
        expect(dialog.getByText("มาลี ศรีสุข (ลี) · ลาพักร้อน 2 วัน จ. 23 มี.ค. – อ. 24 มี.ค. 2642")).toBeInTheDocument();
        expect(dialog.getByText(alsoSays)).toBeInTheDocument();
        expect(dialog.getByText(/จำนวนวันลาสุทธิตามปฏิทิน/)).toBeInTheDocument();
        const confirm = dialog.getByRole("button", { name: button });
        expect(confirm).not.toHaveFocus();
        expect(submit()).not.toHaveBeenCalled();

        // In one batch: no render in between disables the button.
        act(() => {
            confirm.click();
            confirm.click();
        });
        expect(submit()).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(sent));

        // It stays open and blocked while the request runs.
        expect(confirm).toBeDisabled();
        expect(dialog.getByRole("button", { name: "กลับ" })).toBeDisabled();
        fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
        expect(screen.getByRole("dialog")).toBeInTheDocument();

        await act(async () => finish());
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        expect(submit()).toHaveBeenCalledTimes(1);
    });

    it.each(DECISIONS)("sends nothing when $button is cancelled", async ({ button, submit }) => {
        const { dialog } = await openDecision(button);
        fireEvent.click(dialog.getByRole("button", { name: "กลับ" }));

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(submit()).not.toHaveBeenCalled();
    });

    it.each([...DECISIONS.map(({ button }) => ({ button, back: "กลับ" })), { button: "ไม่อนุมัติ", back: "ยกเลิก" }])(
        "returns the focus to $button of the row after $back",
        async ({ button, back }) => {
            render(ui({}));
            const opener = await screen.findByRole("button", { name: button });
            opener.focus();
            fireEvent.click(opener);
            fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: back }));

            await waitFor(() => expect(opener).toHaveFocus());
        },
    );

    it.each([...DECISIONS, { button: "ไม่อนุมัติ", submit: () => vi.mocked(api.submitLeaveDecision), sent: { leaveId: "waiting" } }])(
        "moves the focus to the tab after $button, because the row is gone",
        async ({ button, submit, sent }) => {
            submit().mockImplementationOnce(async () => { decided.push(String(sent.leaveId)); });
            render(ui({}));
            const opener = await screen.findByRole("button", { name: button });
            opener.focus();
            fireEvent.click(opener);
            const dialog = within(screen.getByRole("dialog"));
            const reason = dialog.queryByRole("textbox");
            if (reason) fireEvent.change(reason, { target: { value: "มีประชุมใหญ่" } });
            fireEvent.click(dialog.getByRole("button", { name: button }));

            await waitFor(() => expect(screen.getByRole("tab", { name: /รอพิจารณา/ })).toHaveFocus());
            expect(opener).not.toBeInTheDocument();
        },
    );

    it.each(DECISIONS)("keeps the dialog of $button after an error, ready to try again", async ({ button, submit }) => {
        submit().mockRejectedValueOnce(new Error("คำขอนี้เปลี่ยนไปแล้ว"));
        const { dialog } = await openDecision(button);
        fireEvent.click(dialog.getByRole("button", { name: button }));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("คำขอนี้เปลี่ยนไปแล้ว"));
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(dialog.getByRole("button", { name: button })).toBeEnabled();
    });

    it("sends the special reason that was shown, also after the list was refreshed", async () => {
        waiting = { ...waiting, overQuotaDays: 1, specialReason: "ต้องไปดูแลคุณแม่" };
        const { dialog } = await openDecision("อนุมัติ");
        const shown = "เกินสิทธิ์ 1 วัน เหตุผลพิเศษ: ต้องไปดูแลคุณแม่";
        expect(dialog.getByText(shown)).toBeInTheDocument();

        waiting = { ...waiting, specialReason: "เหตุผลที่แก้ทีหลัง" };
        await act(async () => {
            window.dispatchEvent(new Event("online"));
        });
        await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));

        // The card behind the dialog already shows the new reason.
        expect(screen.getByText("เกินสิทธิ์ 1 วัน เหตุผลพิเศษ: เหตุผลที่แก้ทีหลัง")).toBeInTheDocument();
        expect(dialog.getByText(shown)).toBeInTheDocument();
        fireEvent.click(dialog.getByRole("button", { name: "อนุมัติ" }));
        await waitFor(() => expect(api.submitLeaveDecision).toHaveBeenCalledWith(
            expect.objectContaining({ expectedSpecialReason: "ต้องไปดูแลคุณแม่" }),
        ));
    });

    it("rejects with the required reason and says so in the same words", async () => {
        const { dialog } = await openDecision("ไม่อนุมัติ");
        const confirm = dialog.getByRole("button", { name: "ไม่อนุมัติ" });
        expect(confirm).toBeDisabled();

        fireEvent.change(dialog.getByRole("textbox"), { target: { value: "มีประชุมใหญ่" } });
        fireEvent.click(confirm);

        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("ไม่อนุมัติคำขอลาเรียบร้อยแล้ว"));
        expect(api.submitLeaveDecision).toHaveBeenCalledExactlyOnceWith(
            { leaveId: "waiting", action: "REJECT", reason: "มีประชุมใหญ่" },
        );
    });

    it.each([...DECISIONS, { button: "ไม่อนุมัติ", capability: "canApproveAssignedRequests" as const }])(
        "closes the dialog of $button only when $capability is lost",
        async ({ button, capability }) => {
            const { rerender } = await openDecision(button);

            for (const other of CAPABILITY_NAMES.filter((name) => name !== capability)) {
                rerender(ui({ [other]: false }));
                expect(screen.getByRole("dialog")).toBeInTheDocument();
            }
            rerender(ui({ [capability]: false }));
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

            // It does not come back with the capability.
            rerender(ui({}));
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        },
    );

    it("destroys the open dialog with the whole approval page", async () => {
        const { rerender } = await openDecision("ไม่อนุมัติ");
        rerender(ui({}, false));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        rerender(ui({}));
        await screen.findByRole("button", { name: "อนุมัติ" });
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
});
