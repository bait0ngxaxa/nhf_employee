import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { LeaveCarryCreditManagement } from "./LeaveCarryCreditManagement";
import { useDashboardDataContext } from "@/components/dashboard/context/dashboard/DashboardContext";
import {
    fetchLeaveCarryCreditOverview,
    fetchLeaveCarryCreditPreview,
    grantLeaveCarryCredit,
    updateLeaveCarryCredit,
    type LeaveCarryCreditListItem,
    type LeaveCarryCreditOverview,
    type LeaveCarryCreditPreview,
} from "./api";

vi.mock("./api", () => ({
    fetchLeaveCarryCreditOverview: vi.fn(),
    fetchLeaveCarryCreditPreview: vi.fn(),
    grantLeaveCarryCredit: vi.fn(),
    updateLeaveCarryCredit: vi.fn(),
}));
vi.mock("@/components/dashboard/context/dashboard/DashboardContext", () => ({
    useDashboardDataContext: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const CURRENT_EMPLOYEE_ID = 1;

const credit: LeaveCarryCreditListItem = {
    id: "credit-1",
    employeeId: 42,
    leaveType: "VACATION",
    year: 2027,
    days: 5,
    reason: "ตรวจสอบจากสมุดลาเดิมแล้ว",
    isSelfGrant: false,
    createdAt: "2027-02-01T00:00:00.000Z",
    updatedAt: "2027-02-01T00:00:00.000Z",
    employeeName: "สมชาย ใจดี",
    createdByName: "ผู้ดูแลระบบ",
    isEditable: true,
    revisions: [
        {
            id: "rev-1",
            days: 6,
            reason: "บันทึกจากสมุดลาฉบับเก่า",
            correctionReason: null,
            changedByName: "ผู้ดูแลระบบ",
            createdAt: "2027-02-01T00:00:00.000Z",
        },
        {
            id: "rev-2",
            days: 5,
            reason: "ตรวจสอบจากสมุดลาเดิมแล้ว",
            correctionReason: "พบเอกสารฉบับแก้ไข",
            changedByName: "เจ้าหน้าที่บุคคล",
            createdAt: "2027-02-03T02:30:00.000Z",
        },
    ],
};

const overview: LeaveCarryCreditOverview = {
    year: 2027,
    employees: [
        { id: CURRENT_EMPLOYEE_ID, name: "ผู้ดูแล ระบบ", departmentName: "งานบุคคล", position: "HR" },
        { id: 42, name: "สมชาย ใจดี", departmentName: "งานกลาง", position: "เจ้าหน้าที่" },
        { id: 43, name: "สมหญิง รักงาน", departmentName: "การเงิน", position: "นักบัญชี" },
        { id: 44, name: "สมศักดิ์ เก่งงาน", departmentName: "งานกลาง", position: "เจ้าหน้าที่" },
    ],
    credits: [
        credit,
        { ...credit, id: "credit-old", employeeId: 44, employeeName: "สมศักดิ์ เก่งงาน", year: 2026, isEditable: false, isSelfGrant: true },
    ],
};

function preview(overrides: Partial<LeaveCarryCreditPreview> = {}): LeaveCarryCreditPreview {
    return {
        year: 2027,
        employeeId: 43,
        employeeName: "สมหญิง รักงาน",
        leaveType: "VACATION",
        isSelfGrant: false,
        existingCredit: null,
        effectiveEntitlementBeforeDays: 6,
        effectiveEntitlementAfterDays: 8.5,
        addedDays: 2.5,
        ...overrides,
    };
}

function renderManagement(): void {
    render(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
            <LeaveCarryCreditManagement />
        </SWRConfig>,
    );
}

async function openGrantFor(name: string): Promise<HTMLElement> {
    fireEvent.click(await screen.findByRole("button", { name: `เพิ่มยอดลาสะสมเดิมให้ ${name}` }));
    return screen.findByRole("dialog");
}

function fill(dialog: HTMLElement, label: string, value: string): void {
    fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useDashboardDataContext).mockReturnValue({
        user: { employeeId: CURRENT_EMPLOYEE_ID },
    } as never);
    vi.mocked(fetchLeaveCarryCreditOverview).mockResolvedValue(overview);
    vi.mocked(fetchLeaveCarryCreditPreview).mockResolvedValue(preview());
    vi.mocked(grantLeaveCarryCredit).mockResolvedValue({} as never);
    vi.mocked(updateLeaveCarryCredit).mockResolvedValue({} as never);
});

describe("LeaveCarryCreditManagement", () => {
    it("lists employees with their credits and keeps past-year records read-only", async () => {
        renderManagement();

        expect(await screen.findByText("ปีการลา 2027")).toBeInTheDocument();
        const list = screen.getByRole("list", { name: "รายชื่อพนักงาน" });
        expect(within(list).getAllByText("ลาพักร้อน +5 วัน")).toHaveLength(2);
        const table = screen.getByRole("table");
        expect(within(table).queryByRole("columnheader", { name: /อ้างอิง/ })).not.toBeInTheDocument();
        expect(within(table).getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
            "พนักงาน", "ประเภท", "จำนวนวัน", "ปีการลา", "ผู้บันทึก", "วันที่บันทึก", "การดำเนินการ",
        ]);
        expect(within(table).getByText("เพิ่มให้ตนเอง")).toBeInTheDocument();
        expect(within(table).getByText("อ่านอย่างเดียว")).toBeInTheDocument();
        expect(within(table).getAllByRole("button", { name: /แก้ไขยอดลาสะสมเดิม/ })).toHaveLength(1);
    });

    it("filters employees by name, position or department", async () => {
        renderManagement();
        const search = await screen.findByRole("searchbox", { name: "ค้นหาพนักงาน" });

        fireEvent.change(search, { target: { value: "การเงิน" } });

        const list = screen.getByRole("list", { name: "รายชื่อพนักงาน" });
        expect(within(list).getByText("สมหญิง รักงาน")).toBeInTheDocument();
        expect(within(list).queryByText("สมชาย ใจดี")).not.toBeInTheDocument();
    });

    it("validates the form with the shared schema before sending", async () => {
        renderManagement();
        const dialog = await openGrantFor("สมหญิง รักงาน");

        fill(dialog, "จำนวนวัน", "1.3");
        fireEvent.click(within(dialog).getByRole("button", { name: "เพิ่มยอดลาสะสมเดิม" }));

        expect(await within(dialog).findByText("จำนวนวันต้องมากกว่า 0 ไม่เกิน 14 วัน และเพิ่มทีละครึ่งวัน")).toBeInTheDocument();
        expect(within(dialog).queryByLabelText(/อ้างอิง/)).not.toBeInTheDocument();
        expect(within(dialog).getByText(/กรุณาระบุเหตุผล/)).toBeInTheDocument();
        expect(within(dialog).getByLabelText("จำนวนวัน")).toHaveAttribute("aria-invalid", "true");
        expect(grantLeaveCarryCredit).not.toHaveBeenCalled();
        expect(fetchLeaveCarryCreditPreview).not.toHaveBeenCalled();
    });

    it("shows the server preview and grants with the validated payload", async () => {
        renderManagement();
        const dialog = await openGrantFor("สมหญิง รักงาน");

        expect(within(dialog).getByText("ลาพักร้อน")).toBeInTheDocument();
        expect(within(dialog).queryByRole("combobox")).not.toBeInTheDocument();
        expect(within(dialog).getByText("ระบุจำนวนวันเพื่อดูผลก่อนบันทึก")).toBeInTheDocument();
        fill(dialog, "จำนวนวัน", "2.5");
        expect(await within(dialog).findByText("8.5 วัน")).toBeInTheDocument();
        expect(within(dialog).getByText("6 วัน")).toBeInTheDocument();
        expect(within(dialog).queryByText(/สิทธิรวมสูงสุด/)).not.toBeInTheDocument();
        expect(fetchLeaveCarryCreditPreview).toHaveBeenLastCalledWith({ employeeId: 43, leaveType: "VACATION", days: 2.5 });

        expect(within(dialog).getByText("อธิบายที่มาของยอด เช่น ตรวจสอบกับ HR แล้ว หรือเลขที่เอกสาร (ถ้ามี)")).toBeInTheDocument();
        fill(dialog, "เหตุผลและหลักฐานที่ตรวจสอบ", "  ตรวจสอบจากสมุดลาเดิมแล้ว ");
        fireEvent.click(within(dialog).getByRole("button", { name: "เพิ่มยอดลาสะสมเดิม" }));

        await waitFor(() => expect(grantLeaveCarryCredit).toHaveBeenCalledWith({
            employeeId: 43,
            leaveType: "VACATION",
            days: 2.5,
            reason: "ตรวจสอบจากสมุดลาเดิมแล้ว",
        }));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        expect(fetchLeaveCarryCreditOverview).toHaveBeenCalledTimes(2);
    });

    it("says when the 20-day maximum cuts the credit and still saves", async () => {
        vi.mocked(fetchLeaveCarryCreditPreview).mockResolvedValue(preview({
            effectiveEntitlementBeforeDays: 12, effectiveEntitlementAfterDays: 20, addedDays: 8,
        }));
        renderManagement();
        const dialog = await openGrantFor("สมหญิง รักงาน");
        fill(dialog, "จำนวนวัน", "10");
        fill(dialog, "เหตุผลและหลักฐานที่ตรวจสอบ", "ตรวจสอบจากสมุดลาเดิมแล้ว");

        expect(await within(dialog).findByText("สิทธิรวมสูงสุด 20 วัน ระบบเพิ่มให้ได้ 8 วัน")).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("button", { name: "เพิ่มยอดลาสะสมเดิม" }));

        await waitFor(() => expect(grantLeaveCarryCredit).toHaveBeenCalledWith(expect.objectContaining({ days: 10 })));
    });

    it("keeps an old personal credit visible, read-only and out of the completeness check", async () => {
        vi.mocked(fetchLeaveCarryCreditOverview).mockResolvedValue({
            ...overview,
            credits: [{ ...credit, leaveType: "PERSONAL", isEditable: false }],
        });
        renderManagement();

        expect(await screen.findByText("ลากิจ +5 วัน")).toBeInTheDocument();
        expect(within(screen.getByRole("table")).getByText("อ่านอย่างเดียว")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /แก้ไขยอดลาสะสมเดิม/ })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "เพิ่มยอดลาสะสมเดิมให้ สมชาย ใจดี" })).toBeEnabled();
    });

    it("marks an employee with a vacation credit as complete", async () => {
        renderManagement();
        expect(await screen.findByRole("button", { name: "สมชาย ใจดี มียอดลาสะสมเดิมแล้ว" })).toBeDisabled();
    });

    it("warns without blocking when the target is the current user", async () => {
        renderManagement();
        const dialog = await openGrantFor("ผู้ดูแล ระบบ");

        expect(within(dialog).getByRole("alert")).toHaveTextContent("คุณกำลังบันทึกยอดลาสะสมเดิมให้ตนเอง");
        expect(within(dialog).getByRole("button", { name: "เพิ่มยอดลาสะสมเดิม" })).toBeEnabled();
    });

    it("blocks a second grant and points to correction", async () => {
        vi.mocked(fetchLeaveCarryCreditPreview).mockResolvedValue(preview({
            existingCredit: { ...credit, employeeId: 43, leaveType: "VACATION" },
        }));
        renderManagement();
        const dialog = await openGrantFor("สมหญิง รักงาน");

        fill(dialog, "จำนวนวัน", "1");

        expect(await within(dialog).findByText(/มียอดลาสะสมเดิมแล้ว/)).toBeInTheDocument();
        expect(within(dialog).getByRole("button", { name: "เพิ่มยอดลาสะสมเดิม" })).toBeDisabled();
    });

    it("shows preview and save failures as safe Thai messages", async () => {
        vi.mocked(fetchLeaveCarryCreditPreview).mockRejectedValue(new Error("เพิ่มยอดลาสะสมเดิมได้เฉพาะพนักงานที่ยังปฏิบัติงานอยู่"));
        vi.mocked(grantLeaveCarryCredit).mockRejectedValue(new Error("เคยเพิ่มยอดลาสะสมเดิมประเภทนี้ให้พนักงานคนนี้แล้ว"));
        renderManagement();
        const dialog = await openGrantFor("สมหญิง รักงาน");

        fill(dialog, "จำนวนวัน", "1");
        expect(await within(dialog).findByText("เพิ่มยอดลาสะสมเดิมได้เฉพาะพนักงานที่ยังปฏิบัติงานอยู่")).toBeInTheDocument();

        fill(dialog, "เหตุผลและหลักฐานที่ตรวจสอบ", "ตรวจสอบจากสมุดลาเดิมแล้ว");
        fireEvent.click(within(dialog).getByRole("button", { name: "เพิ่มยอดลาสะสมเดิม" }));

        expect(await within(dialog).findByRole("alert")).toHaveTextContent("เคยเพิ่มยอดลาสะสมเดิมประเภทนี้ให้พนักงานคนนี้แล้ว");
        expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("shows the read-only revision history oldest first in the edit dialog", async () => {
        vi.mocked(fetchLeaveCarryCreditPreview).mockResolvedValue(preview({ employeeId: 42, existingCredit: credit }));
        renderManagement();
        fireEvent.click(await screen.findByRole("button", { name: "แก้ไขยอดลาสะสมเดิมของ สมชาย ใจดี" }));
        const dialog = await screen.findByRole("dialog");

        const history = within(dialog).getByRole("region", { name: "ประวัติการบันทึกและแก้ไข" });
        const entries = within(history).getAllByRole("listitem");
        expect(entries).toHaveLength(2);
        expect(entries[0]).toHaveTextContent("บันทึกครั้งแรก");
        expect(entries[0]).toHaveTextContent("6 วัน");
        expect(entries[0]).toHaveTextContent("บันทึกจากสมุดลาฉบับเก่า");
        expect(entries[0]).not.toHaveTextContent("เหตุผลการแก้ไข");
        expect(entries[1]).toHaveTextContent("แก้ไขครั้งที่ 1");
        expect(entries[1]).toHaveTextContent("เจ้าหน้าที่บุคคล");
        expect(entries[1]).toHaveTextContent("เหตุผลการแก้ไข: พบเอกสารฉบับแก้ไข");
        expect(within(history).queryByRole("textbox")).not.toBeInTheDocument();
        expect(within(history).queryByRole("button")).not.toBeInTheDocument();
    });

    it("requires a correction reason and updates the current-year credit", async () => {
        vi.mocked(fetchLeaveCarryCreditPreview).mockResolvedValue(preview({
            employeeId: 42,
            leaveType: "VACATION",
            existingCredit: credit,
            effectiveEntitlementBeforeDays: 11,
            effectiveEntitlementAfterDays: 10,
            addedDays: 4,
        }));
        renderManagement();
        fireEvent.click(await screen.findByRole("button", { name: "แก้ไขยอดลาสะสมเดิมของ สมชาย ใจดี" }));
        const dialog = await screen.findByRole("dialog");

        expect(within(dialog).queryByRole("combobox")).not.toBeInTheDocument();
        fill(dialog, "จำนวนวัน", "4");
        fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกการแก้ไข" }));
        expect(await within(dialog).findByText(/กรุณาระบุเหตุผลการแก้ไข/)).toBeInTheDocument();
        expect(updateLeaveCarryCredit).not.toHaveBeenCalled();

        fill(dialog, "เหตุผลการแก้ไข", "บันทึกจำนวนวันผิด");
        fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกการแก้ไข" }));

        await waitFor(() => expect(updateLeaveCarryCredit).toHaveBeenCalledWith({
            carryCreditId: "credit-1",
            days: 4,
            reason: "ตรวจสอบจากสมุดลาเดิมแล้ว",
            correctionReason: "บันทึกจำนวนวันผิด",
        }));
    });
});

describe("LeaveCarryCreditManagement pagination scroll", () => {
    // 30 employees with 25 per page give two pages.
    const manyEmployees: LeaveCarryCreditOverview = {
        year: 2027,
        employees: Array.from({ length: 30 }, (_, index) => ({
            id: 100 + index,
            name: `พนักงาน${index + 1} ทดสอบ`,
            departmentName: "งานกลาง",
            position: "เจ้าหน้าที่",
        })),
        credits: [],
    };
    let scrollIntoView: Mock<(arg?: boolean | ScrollIntoViewOptions) => void>;

    function getCard(): HTMLElement {
        const card = screen.getByText("เพิ่มยอดลาสะสมเดิม").closest<HTMLElement>("[data-slot='card']");
        if (!card) throw new Error("missing carry credit card");
        return card;
    }

    beforeEach(() => {
        scrollIntoView = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
        Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
            value: scrollIntoView,
            configurable: true,
        });
        vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
        vi.mocked(fetchLeaveCarryCreditOverview).mockResolvedValue(manyEmployees);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("changes page and scrolls the employee card from the next control", async () => {
        renderManagement();
        fireEvent.click(await screen.findByRole("button", { name: "ไปยังหน้าถัดไป" }));

        expect(screen.getByRole("button", { name: "ไปยังหน้า 2" })).toHaveAttribute("aria-current", "page");
        expect(screen.getByText("พนักงาน26 ทดสอบ")).toBeInTheDocument();
        const card = getCard();
        expect(card).toHaveClass(...DASHBOARD_SCROLL_ANCHOR_CLASS.split(" "));
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(card);
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    });

    it("does not scroll when search resets the list to page 1", async () => {
        renderManagement();
        fireEvent.click(await screen.findByRole("button", { name: "ไปยังหน้า 2" }));
        scrollIntoView.mockClear();

        fireEvent.change(screen.getByRole("searchbox", { name: "ค้นหาพนักงาน" }), {
            target: { value: "พนักงาน1" },
        });

        expect(screen.getByText("พนักงาน1 ทดสอบ")).toBeInTheDocument();
        expect(screen.queryByRole("navigation", { name: "การแบ่งหน้า" })).not.toBeInTheDocument();
        expect(scrollIntoView).not.toHaveBeenCalled();
    });
});
