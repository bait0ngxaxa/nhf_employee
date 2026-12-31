import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiGet } from "@/lib/client/api-client";
import { chooseLeaveDate, requestedLeaveDates } from "@/__tests__/helpers/leave-calendar";
import { LeaveRequestForm } from "./dashboard/LeaveRequestForm";
import { LiffLeaveRequestForm } from "./liff/LiffLeaveRequestForm";
import { API_ROUTES } from "@/lib/ssot/routes";
import type { HolidayReference } from "../schemas/holiday-reference";

vi.mock("@/lib/client/api-client", () => ({ apiGet: vi.fn() }));
vi.mock("./dashboard/api", () => ({ submitLeaveRequest: vi.fn() }));
vi.mock("./liff/api", () => ({ submitLiffLeaveRequest: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const data: HolidayReference = { revision: "fixture", year: 2026, events: [
    { date: "2026-11-02", name: "วันหยุดทดสอบ", classification: "unverified" },
    { date: "2026-11-02", name: "อีกหนึ่งวันสำคัญ", classification: "observance" },
    { date: "2026-11-05", name: "วันหยุดจริง", classification: "public-holiday" },
    { date: "2026-11-07", name: "วันสำคัญสุดสัปดาห์", classification: "unverified" },
] };
const success = (): Awaited<ReturnType<typeof apiGet>> => ({ success: true, data, status: 200, requestId: "test" });
const tray = (): HTMLElement => screen.getByTestId("leave-date-tray");
const slotButton = (name: "วันเริ่มต้น" | "วันสิ้นสุด"): HTMLElement => within(tray()).getByRole("button", { name: new RegExp(`^${name}`) });
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");

describe.each(["dashboard", "liff"] as const)("%s primary date calendar", (channel) => {
    const onClose = vi.fn();
    function mount(): void {
        const quotas = [{ id: "quota", employeeId: 1, year: 2026, leaveType: "SICK" as const, totalDays: 30, usedDays: 0, carryBalanceDays: 0, carryCreditDays: 0, effectiveTotalDays: 30, remainingDays: 30 }];
        render(<SWRConfig value={{ provider: () => new Map() }}>
            {channel === "dashboard" ? <LeaveRequestForm open quotas={quotas} onCancel={onClose} onSuccess={vi.fn()} />
                : <LiffLeaveRequestForm open quotas={quotas} onOpenChange={onClose} onSuccess={vi.fn()} />}
        </SWRConfig>);
    }
    beforeEach(() => {
        vi.clearAllMocks(); vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-10-31T18:00:00Z"));
        vi.stubEnv("NEXT_PUBLIC_FEATURE_LEAVE", "true");
        Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
        vi.mocked(apiGet).mockResolvedValue(success());
    });
    afterEach(() => {
        vi.useRealTimers(); vi.unstubAllEnvs();
        vi.restoreAllMocks();
        if (originalScrollIntoView) Object.defineProperty(Element.prototype, "scrollIntoView", originalScrollIntoView);
        else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });

    it("renders directly in Bangkok month with Thai BE caption and the authenticated reference channel", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        expect(screen.getByRole("grid", { name: "พฤศจิกายน 2569" })).toBeInTheDocument();
        expect(screen.queryByText("ดูปฏิทินวันหยุด")).not.toBeInTheDocument();
        expect(document.querySelector('input[type="date"]')).toBeNull();
        await screen.findByText(/รายการวันหยุดทั้งปี/);
        expect(apiGet).toHaveBeenCalledWith(`${channel === "liff" ? API_ROUTES.line.leaveHolidays : API_ROUTES.leave.holidays}?year=2026`, expect.objectContaining(channel === "liff" ? { skipAuthRefresh: true } : { cache: "no-store" }));
        const annual = document.querySelector("details");
        expect(annual).not.toHaveAttribute("open");
    });

    it("explains in the legend which marked days can be boundaries", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        const legend = screen.getByRole("list", { name: "ความหมายของสัญลักษณ์ในปฏิทิน" });
        expect(within(legend).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
            "วันหยุด · เป็นวันเริ่ม/สิ้นสุดไม่ได้ อยู่กลางช่วงได้", "วันสำคัญ · เลือกได้", "ยังไม่ยืนยันประเภท · เลือกได้", "เสาร์–อาทิตย์",
        ]);
        const section = screen.getByRole("region", { name: "เลือกวันที่ลา" });
        expect(section).not.toHaveTextContent("ใช้อ้างอิงเท่านั้น");
        expect(section).not.toHaveTextContent("ไม่มีผลต่อการนับวันลา");
        expect([...section.querySelectorAll("p")].filter((node) => !node.textContent?.trim())).toEqual([]);
        expect(screen.getByRole("button", { name: /^5 พฤศจิกายน/ })).toHaveAccessibleName("5 พฤศจิกายน 2569 · วันหยุดจริง (วันหยุดตาม Google) · เลือกเป็นวันเริ่มต้นหรือสิ้นสุดไม่ได้ ลาคร่อมได้");
    });

    it("answers a public holiday with its name and quick fixes, and a fix selects and moves focus to the active slot", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-04");
        chooseLeaveDate("2026-11-05");
        const alert = within(tray()).getByRole("alert");
        expect(alert).toHaveTextContent("พฤ. 5 พ.ย. · วันหยุดจริง");
        expect(alert).toHaveTextContent("วันหยุดนักขัตฤกษ์ เลือกเป็นวันสิ้นสุดไม่ได้ · ลาคร่อมวันนี้ได้ โดยเลือกวันทำงานเป็นวันสิ้นสุด ระบบไม่นับวันหยุดเป็นวันลา");
        expect(within(alert).getAllByRole("button").map((button) => button.textContent)).toEqual(["สิ้นสุด พ. 4 พ.ย.", "สิ้นสุด ศ. 6 พ.ย."]);
        expect(screen.queryByRole("dialog", { name: "ข้อมูลวันหยุด" })).toBeNull();
        fireEvent.click(within(alert).getByRole("button", { name: "สิ้นสุด ศ. 6 พ.ย." }));
        expect(within(tray()).queryByRole("alert")).toBeNull();
        expect(slotButton("วันสิ้นสุด")).toHaveFocus();
        expect(slotButton("วันสิ้นสุด")).toHaveTextContent("ศ. 6 พ.ย.");
        expect(tray()).toHaveTextContent("วันที่ในคำขอ: พ. 4 พ.ย. – ศ. 6 พ.ย. 2569 · ลา 2 วัน");
        expect(tray()).toHaveTextContent("ไม่นับ พฤ. 5 พ.ย. วันหยุดจริง");
    });

    it("treats a non-working day before the start as a new start, and the fix restarts the range", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-10");
        chooseLeaveDate("2026-11-11");
        chooseLeaveDate("2026-11-08");
        const alert = within(tray()).getByRole("alert");
        expect(alert).toHaveTextContent("เลือกเป็นวันเริ่มต้นไม่ได้ · กรุณาเลือกวันทำงาน (จันทร์–ศุกร์ที่ไม่ใช่วันหยุด)");
        expect(within(alert).getAllByRole("button").map((button) => button.textContent)).toEqual(["เริ่ม จ. 9 พ.ย.", "กลับไปใช้ 10–11 พ.ย."]);
        fireEvent.click(within(alert).getByRole("button", { name: "เริ่ม จ. 9 พ.ย." }));
        expect(slotButton("วันเริ่มต้น")).toHaveTextContent("จ. 9 พ.ย.");
        expect(slotButton("วันสิ้นสุด")).toHaveTextContent("กำลังเลือก…");
        expect(slotButton("วันสิ้นสุด")).toHaveFocus();
        expect(screen.getByRole("button", { name: "คืนค่าวันที่เดิม" })).toBeInTheDocument();
    });

    it("names the way back beside the quick fixes, and only while the rejection is shown", async () => {
        vi.setSystemTime(new Date("2026-11-02T12:00:00+07:00"));
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        const buttons = () => within(within(tray()).getByRole("alert")).getAllByRole("button").map((button) => button.textContent);
        chooseLeaveDate("2026-11-05");
        expect(buttons()).toEqual(["ใช้ ศ. 6 พ.ย.", "กลับไปใช้ จ. 2 พ.ย."]);
        expect(screen.queryByRole("button", { name: "คืนค่าวันที่เดิม" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "เดือนถัดไป" }));
        expect(screen.queryByRole("button", { name: /^กลับไปใช้/ })).toBeNull();
        expect(screen.getByRole("button", { name: "คืนค่าวันที่เดิม" })).toBeInTheDocument();
        chooseLeaveDate("2026-12-05");
        fireEvent.click(screen.getByRole("button", { name: "กลับไปใช้ จ. 2 พ.ย." }));
        expect(screen.getByRole("region", { name: "เลือกวันที่ลา" })).toHaveAttribute("data-calendar-month", "2026-11");
        expect(requestedLeaveDates()).toHaveTextContent("จ. 2 พ.ย. 2569 · ลา 1 วัน");
        expect(document.activeElement).toHaveTextContent("จ. 2 พ.ย. 2569 · ลา 1 วัน");

        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-10"); chooseLeaveDate("2026-11-12");
        fireEvent.click(slotButton("วันเริ่มต้น"));
        chooseLeaveDate("2026-11-08");
        expect(buttons()).toEqual(["เริ่ม จ. 9 พ.ย.", "กลับไปใช้ 10–12 พ.ย."]);
        // Only the kept end is marked: the empty start must not select every day before it.
        expect(document.querySelectorAll('[data-day] button[aria-pressed="true"]')).toHaveLength(1);
        expect(screen.getByRole("button", { name: /^12 พฤศจิกายน/ })).toHaveAttribute("aria-pressed", "true");
        fireEvent.click(screen.getByRole("button", { name: "กลับไปใช้ 10–12 พ.ย." }));
        expect(requestedLeaveDates()).toHaveTextContent("อ. 10 พ.ย. – พฤ. 12 พ.ย. 2569 · ลา 3 วัน");
    });

    it("does not offer to go back to a date that cannot be requested", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        chooseLeaveDate("2026-11-05");
        expect(screen.queryByRole("button", { name: /^กลับไปใช้/ })).toBeNull();
        expect(screen.getByRole("button", { name: "คืนค่าวันที่เดิม" })).toBeInTheDocument();
    });

    it("answers a weekend click, shows the month of a fix and clears the answer on navigation", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        chooseLeaveDate("2026-11-08");
        expect(within(tray()).getByRole("alert")).toHaveTextContent("อา. 8 พ.ย. · วันหยุดสุดสัปดาห์");
        expect(within(tray()).getByRole("alert")).toHaveTextContent("เลือกเป็นวันที่ลาไม่ได้ · กรุณาเลือกวันทำงาน (จันทร์–ศุกร์ที่ไม่ใช่วันหยุด)");
        fireEvent.click(screen.getByRole("button", { name: "เดือนก่อนหน้า" }));
        expect(within(tray()).queryByRole("alert")).toBeNull();
        chooseLeaveDate("2026-10-31");
        fireEvent.click(within(tray()).getByRole("button", { name: "ใช้ จ. 2 พ.ย." }));
        expect(screen.getByRole("region", { name: "เลือกวันที่ลา" })).toHaveAttribute("data-calendar-month", "2026-11");
        expect(tray()).toHaveTextContent("วันที่ในคำขอ: จ. 2 พ.ย. 2569 · ลา 1 วัน");
    });

    it("previews the range for pointer users only and drops it when the pointer leaves", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-04");
        const end = screen.getByRole("button", { name: /^9 พฤศจิกายน/ });
        fireEvent.mouseEnter(end);
        const preview = screen.getByText("ตัวอย่าง: พ. 4 พ.ย. – จ. 9 พ.ย. · 3 วันทำงาน · ไม่นับ พฤ. 5 พ.ย. วันหยุดจริง, เสาร์–อาทิตย์ 2 วัน");
        expect(preview).toHaveAttribute("aria-hidden", "true");
        expect(preview.closest("[aria-live]")).toBeNull();
        fireEvent.mouseLeave(screen.getByRole("grid").closest(".rdp-root, div[class*='pb-2']") ?? end);
        expect(screen.queryByText(/^ตัวอย่าง:/)).toBeNull();
    });

    it("names at most two holidays in the tray and all of them in the review", async () => {
        vi.mocked(apiGet).mockResolvedValue({ success: true, status: 200, requestId: "long", data: { year: 2026, revision: "long",
            events: [4, 5, 10, 12].map((date) => ({ date: `2026-11-${String(date).padStart(2, "0")}`, name: `วันหยุด ${date}`, classification: "public-holiday" })) } });
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัว" } });
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-03");
        const skipped = "ไม่นับ พ. 4 พ.ย. วันหยุด 4, พฤ. 5 พ.ย. วันหยุด 5 และวันหยุดอีก 2 วัน, เสาร์–อาทิตย์ 2 วัน";
        fireEvent.mouseEnter(screen.getByRole("button", { name: /^13 พฤศจิกายน/ }));
        expect(screen.getByText(/^ตัวอย่าง:/)).toHaveTextContent(`· 5 วันทำงาน · ${skipped}`);
        chooseLeaveDate("2026-11-13");
        expect(screen.getByText(/^ไม่นับ/)).toHaveTextContent(skipped);
        fireEvent.click(screen.getByRole("button", { name: "ตรวจสอบคำขอ" }));
        expect(await screen.findByRole("region", { name: "วิธีคำนวณวันลา" })).toHaveTextContent(
            "พ. 4 พ.ย. วันหยุด 4, พฤ. 5 พ.ย. วันหยุด 5, อ. 10 พ.ย. วันหยุด 10, พฤ. 12 พ.ย. วันหยุด 124 วัน");
    });

    it("keeps the tray sticky inside a card that never clips it", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        expect(tray()).toHaveClass("sticky");
        const section = screen.getByRole("region", { name: "เลือกวันที่ลา" });
        for (let node = tray().parentElement; node && node !== section.parentElement; node = node.parentElement) {
            expect(node.className).not.toMatch(/overflow-/);
        }
    });

    it.each([false, true])("keeps only the status and the slots in the tray, between the grid and the scrolling rest (multi-day: %s)", async (multiDay) => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        if (multiDay) fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-03");
        if (multiDay) chooseLeaveDate("2026-11-04");
        else expect(tray()).toHaveTextContent(/^วันที่ในคำขอ: อ\. 3 พ\.ย\. 2569 · ลา 1 วัน$/);
        expect(within(tray()).queryAllByRole("button").map((button) => button.textContent)).toEqual(multiDay ? ["วันเริ่มต้นอ. 3 พ.ย.", "วันสิ้นสุดพ. 4 พ.ย."] : []);
        expect(screen.getByText("วันที่ในคำขอ:")).toHaveClass("sr-only");
        const periods = screen.queryByRole("radiogroup", { name: "ช่วงเวลา" });
        expect(periods === null).toBe(multiDay);
        const parts = [
            screen.getByRole("group", { name: "จำนวนวันลา" }), screen.getByRole("grid"), tray(), ...(periods ? [periods] : []),
            screen.getByRole("list", { name: "ความหมายของสัญลักษณ์ในปฏิทิน" }),
        ];
        parts.slice(1).forEach((part, index) => {
            expect(parts[index].compareDocumentPosition(part)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        });
        expect(tray().querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
    });

    it("moves focus to the status after a quick fix for a single day", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        chooseLeaveDate("2026-11-05");
        fireEvent.click(within(tray()).getByRole("button", { name: "ใช้ ศ. 6 พ.ย." }));
        expect(within(tray()).queryByRole("alert")).toBeNull();
        expect(tray()).toContainElement(document.activeElement as HTMLElement);
        expect(document.activeElement).toHaveTextContent("ศ. 6 พ.ย. 2569 · ลา 1 วัน");
    });

    it.each(["sticky", "static"])("keeps a rejected day clear of the tray itself, not of what follows it (%s)", async (position) => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        tray().style.position = position;
        vi.spyOn(tray(), "getBoundingClientRect").mockReturnValue({ ...new DOMRect(), height: 284 });
        const margins = new Map<Element, string>();
        vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
            margins.set(this, (this as HTMLElement).style.scrollMarginBottom);
        });
        chooseLeaveDate("2026-11-05");
        const day = document.querySelector('[data-day="2026-11-05"]');
        if (!day) throw new Error("Day missing");
        expect(margins.get(day)).toBe(position === "sticky" ? "284px" : "");
        // Beside the grid the tray may be scrolled away, so it is brought back first.
        expect(margins.has(tray())).toBe(position === "static");
    });

    it("brings the tray into view and focuses the active slot when a submitted form has an incomplete range", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัว" } });
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        expect(tray()).toHaveTextContent("แตะวันทำงานในปฏิทินเพื่อเลือกวันเริ่มต้น");
        chooseLeaveDate("2026-11-06");
        expect(tray()).toHaveTextContent("เลือกวันสิ้นสุด · วันหยุดอยู่กลางช่วงลาได้ และไม่นับเป็นวันลา");
        expect(slotButton("วันสิ้นสุด")).toHaveAttribute("aria-pressed", "true");
        const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
        const button = screen.getByRole("button", { name: "เลือกวันลาก่อน" });
        expect(button).toBeDisabled();
        // The button no longer reaches this guard, so the form is submitted directly.
        fireEvent.submit(button.closest("form") as HTMLFormElement);
        expect(await screen.findByText("เลือกวันที่ลาให้ครบ หรือกด “คืนค่าวันที่เดิม” ก่อนตรวจสอบคำขอ")).toBeInTheDocument();
        expect(scroll.mock.contexts).toContain(tray());
        expect(slotButton("วันสิ้นสุด")).toHaveFocus();
        expect(screen.queryByRole("group", { name: "ตรวจสอบคำขอลา" })).toBeNull();
    });

    it("edits only the start through its slot", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-03");
        chooseLeaveDate("2026-11-04");
        expect(tray()).toHaveTextContent("แตะช่องวันที่ด้านบนเพื่อแก้เฉพาะวันนั้น");
        fireEvent.click(slotButton("วันเริ่มต้น"));
        expect(slotButton("วันเริ่มต้น")).toHaveAttribute("aria-pressed", "true");
        chooseLeaveDate("2026-11-02");
        expect(tray()).toHaveTextContent("วันที่ในคำขอ: จ. 2 พ.ย. – พ. 4 พ.ย. 2569 · ลา 3 วัน");
        expect(slotButton("วันสิ้นสุด")).toHaveAttribute("aria-pressed", "true");
    });

    it("jumps month and BE year without committing dates or losing incomplete ranges", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        const month = screen.getByRole("combobox", { name: "เลือกเดือน" });
        const year = screen.getByRole("combobox", { name: "เลือกปี พ.ศ." });
        expect(within(month).getByRole("option", { name: "มกราคม" })).toHaveValue("0");
        expect(within(year).getAllByRole("option").map((option) => option.textContent)).toEqual(["2569", "2570", "2571"]);
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-06");
        fireEvent.change(month, { target: { value: "11" } });
        expect(screen.getByRole("region", { name: "เลือกวันที่ลา" })).toHaveAttribute("data-calendar-month", "2026-12");
        fireEvent.change(year, { target: { value: "2028" } });
        expect(screen.getByRole("region", { name: "เลือกวันที่ลา" })).toHaveAttribute("data-calendar-month", "2028-12");
        expect(slotButton("วันเริ่มต้น")).toHaveTextContent("ศ. 6 พ.ย.");
        expect(slotButton("วันสิ้นสุด")).toHaveTextContent("กำลังเลือก…");
        expect(screen.queryByText(/วันที่ในคำขอ:/)).toBeNull();
        expect(screen.getByRole("button", { name: "เดือนถัดไป" })).toHaveAttribute("aria-disabled", "true");
        fireEvent.click(screen.getByRole("button", { name: "เดือนถัดไป" }));
        expect(screen.getByRole("region", { name: "เลือกวันที่ลา" })).toHaveAttribute("data-calendar-month", "2028-12");
        fireEvent.click(screen.getByRole("button", { name: "คืนค่าวันที่เดิม" }));
        expect(screen.getByRole("region", { name: "เลือกวันที่ลา" })).toHaveAttribute("data-calendar-month", "2026-11");
        expect(requestedLeaveDates()).toHaveTextContent("อา. 1 พ.ย. 2569");
    });

    it("returns to the committed month on restore without interrupting draft browsing", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        chooseLeaveDate("2026-11-02");
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        vi.mocked(apiGet).mockResolvedValueOnce({ success: true, status: 200, requestId: "next",
            data: { year: 2027, revision: "next", events: [{ date: "2027-01-01", name: "ปีใหม่", classification: "public-holiday" }] } });
        chooseLeaveDate("2027-01-04");
        await screen.findByText(/รายการวันหยุดทั้งปี 2570/);
        chooseLeaveDate("2027-01-04");
        expect(screen.getByRole("region", { name: "เลือกวันที่ลา" })).toHaveAttribute("data-calendar-month", "2027-01");
        fireEvent.click(screen.getByRole("button", { name: "คืนค่าวันที่เดิม" }));
        expect(screen.queryByRole("button", { name: "คืนค่าวันที่เดิม" })).toBeNull();
        expect(slotButton("วันสิ้นสุด")).toHaveFocus();
        expect(screen.getByRole("region", { name: "เลือกวันที่ลา" })).toHaveAttribute("data-calendar-month", "2026-11");
        expect(screen.getByRole("button", { name: /^2 พฤศจิกายน/ })).toHaveAttribute("aria-pressed", "true");
    });

    it("returns to the committed month after review without resetting form values", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        chooseLeaveDate("2026-11-02");
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัว" } });
        fireEvent.click(screen.getByRole("button", { name: "เดือนถัดไป" }));
        fireEvent.click(screen.getByRole("button", { name: "เดือนถัดไป" }));
        fireEvent.click(screen.getByRole("button", { name: "ตรวจสอบคำขอ" }));
        await screen.findByRole("group", { name: "ตรวจสอบคำขอลา" });
        fireEvent.click(screen.getByRole("button", { name: "แก้ไข" }));
        expect(screen.getByRole("region", { name: "เลือกวันที่ลา" })).toHaveAttribute("data-calendar-month", "2026-11");
        expect(screen.getByLabelText(/^เหตุผลการลา/)).toHaveValue("พักรักษาตัว");
        expect(requestedLeaveDates()).toHaveTextContent("จ. 2 พ.ย. 2569");
    });

    it("closes without a discard prompt after clicking the unchanged committed day", async () => {
        vi.setSystemTime(new Date("2026-11-02T12:00:00+07:00"));
        const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        chooseLeaveDate("2026-11-02");
        fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(confirm).not.toHaveBeenCalled();
        expect(onClose).toHaveBeenCalledOnce();
    });

    it.each([false, true])("commits as soon as the dates are complete and offers restore only for an unfinished range (multi-day: %s)", async (multiDay) => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        if (multiDay) fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-03");
        if (multiDay) {
            expect(screen.getByRole("button", { name: "คืนค่าวันที่เดิม" })).toBeInTheDocument();
            chooseLeaveDate("2026-11-04");
        }
        expect(screen.queryByRole("button", { name: "ยืนยันวันที่ลา" })).toBeNull();
        expect(screen.queryByRole("button", { name: "คืนค่าวันที่เดิม" })).toBeNull();
        expect(tray()).toHaveTextContent(multiDay ? "วันที่ในคำขอ: อ. 3 พ.ย. – พ. 4 พ.ย. 2569 · ลา 2 วัน" : "วันที่ในคำขอ: อ. 3 พ.ย. 2569 · ลา 1 วัน");
        expect(requestedLeaveDates().closest("[aria-live]")).toHaveAttribute("aria-live", "polite");

        if (multiDay) {
            fireEvent.click(slotButton("วันเริ่มต้น"));
            chooseLeaveDate("2026-11-06");
            fireEvent.click(screen.getByRole("button", { name: "คืนค่าวันที่เดิม" }));
            expect(tray()).toHaveTextContent("วันที่ในคำขอ: อ. 3 พ.ย. – พ. 4 พ.ย. 2569 · ลา 2 วัน");
        }
    });

    it("selects observances, explains that they count and does not block rapid range selection", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        chooseLeaveDate("2026-11-02");
        expect(tray()).toHaveTextContent("จ. 2 พ.ย. อีกหนึ่งวันสำคัญ เป็นวันสำคัญ ไม่ใช่วันหยุด จึงนับเป็นวันลา");
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-02");
        chooseLeaveDate("2026-11-05");
        expect(screen.getByRole("button", { name: /^5 พฤศจิกายน/ })).toHaveAttribute("aria-disabled", "true");
        chooseLeaveDate("2026-11-06");
        expect(screen.getByRole("button", { name: /^4 พฤศจิกายน/ })).toHaveAttribute("aria-pressed", "true");
        expect(tray()).toHaveTextContent("วันที่ในคำขอ: จ. 2 พ.ย. – ศ. 6 พ.ย. 2569 · ลา 4 วัน");
        expect(tray()).toHaveTextContent("ไม่นับ พฤ. 5 พ.ย. วันหยุดจริง");
        expect(onClose).not.toHaveBeenCalled();
    });

    it("names a weekend event without selecting it, and keeps the request behind pending dates", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        chooseLeaveDate("2026-11-02");
        chooseLeaveDate("2026-11-07");
        const weekend = screen.getByRole("button", { name: /^7 พฤศจิกายน/ });
        expect(weekend).toHaveAttribute("aria-disabled", "true");
        expect(weekend).toHaveAttribute("aria-pressed", "false");
        expect(within(tray()).getByRole("alert")).toHaveTextContent("ส. 7 พ.ย. · วันสำคัญสุดสัปดาห์ (ตรงวันเสาร์–อาทิตย์)");
        expect(screen.getByRole("button", { name: /^2 พฤศจิกายน/ })).toHaveAttribute("aria-pressed", "false");
        fireEvent.click(screen.getByRole("button", { name: "เดือนถัดไป" }));
        expect(tray()).not.toHaveTextContent("วันที่ในคำขอ:");
        expect(tray()).toHaveTextContent("แตะวันทำงานในปฏิทินเพื่อเลือกวันที่ลา");
        fireEvent.click(screen.getByText(/รายการวันหยุดทั้งปี/));
        fireEvent.click(screen.getByRole("button", { name: "คืนค่าวันที่เดิม" }));
        expect(tray()).toHaveTextContent("วันที่ในคำขอ: จ. 2 พ.ย. 2569 · ลา 1 วัน");
    });

    it("highlights Friday through Monday including weekends, charges two days and preserves Step 2 round trip", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัว" } });
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-06"); chooseLeaveDate("2026-11-09");
        expect(screen.getByRole("button", { name: /^7 พฤศจิกายน/ })).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByRole("button", { name: /^8 พฤศจิกายน/ })).toHaveAttribute("aria-pressed", "true");
        expect(tray()).toHaveTextContent("ศ. 6 พ.ย. – จ. 9 พ.ย. 2569 · ลา 2 วัน");
        expect(tray()).toHaveTextContent("ไม่นับ เสาร์–อาทิตย์ 2 วัน");
        fireEvent.click(screen.getByRole("button", { name: "ตรวจสอบคำขอ" }));
        const review = await screen.findByRole("group", { name: "ตรวจสอบคำขอลา" });
        expect(review).toHaveTextContent("28 วัน");
        fireEvent.click(screen.getByRole("button", { name: "แก้ไข" }));
        expect(screen.getByRole("button", { name: /^6 พฤศจิกายน/ })).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByLabelText(/^เหตุผลการลา/)).toHaveValue("พักรักษาตัว");
        chooseLeaveDate("2026-11-10");
        expect(requestedLeaveDates()).toHaveTextContent("ศ. 6 พ.ย. – อ. 10 พ.ย. 2569 · ลา 3 วัน");
    });

    it("rejects cross-year drafts and never commits a day of a year without reference data", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/); fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-12-31");
        vi.mocked(apiGet).mockResolvedValueOnce({ success: true, status: 200, requestId: "next",
            data: { year: 2027, revision: "next", events: [{ date: "2027-01-01", name: "ปีใหม่", classification: "public-holiday" }] } });
        chooseLeaveDate("2027-01-04");
        await screen.findByText(/รายการวันหยุดทั้งปี 2570/);
        chooseLeaveDate("2027-01-04");
        expect(screen.getByText(/ไม่สามารถลาข้ามปี/)).toBeInTheDocument();
        expect(screen.queryByText(/วันที่ในคำขอ:/)).toBeNull();
        expect(screen.getByRole("button", { name: "คืนค่าวันที่เดิม" })).toBeInTheDocument();
        // The transport answers 2028 with the 2026 calendar, so that year has no usable data.
        chooseLeaveDate("2028-01-04");
        expect(await screen.findByText(/กรุณาเลือกปีที่มีข้อมูล/)).toBeInTheDocument();
        expect(within(screen.getByRole("combobox", { name: "เลือกปี พ.ศ." })).queryByRole("option", { name: "2572" })).toBeNull();
        expect(vi.mocked(apiGet).mock.calls.every(([url]) => !String(url).includes("year=2029"))).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "วันเดียว" }));
        chooseLeaveDate("2028-01-04");
        expect(requestedLeaveDates()).not.toHaveTextContent("2571");
    }, 20000);

    it.each([false, true])("blocks selection during unavailable/incomplete reference data (%s), with retry", async (incomplete) => {
        vi.mocked(apiGet).mockResolvedValueOnce({ success: false, error: "Unavailable", errorThai: "Unavailable", code: "NETWORK_ERROR", ...(incomplete ? { details: { code: "HOLIDAY_DATA_INCOMPLETE" } } : {}) });
        mount(); await screen.findByText(/กรุณาเลือกปีที่มีข้อมูล/);
        chooseLeaveDate("2026-11-02");
        expect(screen.queryByText(/· ลา .* วัน/)).toBeNull();
        expect(screen.getByRole("button", { name: "ตรวจสอบคำขอ" })).toBeDisabled();
        fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
        await screen.findByText(/รายการวันหยุดทั้งปี/);
        expect(apiGet).toHaveBeenCalledTimes(2);
        chooseLeaveDate("2026-11-02");
        expect(requestedLeaveDates()).toHaveTextContent("· ลา 1 วัน");
    });

    it.each([["ครึ่งเช้า", "ครึ่งวันเช้า"], ["ครึ่งบ่าย", "ครึ่งวันบ่าย"]])("offers %s below the tray and keeps the quota preview functional", async (option, period) => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/); chooseLeaveDate("2026-11-03");
        const periods = screen.getByRole("radiogroup", { name: "ช่วงเวลา" });
        expect(within(periods).getByRole("radio", { name: "เต็มวัน" })).toBeChecked();
        fireEvent.click(within(periods).getByRole("radio", { name: option }));
        expect(within(periods).getByRole("radio", { name: option })).toBeChecked();
        expect(requestedLeaveDates()).toHaveTextContent("· ลา 0.5 วัน");
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัว" } });
        fireEvent.click(screen.getByRole("button", { name: "ตรวจสอบคำขอ" }));
        const review = await screen.findByRole("group", { name: "ตรวจสอบคำขอลา" });
        expect(review).toHaveTextContent(period);
        expect(review).toHaveTextContent("29.5 วัน");
    });

    it.each([
        ["2026-12-29T12:00:00+07:00", "2026-12", ["2569", "2570", "2571"]],
        ["2027-01-03T12:00:00+07:00", "2026-12", ["2569", "2570", "2571", "2572"]],
    ])("offers on %s only the months from %s that can be requested", async (now, first, years) => {
        vi.setSystemTime(new Date(now));
        vi.mocked(apiGet).mockImplementation(async (url) => {
            const year = Number(new URL(String(url), "http://test").searchParams.get("year"));
            return { success: true, status: 200, requestId: "year", data: { year, revision: `${year}`, events: [{ date: `${year}-01-01`, name: "ปีใหม่", classification: "public-holiday" }] } };
        });
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        const year = screen.getByRole("combobox", { name: "เลือกปี พ.ศ." });
        expect(within(year).getAllByRole("option").map((option) => option.textContent)).toEqual(years);
        // January 2026 is not offered: the year jump stops at the first month.
        fireEvent.change(year, { target: { value: "2026" } });
        expect(screen.getByRole("region", { name: "เลือกวันที่ลา" })).toHaveAttribute("data-calendar-month", first);
        const previous = screen.getByRole("button", { name: "เดือนก่อนหน้า" });
        expect(previous).toHaveAttribute("aria-disabled", "true");
        fireEvent.click(previous);
        expect(screen.getByRole("region", { name: "เลือกวันที่ลา" })).toHaveAttribute("data-calendar-month", first);
    });

    it.each([false, true])("refuses a day more than seven days ago with its reason and the first allowed day (multi-day: %s)", async (multiDay) => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        if (multiDay) fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        const requested = multiDay ? null : requestedLeaveDates().textContent;
        chooseLeaveDate("2026-10-23");
        const tooOld = screen.getByRole("button", { name: /^23 ตุลาคม/ });
        expect(tooOld).toHaveAttribute("aria-disabled", "true");
        expect(tooOld).toHaveAttribute("aria-pressed", "false");
        expect(tooOld).toHaveAccessibleName("23 ตุลาคม 2569 · สามารถยื่นคำขอลาย้อนหลังได้ไม่เกิน 7 วัน");
        const alert = within(tray()).getByRole("alert");
        expect(alert).toHaveTextContent("ศ. 23 ต.ค. · สามารถยื่นคำขอลาย้อนหลังได้ไม่เกิน 7 วัน");
        // Seven days before Sunday 1 November is Sunday 25 October.
        fireEvent.click(within(alert).getByRole("button", { name: `${multiDay ? "เริ่ม" : "ใช้"} จ. 26 ต.ค.` }));
        expect(within(tray()).queryByRole("alert")).toBeNull();
        if (multiDay) {
            expect(slotButton("วันเริ่มต้น")).toHaveTextContent("จ. 26 ต.ค.");
            expect(slotButton("วันสิ้นสุด")).toHaveFocus();
        } else {
            expect(requestedLeaveDates().textContent).not.toBe(requested);
            expect(requestedLeaveDates()).toHaveTextContent("จ. 26 ต.ค. 2569 · ลา 1 วัน");
            expect(screen.getByLabelText(/^เหตุผลในการลาย้อนหลัง/)).toBeInTheDocument();
        }
    });

    it.each(["edit", "review"])("says why the form stays when midnight makes its date too old during %s", async (step) => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        chooseLeaveDate("2026-10-26");
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัว" } });
        fireEvent.change(screen.getByLabelText(/^เหตุผลในการลาย้อนหลัง/), { target: { value: "ป่วยกะทันหัน" } });
        if (step === "review") {
            fireEvent.click(screen.getByRole("button", { name: "ตรวจสอบคำขอ" }));
            await screen.findByRole("group", { name: "ตรวจสอบคำขอลา" });
        }
        vi.setSystemTime(new Date("2026-11-02T17:01:00Z"));
        const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
        fireEvent.click(screen.getByRole("button", { name: step === "review" ? "ยืนยันส่งคำขอลา" : "ตรวจสอบคำขอ" }));
        const reason = await screen.findByText("สามารถยื่นคำขอลาย้อนหลังได้ไม่เกิน 7 วัน");
        expect(tray()).toContainElement(reason);
        expect(screen.queryByRole("group", { name: "ตรวจสอบคำขอลา" })).toBeNull();
        expect(tray()).not.toHaveTextContent("ลา 1 วัน");
        await waitFor(() => expect(scroll.mock.contexts).toContain(tray()));
        expect(tray()).toContainElement(document.activeElement as HTMLElement);
        chooseLeaveDate("2026-11-04");
        await waitFor(() => expect(within(tray()).queryByText(/ไม่เกิน 7 วัน/)).toBeNull());
        expect(requestedLeaveDates()).toHaveTextContent("พ. 4 พ.ย. 2569 · ลา 1 วัน");
    });

    it("shows backdated requirements only for dates in the request and clears them when corrected", async () => {
        mount(); await screen.findByText(/รายการวันหยุดทั้งปี/);
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-10-30");
        expect(screen.queryByLabelText(/^เหตุผลในการลาย้อนหลัง/)).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "วันเดียว" }));
        chooseLeaveDate("2026-10-30");
        expect(screen.getByLabelText(/^เหตุผลในการลาย้อนหลัง/)).toBeInTheDocument();
        chooseLeaveDate("2026-11-02");
        await waitFor(() => expect(screen.queryByLabelText(/^เหตุผลในการลาย้อนหลัง/)).toBeNull());
    });

    it("keeps an unresolved holiday request independent from local date selection", async () => {
        let resolve: ((value: Awaited<ReturnType<typeof apiGet>>) => void) | undefined;
        vi.mocked(apiGet).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
        mount(); expect(screen.getByText("กำลังโหลดข้อมูลวันหยุด...")).toBeInTheDocument();
        chooseLeaveDate("2026-11-03");
        expect(screen.queryByText(/· ลา .* วัน/)).toBeNull();
        await act(async () => resolve?.(success()));
        chooseLeaveDate("2026-11-03");
        expect(requestedLeaveDates()).toHaveTextContent("· ลา 1 วัน");
    });
});
