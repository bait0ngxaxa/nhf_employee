import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseLeaveDate, requestedLeaveDates } from "@/__tests__/helpers/leave-calendar";
import { apiGet } from "@/lib/client/api-client";
import { submitLeaveRequest } from "./dashboard/api";
import { LeaveRequestForm } from "./dashboard/LeaveRequestForm";
import { LeaveDateCalendar } from "./LeaveDateCalendar";
import { submitLiffLeaveRequest } from "./liff/api";
import { formatLeaveDateRange } from "./liff/leave-format";
import { LiffLeaveRequestForm } from "./liff/LiffLeaveRequestForm";

// Only the transport is mocked. The calendar is the real one, wrapped to count its renders.
vi.mock("@/lib/client/api-client", () => ({ apiGet: vi.fn() }));
vi.mock("./dashboard/api", () => ({ submitLeaveRequest: vi.fn() }));
vi.mock("./liff/api", () => ({ submitLiffLeaveRequest: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./LeaveDateCalendar", async (importOriginal) => {
    const actual = await importOriginal<{ LeaveDateCalendar: typeof LeaveDateCalendar }>();
    return { ...actual, LeaveDateCalendar: vi.fn(actual.LeaveDateCalendar) };
});

const HOLIDAY = "2031-01-08";
const SATURDAY = "2031-01-11";
const REASON = "พักรักษาตัว";
const tray = (): HTMLElement => screen.getByTestId("leave-date-tray");
const slotButton = (name: "วันเริ่มต้น" | "วันสิ้นสุด"): HTMLElement => within(tray()).getByRole("button", { name: new RegExp(`^${name}`) });
const click = (name: string): void => { fireEvent.click(screen.getByRole("button", { name })); };
const type = (label: RegExp, value: string): void => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); };
const submitButton = (): HTMLButtonElement => {
    const button = document.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!button) throw new Error("Submit button missing");
    return button;
};
const expectBlocked = (label: string): void => {
    expect(submitButton()).toHaveTextContent(label);
    expect(submitButton()).toBeDisabled();
};
const expectReady = (): void => {
    expect(submitButton()).toHaveTextContent("ตรวจสอบคำขอ");
    expect(submitButton()).toBeEnabled();
};
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");

describe.each(["dashboard", "liff"] as const)("%s review gate", (channel) => {
    const submitRequest = vi.mocked(channel === "liff" ? submitLiffLeaveRequest : submitLeaveRequest);

    async function mount(remainingDays = 30): Promise<void> {
        const quotas = [{ id: "quota", employeeId: 1, year: 2031, leaveType: "SICK" as const, totalDays: remainingDays, usedDays: 0,
            carryBalanceDays: 0, carryCreditDays: 0, effectiveTotalDays: remainingDays, remainingDays }];
        render(<SWRConfig value={{ provider: () => new Map() }}>
            {channel === "dashboard" ? <LeaveRequestForm open quotas={quotas} onCancel={vi.fn()} onSuccess={vi.fn()} />
                : <LiffLeaveRequestForm open quotas={quotas} onOpenChange={vi.fn()} onSuccess={vi.fn()} />}
        </SWRConfig>);
        await screen.findByText(/รายการวันหยุดทั้งปี/);
    }

    async function expectNoReview(): Promise<void> {
        const form = submitButton().closest("form");
        if (!form) throw new Error("Form missing");
        await act(async () => { fireEvent.submit(form); });
        expect(screen.queryByRole("group", { name: "ตรวจสอบคำขอลา" })).toBeNull();
        expect(submitRequest).not.toHaveBeenCalled();
    }

    async function expectReview(shown: string, startDate: string, endDate = startDate): Promise<void> {
        expect(requestedLeaveDates()).toHaveTextContent(shown);
        expectReady();
        fireEvent.click(submitButton());
        expect(await screen.findByRole("group", { name: "ตรวจสอบคำขอลา" })).toHaveTextContent(`${formatLeaveDateRange(startDate, endDate)} · เต็มวัน`);
        fireEvent.click(submitButton());
        await waitFor(() => expect(submitRequest).toHaveBeenCalledOnce());
        expect(submitRequest.mock.calls[0]?.[0]).toMatchObject({ startDate, endDate });
    }

    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2031-01-06T12:00:00+07:00"));
        vi.stubEnv("NEXT_PUBLIC_FEATURE_LEAVE", "true");
        Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
        vi.mocked(apiGet).mockImplementation(async (url) => {
            const { pathname, searchParams } = new URL(String(url), "http://test");
            if (!pathname.includes("holidays")) return { success: false, error: "Unavailable", errorThai: "Unavailable", code: "INTERNAL_ERROR", status: 503 };
            const year = Number(searchParams.get("year"));
            return { success: true, status: 200, requestId: "calendar", data: { year, revision: `${year}`, events: [
                { date: `${year}-01-01`, name: "ปีใหม่", classification: "public-holiday" },
                { date: `${year}-01-08`, name: "วันหยุดทดสอบ", classification: "public-holiday" },
            ] } };
        });
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        if (originalScrollIntoView) Object.defineProperty(Element.prototype, "scrollIntoView", originalScrollIntoView);
        else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });

    it.each([
        ["a holiday", HOLIDAY],
        ["a Saturday", SATURDAY],
    ])("keeps the review closed after a tap on %s, also once navigation cleared the message", async (_label, date) => {
        await mount();
        type(/^เหตุผลการลา/, REASON);
        expectReady();
        chooseLeaveDate(date);
        expect(within(tray()).getByRole("alert")).toBeInTheDocument();
        expectBlocked("เลือกวันลาก่อน");
        await expectNoReview();
        click("เดือนถัดไป");
        expect(within(tray()).queryByRole("alert")).toBeNull();
        expect(tray()).not.toHaveTextContent("วันที่ในคำขอ:");
        expectBlocked("เลือกวันลาก่อน");
        chooseLeaveDate(date);
        fireEvent.change(screen.getByRole("combobox", { name: "เลือกปี พ.ศ." }), { target: { value: "2032" } });
        await screen.findByText(/รายการวันหยุดทั้งปี 2575/);
        expect(within(tray()).queryByRole("alert")).toBeNull();
        expect(tray()).not.toHaveTextContent("วันที่ในคำขอ:");
        expectBlocked("เลือกวันลาก่อน");
        await expectNoReview();
    });

    it("keeps the review closed after a Saturday was tapped as the end of a complete range", async () => {
        await mount();
        type(/^เหตุผลการลา/, REASON);
        click("หลายวัน");
        chooseLeaveDate("2031-01-13"); chooseLeaveDate("2031-01-15");
        expectReady();
        chooseLeaveDate("2031-01-18");
        expect(within(within(tray()).getByRole("alert")).getAllByRole("button").map((button) => button.textContent))
            .toEqual(["สิ้นสุด ศ. 17 ม.ค.", "สิ้นสุด จ. 20 ม.ค.", "กลับไปใช้ 13–15 ม.ค."]);
        expectBlocked("เลือกวันลาก่อน");
        await expectNoReview();
        fireEvent.click(slotButton("วันเริ่มต้น"));
        expect(within(tray()).queryByRole("alert")).toBeNull();
        expect(tray()).not.toHaveTextContent("วันที่ในคำขอ:");
        expectBlocked("เลือกวันลาก่อน");
    });

    it.each([
        ["the quick fix", () => click("ใช้ พฤ. 9 ม.ค."), "พฤ. 9 ม.ค. 2574", "2031-01-09"],
        ["another day", () => chooseLeaveDate("2031-01-10"), "ศ. 10 ม.ค. 2574", "2031-01-10"],
        ["the way back", () => click("กลับไปใช้ จ. 6 ม.ค."), "จ. 6 ม.ค. 2574", "2031-01-06"],
        ["the single-day mode", () => click("วันเดียว"), "จ. 6 ม.ค. 2574", "2031-01-06"],
    ])("reviews exactly the day on screen after a rejected day was replaced by %s", async (_label, replace, shown, date) => {
        await mount();
        type(/^เหตุผลการลา/, REASON);
        chooseLeaveDate(HOLIDAY);
        replace();
        await expectReview(shown, date);
    });

    it.each([
        ["the earlier quick fix", () => click("สิ้นสุด ศ. 17 ม.ค."), "จ. 13 ม.ค. – ศ. 17 ม.ค. 2574", "2031-01-13", "2031-01-17"],
        ["the later quick fix", () => click("สิ้นสุด จ. 20 ม.ค."), "จ. 13 ม.ค. – จ. 20 ม.ค. 2574", "2031-01-13", "2031-01-20"],
        ["the way back", () => click("กลับไปใช้ 13–15 ม.ค."), "จ. 13 ม.ค. – พ. 15 ม.ค. 2574", "2031-01-13", "2031-01-15"],
        ["a new range after the mode changed", () => { click("วันเดียว"); click("หลายวัน"); chooseLeaveDate("2031-01-14"); chooseLeaveDate("2031-01-16"); },
            "อ. 14 ม.ค. – พฤ. 16 ม.ค. 2574", "2031-01-14", "2031-01-16"],
    ])("reviews exactly the range on screen after a rejected end was replaced by %s", async (_label, replace, shown, start, end) => {
        await mount();
        type(/^เหตุผลการลา/, REASON);
        click("หลายวัน");
        chooseLeaveDate("2031-01-13"); chooseLeaveDate("2031-01-15"); chooseLeaveDate("2031-01-18");
        replace();
        await expectReview(shown, start, end);
    });

    it("says that the reason is too short once the user leaves it, and stops when it is long enough", async () => {
        await mount();
        const reason = screen.getByLabelText("เหตุผลการลา (อย่างน้อย 5 ตัวอักษร)");
        const message = "กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร";
        expectBlocked("ใส่เหตุผลการลา");
        for (const value of ["ป่วย", "      "]) {
            fireEvent.change(reason, { target: { value } });
            expectBlocked("ใส่เหตุผลการลา");
        }
        await act(async () => undefined);
        expect(screen.queryByText(message)).toBeNull();
        fireEvent.change(reason, { target: { value: "ป่วย" } });
        fireEvent.blur(reason);
        expect(await screen.findByText(message)).toBeInTheDocument();
        await expectNoReview();
        fireEvent.change(reason, { target: { value: "ป่วยๆ" } });
        await waitFor(() => expect(screen.queryByText(message)).toBeNull());
        expectReady();
    });

    it("needs a backdate reason seven days back, shows its error only after a visit and forgets it with the field", async () => {
        vi.setSystemTime(new Date("2031-01-10T12:00:00+07:00"));
        await mount();
        type(/^เหตุผลการลา/, REASON);
        chooseLeaveDate("2031-01-03");
        expectBlocked("ใส่เหตุผลลาย้อนหลัง");
        await act(async () => undefined);
        expect(screen.queryByText("กรุณาระบุเหตุผลในการลาย้อนหลัง")).toBeNull();
        fireEvent.blur(screen.getByLabelText("เหตุผลในการลาย้อนหลัง (อย่างน้อย 5 ตัวอักษร)"));
        expect(await screen.findByText("กรุณาระบุเหตุผลในการลาย้อนหลัง")).toBeInTheDocument();
        type(/^เหตุผลในการลาย้อนหลัง/, "ป่วยหนัก");
        expectReady();
        type(/^เหตุผลในการลาย้อนหลัง/, "ป่วย");
        expectBlocked("ใส่เหตุผลลาย้อนหลัง");
        chooseLeaveDate("2031-01-13");
        expect(screen.queryByLabelText(/^เหตุผลในการลาย้อนหลัง/)).toBeNull();
        expectReady();
        chooseLeaveDate("2031-01-03");
        expect(screen.getByLabelText(/^เหตุผลในการลาย้อนหลัง/)).toHaveValue("");
        await act(async () => undefined);
        expect(screen.queryByText("กรุณาระบุเหตุผลในการลาย้อนหลัง")).toBeNull();
    });

    it("needs a special reason over the entitlement and forgets it with the field", async () => {
        await mount(1);
        type(/^เหตุผลการลา/, REASON);
        click("หลายวัน");
        chooseLeaveDate("2031-01-13"); chooseLeaveDate("2031-01-14");
        expectBlocked("ใส่เหตุผลพิเศษ");
        const missing = "กรุณาระบุเหตุผลพิเศษสำหรับการลาเกินโควต้า";
        expect(screen.queryByText(missing)).toBeNull();
        const special = screen.getByLabelText("เหตุผลพิเศษ (อย่างน้อย 5 ตัวอักษร)");
        fireEvent.blur(special);
        expect(await screen.findByText(missing)).toBeInTheDocument();
        expect(special).toHaveAttribute("aria-invalid", "true");
        type(/^เหตุผลพิเศษ/, "จำเป็น");
        await waitFor(() => expect(screen.queryByText(missing)).toBeNull());
        expectReady();
        type(/^เหตุผลพิเศษ/, "ป่วย");
        expectBlocked("ใส่เหตุผลพิเศษ");
        click("วันเดียว");
        expect(screen.queryByLabelText(/^เหตุผลพิเศษ/)).toBeNull();
        expectReady();
        click("หลายวัน");
        chooseLeaveDate("2031-01-13"); chooseLeaveDate("2031-01-14");
        expect(screen.getByLabelText(/^เหตุผลพิเศษ/)).toHaveValue("");
    });

    it("starts closed on a Saturday and offers no way back to it", async () => {
        vi.setSystemTime(new Date("2031-01-11T12:00:00+07:00"));
        await mount();
        type(/^เหตุผลการลา/, REASON);
        expectBlocked("เลือกวันลาก่อน");
        await expectNoReview();
        chooseLeaveDate("2031-01-12");
        expect(screen.queryByRole("button", { name: /^กลับไปใช้/ })).toBeNull();
        click("ใช้ จ. 13 ม.ค.");
        expectReady();
    });

    it("stays closed for a year whose entitlement cannot be read", async () => {
        await mount();
        type(/^เหตุผลการลา/, REASON);
        chooseLeaveDate("2032-01-05");
        await screen.findByText(/รายการวันหยุดทั้งปี 2575/);
        chooseLeaveDate("2032-01-05");
        await waitFor(() => expectBlocked("ตรวจสิทธิ์ลาไม่ได้"));
        await expectNoReview();
    });

    it("shows the cause when typing after midnight finds the date in the past, then too old", async () => {
        await mount();
        type(/^เหตุผลการลา/, REASON);
        vi.setSystemTime(new Date("2031-01-07T00:01:00+07:00"));
        type(/^เหตุผลการลา/, `${REASON}ที่บ้าน`);
        expectBlocked("ใส่เหตุผลลาย้อนหลัง");
        expect(await screen.findByLabelText(/^เหตุผลในการลาย้อนหลัง/)).toBeInTheDocument();
        vi.setSystemTime(new Date("2031-01-14T00:01:00+07:00"));
        type(/^เหตุผลการลา/, REASON);
        expectBlocked("เลือกวันลาก่อน");
        await waitFor(() => expect(tray()).toHaveTextContent("สามารถยื่นคำขอลาย้อนหลังได้ไม่เกิน 7 วัน"));
        expect(tray()).not.toHaveTextContent("ลา 1 วัน");
    });

    it("does not render the calendar while the reason is typed", async () => {
        await mount();
        type(/^เหตุผลการลา/, "ป");
        await act(async () => undefined);
        const renders = vi.mocked(LeaveDateCalendar).mock.calls.length;
        for (const value of ["ปว", "ปวด", "ปวดห", "ปวดหั", "ปวดหัว", "ปวดหัวม", "ปวดหัวมา", "ปวดหัวมาก"]) {
            type(/^เหตุผลการลา/, value);
            await act(async () => undefined);
        }
        expectReady();
        expect(renders).toBeGreaterThan(0);
        expect(vi.mocked(LeaveDateCalendar).mock.calls).toHaveLength(renders);
    });
});
