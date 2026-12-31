vi.mock("@/modules/leave/presentation/useHolidayReference", () => ({
    useHolidaySession: () => 1,
    useHolidayReference: () => ({ supported: true, data: { revision: "fixture", events: [] }, publicDates: new Set<string>() }),
}));
import { chooseLeaveDate } from "@/__tests__/helpers/leave-calendar";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const { submitLeaveRequestMock, submitLiffLeaveRequestMock } = vi.hoisted(() => ({
    submitLeaveRequestMock: vi.fn(),
    submitLiffLeaveRequestMock: vi.fn(),
}));

vi.mock("./dashboard/api", () => ({
    submitLeaveRequest: submitLeaveRequestMock,
}));
vi.mock("./liff/api", () => ({
    submitLiffLeaveRequest: submitLiffLeaveRequestMock,
}));
vi.mock("sonner", () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
    },
}));

import { LeaveRequestForm } from "./dashboard/LeaveRequestForm";
import { LiffLeaveRequestForm } from "./liff/LiffLeaveRequestForm";
import { LeaveDayStrip, LeaveDurationSteps } from "./LeaveDayBreakdown";
import { LeaveRequestSummary } from "./LeaveRequestSummary";
import { evaluateLeaveSelection, type LeavePeriodValue } from "../domain/utils";
import type { HolidayReferenceEvent } from "../schemas/holiday-reference";

const events: HolidayReferenceEvent[] = [
    { date: "2026-12-05", name: "วันพ่อแห่งชาติ", classification: "public-holiday" },
    { date: "2026-12-10", name: "Constitution Day", classification: "public-holiday" },
    { date: "2026-12-25", name: "วันคริสต์มาส", classification: "observance" },
];

function requestFor(startDate: string, endDate: string, period: LeavePeriodValue = "FULL_DAY") {
    const selection = evaluateLeaveSelection(startDate, endDate, period,
        new Set(events.filter((event) => event.classification === "public-holiday").map((event) => event.date)));
    if (!selection.valid) throw new Error(selection.message);
    return { startDate, endDate, period, breakdown: selection.breakdown };
}

beforeEach(() => {
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2031-01-06T12:00:00+07:00"));
});
afterEach(() => { vi.useRealTimers(); Reflect.deleteProperty(Element.prototype, "scrollIntoView"); });
vi.mock("@/lib/client/api-client", () => ({ apiGet: vi.fn().mockResolvedValue({ success: false }) }));
describe("Leave request summary", () => {
    it("does not display an unknown quota as zero and hides the bar", () => {
        render(<LeaveRequestSummary {...requestFor("2026-12-08", "2026-12-08")} leaveType="SICK" remainingQuota={null} projectedRemainingQuota={null} overQuotaDays={null} isBackdated={false} />);

        const summary = screen.getByRole("region", { name: "สรุปคำขอลา" });
        expect(summary).toHaveTextContent("ไม่ทราบยอดคงเหลือของปีที่เลือก");
        expect(summary).toHaveTextContent("ยังคำนวณไม่ได้");
        expect(summary).not.toHaveTextContent("0 วัน");
        expect(screen.queryByTestId("leave-quota-bar")).toBeNull();
    });

    it("leads with the net leave days as one labelled statement, then the range and the quota effect", () => {
        const { container } = render(<LeaveRequestSummary {...requestFor("2026-12-08", "2026-12-11")} leaveType="VACATION" remainingQuota={6} projectedRemainingQuota={3} overQuotaDays={0} isBackdated={false} />);

        expect(screen.getByRole("term")).toHaveTextContent("วันลาสุทธิที่ใช้สิทธิ์");
        expect(screen.getByRole("definition")).toHaveTextContent(/^3 วัน จาก 4 วันตามปฏิทิน$/);
        const summary = screen.getByRole("region", { name: "สรุปคำขอลา" });
        expect(summary).toHaveTextContent("ลาพักร้อน");
        expect(summary).toHaveTextContent("8 ธ.ค. 2569 – 11 ธ.ค. 2569 · เต็มวัน");
        expect(summary).toHaveTextContent(/ยอดลาพักร้อนคงเหลือ6 →วัน เหลือ 3 วัน หลังอนุมัติ/);
        expect(summary).toHaveTextContent("ใช้ 3 จาก 6 วัน · ยอดประมาณการ ตัดจริงเมื่ออนุมัติ");
        expect(summary).not.toHaveTextContent(/เกินสิทธิ์|ลาย้อนหลัง/);
        expect([...screen.getByTestId("leave-quota-bar").children].map((node) => node.getAttribute("data-segment"))).toEqual(["remaining", "used"]);
        expect(container.querySelector("[aria-live], [role=status]")).toBeNull();
    });

    it("marks an over-quota and backdated request in words, not only in colour", () => {
        render(<LeaveRequestSummary {...requestFor("2026-12-08", "2026-12-11")} leaveType="PERSONAL" remainingQuota={2} projectedRemainingQuota={-1} overQuotaDays={1} isBackdated />);

        expect(screen.getByText("เกินสิทธิ์ 1 วัน")).toHaveClass("whitespace-nowrap");
        expect(screen.getByText("ลาย้อนหลัง")).toBeInTheDocument();
        expect(screen.getByText("-1 วัน")).toHaveClass("text-status-warning-foreground");
        expect(screen.getByText("ใช้สิทธิ์ที่เหลือ 2 วัน + เกินสิทธิ์ 1 วัน")).toBeInTheDocument();
        expect([...screen.getByTestId("leave-quota-bar").children].map((node) => node.getAttribute("data-segment"))).toEqual(["used", "over"]);
    });

    it("never offers a negative balance as quota to use", () => {
        render(<LeaveRequestSummary {...requestFor("2026-12-08", "2026-12-08")} leaveType="PERSONAL" remainingQuota={-2} projectedRemainingQuota={-3} overQuotaDays={1} isBackdated={false} />);
        expect(screen.getByText("ใช้สิทธิ์ที่เหลือ 0 วัน + เกินสิทธิ์ 1 วัน")).toBeInTheDocument();
    });

    it.each([["MORNING", "ครึ่งวันเช้า", "ครึ่งเช้า"], ["AFTERNOON", "ครึ่งวันบ่าย", "ครึ่งบ่าย"]] as const)("shows half a day for %s", (period, label, tag) => {
        const request = requestFor("2026-12-08", "2026-12-08", period);
        render(<><LeaveRequestSummary {...request} leaveType="SICK" remainingQuota={6} projectedRemainingQuota={5.5} overQuotaDays={0} isBackdated={false} />
            <LeaveDayStrip {...request} events={events} /><LeaveDurationSteps {...request} events={events} /></>);
        expect(within(screen.getByRole("region", { name: "สรุปคำขอลา" })).getByRole("definition")).toHaveTextContent(`0.5 วัน ${label}`);
        expect(screen.getByRole("listitem")).toHaveTextContent(tag);
        const steps = screen.getByRole("region", { name: "วิธีคำนวณวันลา" });
        expect(steps).toHaveTextContent("× ครึ่งวัน× 0.5");
        expect(steps).toHaveTextContent(`= วันลาสุทธิ · ${label}`);
        expect(steps).toHaveTextContent(/0\.5 วัน$/);
    });

    it("shows which dates count and why the others do not", () => {
        const request = requestFor("2026-12-04", "2026-12-11");
        render(<><LeaveDayStrip {...request} events={events} /><LeaveDurationSteps {...request} events={events} /></>);
        const days = screen.getAllByRole("listitem");
        expect(days.map((day) => day.getAttribute("aria-label"))).toEqual([
            "ศ 4 ธ.ค. · นับเป็นวันลา", "ส 5 ธ.ค. · ไม่นับ เสาร์–อาทิตย์", "อา 6 ธ.ค. · ไม่นับ เสาร์–อาทิตย์", "จ 7 ธ.ค. · นับเป็นวันลา",
            "อ 8 ธ.ค. · นับเป็นวันลา", "พ 9 ธ.ค. · นับเป็นวันลา", "พฤ 10 ธ.ค. · ไม่นับ วันรัฐธรรมนูญ", "ศ 11 ธ.ค. · นับเป็นวันลา",
        ]);
        expect(days.filter((day) => day.getAttribute("data-counted") === "true")).toHaveLength(request.breakdown.requestedDays);
        expect(days[6]).toHaveTextContent("พฤ10หยุด");
        const steps = screen.getByRole("region", { name: "วิธีคำนวณวันลา" });
        expect(within(steps).getAllByRole("definition").map((value) => value.textContent)).toEqual(["8 วัน", "2 วัน", "1 วัน", "5 วัน"]);
        expect(steps).toHaveTextContent("− วันหยุดนักขัตฤกษ์พฤ. 10 ธ.ค. วันรัฐธรรมนูญ1 วัน");
        expect(steps).toHaveTextContent("ระบบหักโควตาเมื่ออนุมัติ");
    });

    it("explains a counted observance and a range without holidays", () => {
        const request = requestFor("2026-12-25", "2026-12-28");
        render(<LeaveDurationSteps {...request} events={events} />);
        const steps = screen.getByRole("region", { name: "วิธีคำนวณวันลา" });
        expect(steps).toHaveTextContent("ศ. 25 ธ.ค. วันคริสต์มาส เป็นวันสำคัญ ไม่ใช่วันหยุด จึงนับเป็นวันลา");
        expect(steps).toHaveTextContent("ไม่มีในช่วงนี้");
    });

    it("replaces the strip with a sentence beyond 31 calendar days", () => {
        const { rerender } = render(<LeaveDayStrip {...requestFor("2026-11-03", "2026-12-03")} events={events} />);
        expect(screen.getAllByRole("listitem")).toHaveLength(31);
        const long = requestFor("2026-11-02", "2026-12-03");
        rerender(<LeaveDayStrip {...long} events={events} />);
        expect(screen.queryByRole("listitem")).toBeNull();
        expect(screen.getByText(`นับ ${long.breakdown.workingDays} วันทำงานระหว่าง 2 พ.ย. 2569 – 3 ธ.ค. 2569`)).toBeInTheDocument();
    });

    it("opens the review at its total and shows the over-quota guidance after the calculation", async () => {
        render(<LeaveRequestForm open onCancel={vi.fn()} onSuccess={vi.fn()} quotas={[{
            id: "quota-1", year: 2031, employeeId: 1, leaveType: "SICK", totalDays: 10, carryBalanceDays: 0, carryCreditDays: 0,
            effectiveTotalDays: 10, usedDays: 10, remainingDays: 0,
        }]} />);
        chooseLeaveDate("2031-01-06");
        fireEvent.change(await screen.findByLabelText(/^เหตุผลพิเศษ/), { target: { value: "ไม่มีวันลาเหลือแล้ว" } });
        await reviewSummary();
        const review = screen.getByRole("group", { name: "ตรวจสอบคำขอลา" });
        expect(review).toHaveFocus();
        expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts).toContain(review);
        expect(review).toHaveTextContent("คำขอนี้เกินสิทธิ์ 1 วันผู้อนุมัติจะพิจารณาจากเหตุผลพิเศษที่ระบุเหตุผลการลา");
        expect(review).toHaveTextContent("เหตุผลพิเศษไม่มีวันลาเหลือแล้ว");
    });

    it("keeps the summary for the review step and shows the same review in Dashboard and LIFF", async () => {
        const dashboardView = render(
            <LeaveRequestForm
                open
                onCancel={vi.fn()}
                onSuccess={vi.fn()}
                quotas={[{
                    id: "quota-1",
                    year: 2031,
                    employeeId: 1,
                    leaveType: "SICK",
                    totalDays: 10,
                    carryBalanceDays: 0,
                    carryCreditDays: 0,
                    effectiveTotalDays: 10,
                    usedDays: 2,
                    remainingDays: 8,
                }]}
            />,
        );
        const dashboardSummary = await reviewSummary();
        expect(dashboardSummary).toContain("1 วัน");
        expect(dashboardSummary).toContain("8 วัน");
        expect(dashboardSummary).toContain("7 วัน");
        dashboardView.unmount();

        render(
            <LiffLeaveRequestForm
                open
                quotas={[{
                    year: 2031,
                    leaveType: "SICK",
                    totalDays: 10,
                    carryBalanceDays: 0,
                    carryCreditDays: 0,
                    effectiveTotalDays: 10,
                    usedDays: 2,
                    remainingDays: 8,
                }]}
                onOpenChange={vi.fn()}
                onSuccess={vi.fn()}
            />,
        );
        const liffSummary = await reviewSummary();

        expect(liffSummary).toBe(dashboardSummary);
        expect(liffSummary).toContain("วันลาสุทธิที่ใช้สิทธิ์");
        expect(liffSummary).toContain("วันหยุดนักขัตฤกษ์ไม่มีในช่วงนี้");
    });
});

async function reviewSummary(): Promise<string | null> {
    chooseLeaveDate("2031-01-06");
    fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), {
        target: { value: "พักรักษาตัวตามคำแนะนำแพทย์" },
    });
    expect(screen.queryByRole("region", { name: "สรุปคำขอลา" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "ตรวจสอบคำขอ" }));

    expect(await screen.findByRole("region", { name: "สรุปคำขอลา" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ยืนยันส่งคำขอลา" })).toBeInTheDocument();
    return screen.getByRole("group", { name: "ตรวจสอบคำขอลา" }).textContent;
}
