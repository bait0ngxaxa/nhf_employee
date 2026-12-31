import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, type ReactElement } from "react";
import { SWRConfig, type Cache } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseLeaveDate, requestedLeaveDates } from "@/__tests__/helpers/leave-calendar";
import { apiGet } from "@/lib/client/api-client";
import { swrConfig } from "@/lib/client/swr";
import { API_ROUTES } from "@/lib/ssot/routes";
import { submitLeaveRequest } from "./dashboard/api";
import { LeaveRequestForm } from "./dashboard/LeaveRequestForm";
import { checkHolidaySubmission } from "./holiday-submission";
import { submitLiffLeaveRequest } from "./liff/api";
import { LiffLeaveRequestForm } from "./liff/LiffLeaveRequestForm";

// Only the transport is mocked: real forms, real hook and real SWR cache.
vi.mock("@/lib/client/api-client", () => ({ apiGet: vi.fn() }));
vi.mock("./dashboard/api", () => ({ submitLeaveRequest: vi.fn() }));
vi.mock("./liff/api", () => ({ submitLiffLeaveRequest: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type Reply = Awaited<ReturnType<typeof apiGet>>;

const HOLIDAY = "2026-11-05";
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
const originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");

function calendar(revision: string, holidays: string[], year = 2026): Reply {
    return {
        success: true, status: 200, requestId: revision,
        data: { year, revision, events: [
            { date: `${year}-01-01`, name: "ปีใหม่", classification: "public-holiday" },
            ...holidays.map((date) => ({ date, name: "วันหยุดทดสอบ", classification: "public-holiday" })),
        ] },
    };
}

const unavailable: Reply = { success: false, error: "Unavailable", errorThai: "Unavailable", code: "INTERNAL_ERROR", status: 503 };

function deferred(): { promise: Promise<Reply>; resolve: (reply: Reply) => void } {
    let resolve: (reply: Reply) => void = () => undefined;
    const promise = new Promise<Reply>((done) => { resolve = done; });
    return { promise, resolve };
}

function rejection(code: string): () => Promise<void> {
    return async () => checkHolidaySubmission({ success: false, details: { code } });
}

describe.each(["dashboard", "liff"] as const)("%s leave form calendar sessions", (channel) => {
    const submitRequest = vi.mocked(channel === "liff" ? submitLiffLeaveRequest : submitLeaveRequest);
    const route = channel === "liff" ? API_ROUTES.line.leaveHolidays : API_ROUTES.leave.holidays;
    const quotas = [2026, 2027, 2028].map((year) => ({
        id: `quota-${year}`, employeeId: 1, year, leaveType: "SICK" as const, totalDays: 30, usedDays: 0,
        carryBalanceDays: 0, carryCreditDays: 0, effectiveTotalDays: 30, remainingDays: 30,
    }));
    let calendars: Map<number, Reply | Promise<Reply>>;

    const requests = (): number[] => vi.mocked(apiGet).mock.calls.map(([url]) => {
        expect(String(url).startsWith(`${route}?year=`)).toBe(true);
        return Number(String(url).slice(-4));
    });
    const publish = (reply: Reply | Promise<Reply>, year = 2026): void => { calendars.set(year, reply); };
    const day = (date: string): HTMLElement => {
        const button = document.querySelector<HTMLElement>(`[data-day="${date}"] button`);
        if (!button) throw new Error(`Missing day ${date}`);
        return button;
    };
    const navigate = (label: string): void => {
        const button = document.querySelector(`button[aria-label="${label}"]`);
        if (!button) throw new Error(`Missing navigation ${label}`);
        fireEvent.click(button);
    };
    const blocked = (date: string): boolean => day(date).getAttribute("aria-disabled") === "true";
    const ready = (year = 2569): Promise<HTMLElement> => screen.findByText(new RegExp(`รายการวันหยุดทั้งปี ${year}`));
    const reviewButton = (): HTMLElement => screen.getByRole("button", { name: "ตรวจสอบคำขอ" });
    const fillReason = (): void => { fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัว" } }); };
    const submitButton = (): HTMLElement => screen.getByRole("button", { name: "ยืนยันส่งคำขอลา" });
    const reconnect = async (): Promise<void> => { await act(async () => { window.dispatchEvent(new Event("online")); }); };

    function mount({ open = true, strict = false } = {}): { setOpen: (open: boolean) => void } {
        const cache: Cache = new Map();
        const provider = (): Cache => cache;
        const tree = (isOpen: boolean): ReactElement => {
            const form = channel === "dashboard"
                ? <LeaveRequestForm open={isOpen} quotas={quotas} onCancel={vi.fn()} onSuccess={vi.fn()} />
                : <LiffLeaveRequestForm open={isOpen} quotas={quotas} onOpenChange={vi.fn()} onSuccess={vi.fn()} />;
            const content = <SWRConfig value={{ ...swrConfig, dedupingInterval: 0, provider }}>{form}</SWRConfig>;
            return strict ? <StrictMode>{content}</StrictMode> : content;
        };
        const view = render(tree(open));
        return { setOpen: (next) => view.rerender(tree(next)) };
    }

    async function fillAndReview(date: string): Promise<File> {
        chooseLeaveDate(date);
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัว" } });
        const file = new File(["image"], "evidence.png", { type: "image/png" });
        const input = document.querySelector('input[type="file"]');
        if (!input) throw new Error("Missing attachment input");
        fireEvent.change(input, { target: { files: [file] } });
        fireEvent.click(reviewButton());
        await screen.findByRole("group", { name: "ตรวจสอบคำขอลา" });
        return file;
    }

    beforeEach(() => {
        vi.clearAllMocks();
        submitRequest.mockReset();
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-11-02T03:00:00Z"));
        vi.stubEnv("NEXT_PUBLIC_FEATURE_LEAVE", "true");
        Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
        Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => "blob:test" });
        Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
        calendars = new Map([[2026, calendar("V3", [HOLIDAY])], [2027, calendar("N1", [], 2027)]]);
        vi.mocked(apiGet).mockImplementation(async (url) => {
            const reply = calendars.get(Number(String(url).slice(-4)));
            if (!reply) throw new Error(`Unexpected request ${url}`);
            return reply;
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        for (const [target, key, original] of [
            [Element.prototype, "scrollIntoView", originalScrollIntoView],
            [URL, "createObjectURL", originalCreateObjectURL],
            [URL, "revokeObjectURL", originalRevokeObjectURL],
        ] as const) {
            if (original) Object.defineProperty(target, key, original);
            else Reflect.deleteProperty(target, key);
        }
    });

    it.each([false, true])("requests nothing while closed and shares one request per opening (strict: %s)", async (strict) => {
        const { setOpen } = mount({ open: false, strict });
        await reconnect();
        expect(requests()).toEqual([]);
        setOpen(true);
        await ready();
        expect(requests()).toEqual([2026]);
        setOpen(false);
        await reconnect();
        setOpen(true);
        await ready();
        expect(requests()).toEqual([2026, 2026]);
    });

    it("makes a removed holiday selectable after reopening", async () => {
        const { setOpen } = mount();
        await ready();
        expect(blocked(HOLIDAY)).toBe(true);
        setOpen(false);
        publish(calendar("V4", []));
        setOpen(true);
        await ready();
        await waitFor(() => expect(blocked(HOLIDAY)).toBe(false));
        chooseLeaveDate(HOLIDAY);
        expect(requestedLeaveDates()).toHaveTextContent("· ลา 1 วัน");
    });

    it("makes an added holiday unavailable after reopening", async () => {
        const { setOpen } = mount();
        await ready();
        expect(blocked("2026-11-06")).toBe(false);
        setOpen(false);
        publish(calendar("V4", [HOLIDAY, "2026-11-06"]));
        setOpen(true);
        await ready();
        expect(blocked("2026-11-06")).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-04");
        chooseLeaveDate("2026-11-09");
        expect(screen.getByTestId("leave-date-tray")).toHaveTextContent("· ลา 2 วันไม่นับ พฤ. 5 พ.ย. วันหยุดทดสอบ, ศ. 6 พ.ย. วันหยุดทดสอบ, เสาร์–อาทิตย์ 2 วัน");
    });

    it("never trusts the previous session's calendar when the refresh on reopening fails, and recovers on retry", async () => {
        const { setOpen } = mount();
        await ready();
        setOpen(false);
        publish(unavailable);
        setOpen(true);
        await screen.findByText(/ไม่สามารถโหลดข้อมูลวันหยุดได้/);
        fillReason();
        expect(blocked("2026-11-06")).toBe(true);
        expect(reviewButton()).toBeDisabled();
        expect(screen.queryByText(/· ลา .* วัน/)).toBeNull();

        const pending = deferred();
        publish(pending.promise);
        fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
        await act(async () => undefined);
        fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
        expect(reviewButton()).toBeDisabled();
        expect(requests()).toHaveLength(3);
        await act(async () => pending.resolve(calendar("V4", [])));
        await ready();
        expect(reviewButton()).toBeEnabled();
        expect(blocked(HOLIDAY)).toBe(false);
    });

    it("shows loading instead of a zero-day duration until the first calendar arrives", async () => {
        const pending = deferred();
        publish(pending.promise);
        mount();
        fillReason();
        expect(screen.getByText("กำลังโหลดข้อมูลวันหยุด...")).toBeInTheDocument();
        expect(screen.queryByText(/· ลา .* วัน/)).toBeNull();
        expect(screen.queryByText(/กรุณารอข้อมูลวันหยุด/)).toBeNull();
        expect(reviewButton()).toBeDisabled();
        await act(async () => pending.resolve(calendar("V3", [])));
        expect(reviewButton()).toBeEnabled();
    });

    it("ignores a previous session's response and error that arrive after reopening", async () => {
        const first = deferred();
        publish(first.promise);
        const { setOpen } = mount();
        await act(async () => undefined);
        setOpen(false);
        const second = deferred();
        publish(second.promise);
        setOpen(true);
        await act(async () => undefined);
        setOpen(false);
        publish(calendar("V4", []));
        setOpen(true);
        await ready();
        await act(async () => { first.resolve(calendar("V3", [HOLIDAY])); second.resolve(unavailable); });
        expect(blocked(HOLIDAY)).toBe(false);
        fillReason();
        expect(reviewButton()).toBeEnabled();
    });

    it("keeps each year's calendar when responses arrive out of order", async () => {
        mount();
        await ready();
        const slow = deferred();
        publish(slow.promise, 2027);
        publish(calendar("M1", ["2028-01-04"], 2028), 2028);
        const year = screen.getByRole("combobox", { name: "เลือกปี พ.ศ." });
        // January 2026 is too old to be offered, so the year comes first.
        fireEvent.change(year, { target: { value: "2027" } });
        fireEvent.change(screen.getByRole("combobox", { name: "เลือกเดือน" }), { target: { value: "0" } });
        fireEvent.click(day("2027-01-04"));
        expect(screen.getByTestId("leave-date-tray")).not.toHaveTextContent("4 ม.ค.");
        fireEvent.change(year, { target: { value: "2028" } });
        await ready(2571);
        await act(async () => slow.resolve(calendar("N1", [], 2027)));
        expect(blocked("2028-01-04")).toBe(true);
        chooseLeaveDate("2028-01-05");
        expect(requestedLeaveDates()).toHaveTextContent("พ. 5 ม.ค. 2571");
        expect(requests()).toEqual([2026, 2027, 2028]);
    });

    it("requests nothing for dates, typing, mode changes or same-year navigation", async () => {
        mount();
        await ready();
        chooseLeaveDate("2026-11-03");
        chooseLeaveDate("2026-11-04");
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัว" } });
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        fireEvent.click(screen.getByRole("button", { name: "วันเดียว" }));
        chooseLeaveDate(HOLIDAY);
        fireEvent.click(screen.getByRole("button", { name: "ใช้ ศ. 6 พ.ย." }));
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        chooseLeaveDate("2026-11-03");
        fireEvent.mouseEnter(day("2026-11-06"));
        expect(screen.getByText(/^ตัวอย่าง:/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "คืนค่าวันที่เดิม" }));
        navigate("เดือนถัดไป");
        expect(requests()).toEqual([2026]);
    });

    it("requests a year once and refreshes it when it is revisited", async () => {
        mount();
        await ready();
        chooseLeaveDate("2026-11-03");
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัว" } });
        navigate("เดือนถัดไป");
        navigate("เดือนถัดไป");
        await ready(2570);
        // An unfinished range keeps the request, and its year, unchanged.
        fireEvent.click(screen.getByRole("button", { name: "หลายวัน" }));
        fireEvent.click(day("2027-01-06"));
        fireEvent.click(day("2027-01-05"));
        expect(requests()).toEqual([2026, 2027]);

        const pending = deferred();
        publish(pending.promise);
        navigate("เดือนก่อนหน้า");
        await waitFor(() => expect(requests()).toEqual([2026, 2027, 2026]));
        fireEvent.click(screen.getByRole("button", { name: "คืนค่าวันที่เดิม" }));
        // The background refresh keeps the confirmed preview on screen but blocks review.
        expect(requestedLeaveDates()).toHaveTextContent("· ลา 1 วัน");
        expect(reviewButton()).toBeDisabled();
        await act(async () => pending.resolve(calendar("V4", ["2026-11-03"])));
        expect(screen.getByLabelText(/^เหตุผลการลา/)).toHaveValue("พักรักษาตัว");
        expect(requests()).toHaveLength(3);
    });

    it("stays stable when a refresh returns the same revision", async () => {
        mount();
        await ready();
        await fillAndReview("2026-11-04");
        await reconnect();
        await waitFor(() => expect(requests()).toHaveLength(2));
        expect(screen.getByRole("group", { name: "ตรวจสอบคำขอลา" })).toBeInTheDocument();
        await waitFor(() => expect(submitButton()).toBeEnabled());
        fireEvent.click(submitButton());
        await waitFor(() => expect(submitRequest).toHaveBeenCalledOnce());
        expect(submitRequest.mock.calls[0]?.[0]).toMatchObject({ expectedRevision: "V3" });
    });

    it("keeps a selected date that becomes a holiday and explains why it cannot be reviewed", async () => {
        mount();
        await ready();
        chooseLeaveDate("2026-11-04");
        publish(calendar("V4", ["2026-11-04"]));
        await reconnect();
        expect(await screen.findByText(/ตรงกับวันหยุดนักขัตฤกษ์/)).toBeInTheDocument();
        expect(requestedLeaveDates()).toHaveTextContent("พ. 4 พ.ย. 2569");
        expect(screen.queryByText(/· ลา .* วัน/)).toBeNull();
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัว" } });
        const button = screen.getByRole("button", { name: "เลือกวันลาก่อน" });
        expect(button).toBeDisabled();
        await act(async () => { fireEvent.submit(button.closest("form") as HTMLFormElement); });
        expect(screen.queryByRole("group", { name: "ตรวจสอบคำขอลา" })).toBeNull();
        expect(submitRequest).not.toHaveBeenCalled();
    });

    it.each([
        ["a new revision", calendar("V4", []), /ปฏิทินวันหยุดเปลี่ยนแปลง/],
        ["a failed refresh", unavailable, /ยังยืนยันข้อมูลวันหยุดล่าสุดไม่ได้/],
    ] as const)("returns from review to editing after %s without submitting or losing input", async (_label, reply, message) => {
        mount();
        await ready();
        await fillAndReview("2026-11-04");
        publish(reply);
        await reconnect();
        expect((await screen.findByText(message)).closest('[role="alert"]')).toHaveFocus();
        expect(screen.queryByRole("group", { name: "ตรวจสอบคำขอลา" })).toBeNull();
        expect(screen.getByLabelText(/^เหตุผลการลา/)).toHaveValue("พักรักษาตัว");
        expect(screen.getByText("evidence.png")).toBeInTheDocument();
        expect(submitRequest).not.toHaveBeenCalled();
    });

    it.each(["LEAVE_HOLIDAY_SNAPSHOT_CHANGED", "LEAVE_HOLIDAY_CALENDAR_UNAVAILABLE"])("recovers from %s only through a fresh review", async (code) => {
        mount();
        await ready();
        const file = await fillAndReview("2026-11-04");
        submitRequest.mockImplementationOnce(rejection(code)).mockResolvedValue(undefined);
        publish(calendar("V4", []));
        fireEvent.click(submitButton());
        await waitFor(() => expect(requests()).toHaveLength(2));
        await waitFor(() => expect(reviewButton()).toBeEnabled());
        expect(blocked(HOLIDAY)).toBe(false);
        expect(submitRequest).toHaveBeenCalledOnce();
        expect(screen.getByLabelText(/^เหตุผลการลา/)).toHaveValue("พักรักษาตัว");

        fireEvent.click(reviewButton());
        await screen.findByRole("group", { name: "ตรวจสอบคำขอลา" });
        fireEvent.click(submitButton());
        await waitFor(() => expect(submitRequest).toHaveBeenCalledTimes(2));
        const [first, second] = submitRequest.mock.calls;
        expect(first?.[0]).toMatchObject({ expectedRevision: "V3" });
        expect(second?.[0]).toMatchObject({ expectedRevision: "V4" });
        expect(second?.[1]).toEqual([file]);
        expect(second?.[2]).not.toBe(first?.[2]);
    });

    it.each([
        ["the reviewed date became a holiday", calendar("V4", ["2026-11-04"])],
        ["the calendar is unavailable", unavailable],
    ] as const)("replays a submission whose response was lost with its original payload and key although %s", async (_label, reply) => {
        mount();
        await ready();
        await fillAndReview("2026-11-04");
        submitRequest.mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue(undefined);
        fireEvent.click(submitButton());
        await waitFor(() => expect(submitButton()).toBeEnabled());
        publish(reply);
        await reconnect();
        await waitFor(() => expect(requests()).toHaveLength(2));
        await act(async () => undefined);

        expect(submitRequest).toHaveBeenCalledOnce();
        expect(screen.getByRole("group", { name: "ตรวจสอบคำขอลา" })).toHaveTextContent("วันลาสุทธิที่ใช้สิทธิ์1 วัน");
        fireEvent.click(submitButton());
        await waitFor(() => expect(submitRequest).toHaveBeenCalledTimes(2));
        expect(submitRequest.mock.calls[1]).toEqual(submitRequest.mock.calls[0]);
    });

    it("uses the new revision and a new key when the employee reviews again after a lost response", async () => {
        mount();
        await ready();
        await fillAndReview("2026-11-04");
        submitRequest.mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue(undefined);
        fireEvent.click(submitButton());
        await waitFor(() => expect(submitButton()).toBeEnabled());
        publish(calendar("V4", []));
        await reconnect();
        fireEvent.click(screen.getByRole("button", { name: "แก้ไข" }));
        await waitFor(() => expect(blocked(HOLIDAY)).toBe(false));
        await waitFor(() => expect(reviewButton()).toBeEnabled());
        fireEvent.click(reviewButton());
        await screen.findByRole("group", { name: "ตรวจสอบคำขอลา" });
        fireEvent.click(submitButton());
        await waitFor(() => expect(submitRequest).toHaveBeenCalledTimes(2));
        expect(submitRequest.mock.calls[1]?.[0]).toMatchObject({ expectedRevision: "V4" });
        expect(submitRequest.mock.calls[1]?.[2]).not.toBe(submitRequest.mock.calls[0]?.[2]);
    });
});
