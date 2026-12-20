import type { ReactElement } from "react";

import { cn } from "@/lib/ui/utils";
import { addCalendarDays, toDateOnlyString } from "../domain/business-date";
import { isWeekday, type LeaveDurationBreakdown } from "../domain/utils";
import type { HolidayReferenceEvent } from "../schemas/holiday-reference";
import type { LeaveRequestValues } from "../schemas/leave";
import { describeCountedEvent, formatShortThaiDate, holidayDisplayName, listWeekdayHolidays } from "./holiday-display";
import { formatLeaveDateRange, formatLeaveDays, getLeavePeriodLabel } from "./liff/leave-format";

interface LeaveDayBreakdownProps {
    startDate: string;
    endDate: string;
    period: LeaveRequestValues["period"];
    breakdown: LeaveDurationBreakdown;
    /** Names only; every number comes from `breakdown`. */
    events: readonly HolidayReferenceEvent[];
}

const MAX_STRIP_DAYS = 31;
const COUNTED_TAGS: Record<LeaveRequestValues["period"], string> = { FULL_DAY: "นับ", MORNING: "ครึ่งเช้า", AFTERNOON: "ครึ่งบ่าย" };

export function LeaveDayStrip({ startDate, endDate, period, breakdown, events }: LeaveDayBreakdownProps): ReactElement {
    if (breakdown.calendarDays > MAX_STRIP_DAYS) {
        return (
            <p className="text-sm font-semibold leading-6 text-content-heading">
                นับ {breakdown.workingDays} วันทำงานระหว่าง {formatLeaveDateRange(startDate, endDate)}
            </p>
        );
    }
    const counted = new Set(breakdown.workingDates);
    const days = Array.from({ length: breakdown.calendarDays }, (_, index) => toDateOnlyString(addCalendarDays(startDate, index)));
    return (
        <section aria-label="วันที่ที่นับเป็นวันลา" className="space-y-2.5">
            <h3 className="text-sm font-bold text-content-heading">วันที่ที่นับเป็นวันลา</h3>
            <ol className="grid grid-cols-7 gap-1.5">
                {days.map((date) => (
                    <LeaveDay key={date} date={date} isCounted={counted.has(date)} period={period}
                        holiday={events.find((event) => event.date === date && event.classification === "public-holiday")} />
                ))}
            </ol>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5 text-content-muted">
                <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-3 rounded-[3px] bg-module-leave-solid" />นับเป็นวันลา</span>
                <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-3 rounded-[3px] border border-dashed border-content-muted" />ไม่นับ (เสาร์–อาทิตย์ / วันหยุดนักขัตฤกษ์)</span>
            </p>
        </section>
    );
}

function LeaveDay({ date, isCounted, period, holiday }: {
    date: string;
    isCounted: boolean;
    period: LeaveRequestValues["period"];
    holiday: HolidayReferenceEvent | undefined;
}): ReactElement {
    const weekend = !isWeekday(date);
    const tag = isCounted ? COUNTED_TAGS[period] : weekend ? "ส–อา" : "หยุด";
    // "พฤ. 10 ธ.ค." without the weekday's full stop.
    const label = formatShortThaiDate(date).replace(".", "");
    const reason = isCounted
        ? period === "FULL_DAY" ? "นับเป็นวันลา" : `นับเป็นวันลา ${getLeavePeriodLabel(period)}`
        : `ไม่นับ ${weekend ? "เสาร์–อาทิตย์" : holiday ? holidayDisplayName(holiday.name) : "วันหยุดนักขัตฤกษ์"}`;
    return (
        <li
            aria-label={`${label} · ${reason}`}
            data-counted={isCounted}
            className={cn(
                "flex min-h-16 min-w-0 flex-col items-center justify-center rounded-lg border text-[11px] font-semibold leading-4",
                isCounted ? "border-module-leave-solid bg-module-leave-solid text-content-on-brand" : "border-dashed border-border-strong text-content-muted",
                period !== "FULL_DAY" && "col-span-2",
            )}
        >
            <span>{label.split(" ")[0]}</span>
            <span className={cn("text-lg font-bold tabular-nums leading-6", !isCounted && "line-through")}>{Number(date.slice(8))}</span>
            <span>{tag}</span>
        </li>
    );
}

export function LeaveDurationSteps({ startDate, endDate, period, breakdown, events }: LeaveDayBreakdownProps): ReactElement {
    const holidays = listWeekdayHolidays(events, startDate, endDate);
    const countedEvent = breakdown.workingDates.map((date) => ({ date, note: describeCountedEvent(events, date) }))
        .find(({ date, note }) => note && events.some((event) => event.date === date && event.classification === "observance"));
    return (
        <section aria-label="วิธีคำนวณวันลา" className="rounded-xl border border-border-subtle px-4 py-1">
            <dl className="divide-y divide-border-subtle">
                <StepRow label="วันตามปฏิทิน" detail={formatLeaveDateRange(startDate, endDate)} value={`${breakdown.calendarDays} วัน`} />
                <StepRow label="− เสาร์–อาทิตย์" value={`${breakdown.weekendDays} วัน`} />
                <StepRow label="− วันหยุดนักขัตฤกษ์" value={`${breakdown.publicHolidayDays} วัน`}
                    detail={breakdown.publicHolidayDays === 0 ? "ไม่มีในช่วงนี้" : holidays.join(", ")} />
                {period === "FULL_DAY" ? null : <StepRow label="× ครึ่งวัน" value={`× ${formatLeaveDays(0.5)}`} />}
                <StepRow isTotal label={`= วันลาสุทธิ · ${getLeavePeriodLabel(period)}`} value={`${formatLeaveDays(breakdown.requestedDays)} วัน`}
                    detail={countedEvent?.note ?? "ระบบหักโควตาเมื่ออนุมัติ"} />
            </dl>
        </section>
    );
}

function StepRow({ label, value, detail, isTotal = false }: {
    label: string;
    value: string;
    detail?: string;
    isTotal?: boolean;
}): ReactElement {
    return (
        <div className="flex items-start justify-between gap-3 py-2.5">
            <dt className={cn("min-w-0 text-sm leading-6", isTotal ? "font-bold text-content-heading" : "font-medium text-content-body")}>
                {label}
                {detail ? <span className="block break-words text-xs font-medium leading-5 text-content-muted">{detail}</span> : null}
            </dt>
            <dd className={cn("shrink-0 whitespace-nowrap tabular-nums leading-6", isTotal ? "text-lg font-bold text-module-leave-strong" : "text-sm font-semibold text-content-body")}>
                {value}
            </dd>
        </div>
    );
}
