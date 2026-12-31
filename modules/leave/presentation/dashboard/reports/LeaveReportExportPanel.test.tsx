import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

import { LeaveReportExportPanel } from "./LeaveReportExportPanel";
import { downloadLeaveExportFile, fetchLeaveExportMeta, type LeaveExportMetaResponse } from "../api";

vi.mock("../api", () => ({
    fetchLeaveExportMeta: vi.fn(),
    downloadLeaveExportFile: vi.fn(),
}));

vi.mock("sonner", () => ({
    toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

function meta(overrides: Partial<LeaveExportMetaResponse> = {}): LeaveExportMetaResponse {
    return {
        view: "assigned",
        year: 2031,
        fromMonth: 1,
        toMonth: 12,
        employeeCount: 2,
        unassignedCount: null,
        requestCount: 5,
        maxRows: 3000,
        options: { years: [2031, 2030], departments: [{ id: 3, name: "การเงิน" }] },
        ...overrides,
    };
}

const ASSIGNED = { assigned: true, organization: false };
const lastFilters = (mock: typeof fetchLeaveExportMeta | typeof downloadLeaveExportFile): Record<string, string> =>
    Object.fromEntries(vi.mocked(mock).mock.lastCall?.[0] ?? new URLSearchParams());

describe("LeaveReportExportPanel", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.mocked(fetchLeaveExportMeta).mockResolvedValue(meta());
        vi.mocked(downloadLeaveExportFile).mockResolvedValue(undefined);
    });

    it("keeps loading and blocks duplicates through the download response", async () => {
        let finish: (() => void) | undefined;
        vi.mocked(downloadLeaveExportFile).mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
        render(<LeaveReportExportPanel availability={ASSIGNED} />);
        const button = screen.getByRole("button", { name: "ดาวน์โหลด Excel" });
        await waitFor(() => expect(button).toBeEnabled());
        fireEvent.click(button);
        fireEvent.click(button);
        await waitFor(() => expect(downloadLeaveExportFile).toHaveBeenCalledTimes(1));
        expect(button).toBeDisabled();
        expect(button).toHaveAttribute("aria-busy", "true");
        await act(async () => { finish?.(); });
        expect(button).toBeEnabled();
        expect(toast.info).toHaveBeenCalledTimes(1);
    });

    it("reports download failures and enables retry", async () => {
        vi.mocked(downloadLeaveExportFile).mockRejectedValueOnce(new Error("ไม่มีสิทธิ์ดาวน์โหลด"));
        render(<LeaveReportExportPanel availability={ASSIGNED} />);
        const button = screen.getByRole("button", { name: "ดาวน์โหลด Excel" });
        await waitFor(() => expect(button).toBeEnabled());
        fireEvent.click(button);
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("เกิดข้อผิดพลาดในการดาวน์โหลด", { description: "ไม่มีสิทธิ์ดาวน์โหลด" }));
        expect(button).toBeEnabled();
    });

    it.each([
        meta({ employeeCount: 0, requestCount: 0 }),
        meta({ requestCount: 3001 }),
    ])("blocks the download for empty or oversized metadata", async (value) => {
        vi.mocked(fetchLeaveExportMeta).mockResolvedValue(value);
        render(<LeaveReportExportPanel availability={ASSIGNED} />);
        await waitFor(() => expect(fetchLeaveExportMeta).toHaveBeenCalled());
        await waitFor(() => expect(screen.getByText(/ไม่มีข้อมูลในขอบเขตนี้|เกิน 3,000 รายการ/)).toBeInTheDocument());
        expect(screen.getByRole("button", { name: "ดาวน์โหลด Excel" })).toBeDisabled();
        expect(downloadLeaveExportFile).not.toHaveBeenCalled();
    });

    it("sends the assigned view and the selected filters, never a scope or employee set", async () => {
        render(<LeaveReportExportPanel availability={ASSIGNED} />);
        await waitFor(() => expect(screen.getByLabelText("ปีการลา")).toHaveTextContent("2030"));
        expect(screen.queryByRole("radiogroup")).not.toBeInTheDocument();
        expect(screen.queryByLabelText("แผนก")).not.toBeInTheDocument();

        fireEvent.change(screen.getByLabelText("ปีการลา"), { target: { value: "2030" } });
        fireEvent.change(screen.getByLabelText("ตั้งแต่เดือน"), { target: { value: "4" } });
        fireEvent.change(screen.getByLabelText("ถึงเดือน"), { target: { value: "6" } });
        fireEvent.change(screen.getByLabelText("ประเภทการลา"), { target: { value: "VACATION" } });
        fireEvent.submit(screen.getByRole("form", { name: "ตัวกรองรายงาน Excel" }));
        await waitFor(() => expect(lastFilters(fetchLeaveExportMeta)).toEqual({
            view: "assigned", year: "2030", fromMonth: "4", toMonth: "6", leaveType: "VACATION",
        }));

        const button = screen.getByRole("button", { name: "ดาวน์โหลด Excel" });
        await waitFor(() => expect(button).toBeEnabled());
        fireEvent.click(button);
        await waitFor(() => expect(downloadLeaveExportFile).toHaveBeenCalledTimes(1));
        expect(lastFilters(downloadLeaveExportFile)).toEqual({
            view: "assigned", year: "2030", fromMonth: "4", toMonth: "6", leaveType: "VACATION",
        });
    });

    it("exports only the organization view, without a switch, when the assigned view is not usable", async () => {
        render(<LeaveReportExportPanel availability={{ assigned: false, organization: true }} />);
        await waitFor(() => expect(lastFilters(fetchLeaveExportMeta).view).toBe("organization"));
        expect(screen.queryByRole("radiogroup", { name: "ขอบเขตรายงาน" })).not.toBeInTheDocument();
        await waitFor(() => expect(screen.getByLabelText("แผนก")).toHaveTextContent("การเงิน"));
    });

    it.each([
        ["organization", 2, "พนักงาน 4 คน (ไม่รวม 2 คนที่ยังไม่กำหนดผู้อนุมัติ) / คำขอ 5 รายการ"],
        ["organization", 0, "พนักงาน 4 คน / คำขอ 5 รายการ"],
        ["assigned", null, "พนักงาน 4 คน / คำขอ 5 รายการ"],
    ] as const)("names the excluded employees after the employee count (%s, %s)", async (view, unassignedCount, text) => {
        vi.mocked(fetchLeaveExportMeta).mockResolvedValue(meta({ view, employeeCount: 4, unassignedCount }));
        render(<LeaveReportExportPanel availability={{ assigned: view === "assigned", organization: view === "organization" }} />);
        expect(await screen.findByText(text)).toBeInTheDocument();
    });

    it("defaults ALL holders who are also approvers to the organization view with a department filter and lets them switch", async () => {
        render(<LeaveReportExportPanel availability={{ assigned: true, organization: true }} />);
        await waitFor(() => expect(lastFilters(fetchLeaveExportMeta).view).toBe("organization"));
        await waitFor(() => expect(screen.getByLabelText("แผนก")).toHaveTextContent("การเงิน"));
        expect(screen.getByText(/ใช่\/ไม่ใช่/)).toBeInTheDocument();

        fireEvent.click(screen.getByRole("radio", { name: "ทีมที่ฉันอนุมัติ" }));
        await waitFor(() => expect(lastFilters(fetchLeaveExportMeta).view).toBe("assigned"));
        expect(screen.queryByLabelText("แผนก")).not.toBeInTheDocument();
    });
});
