"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { DayPicker, TZDate, DayButton, type DayButtonProps, type DropdownProps } from "react-day-picker";
import { th } from "react-day-picker/locale";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/ui/utils";
import { toDateOnlyString, LEAVE_BUSINESS_TIME_ZONE } from "../domain/business-date";
import { isWeekday } from "../domain/utils";
import type { useLeaveRequestFormModel } from "./dashboard/hooks/useLeaveRequestFormModel";
import { HolidayReferenceClientError } from "./holiday-reference-client";
import { AnnualHolidayOverview } from "./HolidayDetails";
import { formatCalendarDate, holidayDisplayName, HOLIDAY_LABELS, THAI_WEEKDAYS } from "./holiday-display";
import { LeaveDateTray, LeavePeriodField } from "./LeaveDateTray";
import { getRequestableMonths, isTooOldLeaveDate } from "./leave-date-selection";
import type { HolidayReferenceEvent } from "../schemas/holiday-reference";
import { LEAVE_VALIDATION_MESSAGES } from "../schemas/leave";

type Model = ReturnType<typeof useLeaveRequestFormModel>;
type DayMark = "rejected" | "start" | "end" | "middle" | "preview_middle" | "preview_end" | "weekend";

const dateKey = (date: Date): string => toDateOnlyString(date);
const toCalendarDate = (date: string): Date => new TZDate(`${date}T12:00:00+07:00`, LEAVE_BUSINESS_TIME_ZONE);

const MARK_CLASS_NAMES: Record<DayMark, string> = {
    rejected: "rounded-md bg-status-warning-surface-strong font-bold text-status-warning-strong ring-2 ring-inset ring-status-warning-icon",
    start: "rounded-l-md bg-primary font-bold text-primary-foreground",
    end: "rounded-r-md bg-primary font-bold text-primary-foreground",
    middle: "bg-primary/15",
    preview_middle: "bg-action-primary-surface",
    preview_end: "rounded-r-md bg-action-primary-surface-strong font-bold text-action-primary-strong outline-2 -outline-offset-2 outline-dashed outline-action-primary-focus",
    weekend: "bg-muted",
};

const EVENT_MARK_CLASS_NAMES: Record<HolidayReferenceEvent["classification"], string> = {
    "public-holiday": "h-1 w-3 rounded-full bg-current",
    observance: "size-1.5 rounded-full border border-current",
    unverified: "size-1.5 border border-dashed border-current",
};

export function LeaveDateCalendar({ model }: { model: Model }): ReactElement {
    const [month, setMonth] = useState<Date>(() => toCalendarDate(model.startDateValue));
    const [lastPicked, setLastPicked] = useState<string | null>(null);
    const year = Number(dateKey(month).slice(0, 4));
    const { data, error, isLoading, isValidating, mutate, supported, publicDates } = model.visibleCalendar;
    const events = !error ? data?.events ?? [] : [];
    const byDate = new Map<string, typeof events>();
    for (const event of events) byDate.set(event.date, [...(byDate.get(event.date) ?? []), event]);
    const today = dateKey(new Date());
    const requestable = getRequestableMonths(today);
    const { start, end } = model.draftDates;
    const { hoverDate } = model;
    const rejectedDate = model.dateRejection?.date;
    const cardRef = useRef<HTMLDivElement>(null);
    const trayRef = useRef<HTMLDivElement>(null);

    // Keeps a tap and its answer on screen together. A sticky tray grows with an explanation and could
    // cover the day it is about; beside the grid, the tray may have been scrolled away instead.
    useEffect(() => {
        const tray = trayRef.current;
        if (!tray || !lastPicked) return;
        const isSticky = getComputedStyle(tray).position === "sticky";
        if (!isSticky) tray.scrollIntoView({ block: "nearest" });
        const day = rejectedDate ? cardRef.current?.querySelector<HTMLElement>(`[data-day="${rejectedDate}"]`) : null;
        if (!day) return;
        day.style.scrollMarginBottom = isSticky ? `${tray.getBoundingClientRect().height}px` : "";
        day.scrollIntoView({ block: "nearest" });
        day.style.scrollMarginBottom = "";
    }, [rejectedDate, lastPicked]);

    const inRange = (key: string): boolean => !!start && !!end && key >= start && key <= end;
    const isBlocked = (key: string): boolean => !publicDates || !key.startsWith(year + "-") || publicDates.has(key) || !isWeekday(key) || isTooOldLeaveDate(key, today);
    // Only a lone start is both edges, so each day has one background and no class order to rely on.
    const hasMark = (mark: DayMark) => (date: Date): boolean => {
        const key = dateKey(date);
        if (key === rejectedDate) return mark === "rejected";
        if (key === start || key === end) return (mark === "start" && key === start) || (mark === "end" && (key === end || (!end && !hoverDate)));
        if (inRange(key)) return mark === "middle";
        if (hoverDate && key > start && key <= hoverDate) return mark === (key === hoverDate ? "preview_end" : "preview_middle");
        return mark === "weekend" && !isWeekday(key);
    };

    const pick = (key: string): void => {
        model.selectDraftDate(key);
        setLastPicked(key);
        if (key.slice(0, 7) !== dateKey(month).slice(0, 7)) setMonth(toCalendarDate(key));
    };

    return <CalendarEvents.Provider value={byDate}><section aria-label="เลือกวันที่ลา" data-calendar-month={dateKey(month).slice(0, 7)} className="min-w-0 space-y-3">
        {/* Never clip this card: the tray is sticky against the dialog's scroll area. */}
        <div ref={cardRef} className="@container min-w-0 rounded-xl border border-border-subtle">
        {/* One column with a sticky tray, or the grid beside everything else once the card itself is wide enough. */}
        <div className="@xl:grid @xl:grid-cols-[minmax(0,1fr)_17rem] @xl:grid-rows-[auto_auto_auto_1fr]">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pb-1 pt-2 @xl:col-start-2">
                <h3 className="text-[15px] font-bold text-content-heading">วันที่ลา</h3>
                <LeaveDateModeField model={model} />
            </div>
            <div className="min-w-0 px-2 pb-2 @xl:col-start-1 @xl:row-span-4 @xl:row-start-1 @xl:border-r @xl:border-border-subtle @xl:px-3 @xl:pt-1" onMouseLeave={() => model.setHoverDate(null)}
                onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) model.setHoverDate(null); }}>
                <DayPicker locale={th} weekStartsOn={0} timeZone={LEAVE_BUSINESS_TIME_ZONE} month={month}
                    captionLayout="dropdown"
                    startMonth={toCalendarDate(`${requestable.first}-01`)}
                    endMonth={toCalendarDate(`${requestable.last}-01`)}
                    onMonthChange={(next) => { setMonth(next); model.setCalendarYear(Number(dateKey(next).slice(0, 4))); }} navLayout="around"
                    disabled={model.isSubmitting}
                    onDayClick={(date, modifiers) => {
                        const key = dateKey(date);
                        if (!modifiers.disabled && key.startsWith(year + "-")) pick(key);
                    }}
                    onDayMouseEnter={(date) => model.setHoverDate(dateKey(date))}
                    onDayFocus={(date) => model.setHoverDate(dateKey(date))}
                    modifiers={{
                        selected: (date) => inRange(dateKey(date)),
                        range_start: hasMark("start"), range_end: hasMark("end"), range_middle: hasMark("middle"),
                        preview_middle: hasMark("preview_middle"), preview_end: hasMark("preview_end"),
                        rejected: hasMark("rejected"), weekend: hasMark("weekend"),
                        unavailable: (date) => isBlocked(dateKey(date)),
                        // Days that cannot be picked keep the quiet colour unless a mark gives them its own.
                        muted: (date) => isBlocked(dateKey(date)) && dateKey(date) !== rejectedDate && dateKey(date) !== start && dateKey(date) !== end,
                    }}
                    modifiersClassNames={{
                        range_start: MARK_CLASS_NAMES.start, range_end: MARK_CLASS_NAMES.end, range_middle: MARK_CLASS_NAMES.middle,
                        preview_middle: MARK_CLASS_NAMES.preview_middle, preview_end: MARK_CLASS_NAMES.preview_end,
                        rejected: MARK_CLASS_NAMES.rejected, weekend: MARK_CLASS_NAMES.weekend,
                        unavailable: "[&>button]:cursor-not-allowed", muted: "text-muted-foreground",
                    }}
                    formatters={{ formatCaption: (date) => formatCalendarDate(dateKey(date), true), formatYearDropdown: (date) => String(Number(dateKey(date).slice(0, 4)) + 543), formatWeekdayName: (date) => THAI_WEEKDAYS[date.getDay()] }}
                    labels={{ labelPrevious: () => "เดือนก่อนหน้า", labelNext: () => "เดือนถัดไป", labelGrid: (date) => formatCalendarDate(dateKey(date), true),
                        labelMonthDropdown: () => "เลือกเดือน", labelYearDropdown: () => "เลือกปี พ.ศ.",
                        labelDayButton: (date) => describeDay(dateKey(date), byDate.get(dateKey(date)) ?? [], isBlocked(dateKey(date)), isTooOldLeaveDate(dateKey(date), today)) }}
                    classNames={{ root: "w-full", months: "w-full", month: "relative w-full", month_caption: "flex min-h-11 items-center justify-center px-11 font-semibold", caption_label: "text-sm sm:text-base", dropdowns: "flex min-w-0 items-center justify-center gap-1", nav: "flex justify-between", button_previous: "absolute left-0 top-0 size-11 rounded-md hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring", button_next: "absolute right-0 top-0 size-11 rounded-md hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring", chevron: "mx-auto size-5 fill-current", month_grid: "w-full table-fixed border-collapse text-center text-sm", weekday: "h-9 text-xs font-medium text-muted-foreground", day: "p-0 text-center",
                        // The scroll margin keeps a keyboard-focused day clear of the tallest ordinary sticky tray.
                        day_button: "relative flex min-h-11 w-full flex-col items-center justify-center rounded-md hover:ring-1 hover:ring-ring focus-visible:scroll-mb-44 @xl:focus-visible:scroll-mb-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", today: "font-bold underline underline-offset-4" }}
                    components={{ DayButton: HolidayDayButton, Dropdown: CalendarNavigationDropdown }} />
            </div>
            <LeaveDateTray trayRef={trayRef} model={model} events={events} lastPicked={lastPicked} onPick={pick}
                onRestore={() => {
                    model.restoreCommittedDates();
                    setMonth(toCalendarDate(model.startDateValue));
                }} />
            {model.isMultiDay ? null : <div className="px-4 pt-3 @xl:col-start-2 @xl:pt-0"><LeavePeriodField model={model} /></div>}
            <ul aria-label="ความหมายของสัญลักษณ์ในปฏิทิน" className="flex flex-wrap content-start gap-x-4 gap-y-1.5 px-4 py-3 text-xs leading-5 text-content-muted @xl:col-start-2">
                <LegendItem mark={<span className={EVENT_MARK_CLASS_NAMES["public-holiday"]} />}>วันหยุด · เป็นวันเริ่ม/สิ้นสุดไม่ได้ อยู่กลางช่วงได้</LegendItem>
                <LegendItem mark={<span className={EVENT_MARK_CLASS_NAMES.observance} />}>วันสำคัญ · เลือกได้</LegendItem>
                <LegendItem mark={<span className={EVENT_MARK_CLASS_NAMES.unverified} />}>ยังไม่ยืนยันประเภท · เลือกได้</LegendItem>
                <LegendItem mark={<span className="size-3 rounded-[3px] bg-muted ring-1 ring-border-strong" />}>เสาร์–อาทิตย์</LegendItem>
            </ul>
        </div>
        </div>
        {isLoading ? <p role="status" className="text-xs">กำลังโหลดข้อมูลวันหยุด...</p> : null}
        {!supported ? <p role="status" className="text-xs">ไม่มีข้อมูลวันหยุดอ้างอิงสำหรับปีนี้ กรุณาเลือกปีที่มีข้อมูลก่อนยื่นลา</p> : error ? <div role="status" className="text-xs leading-5">
            <p>{error instanceof HolidayReferenceClientError && error.incomplete ? "ข้อมูลวันหยุดปีนี้ยังไม่ครบถ้วนหรือยังยืนยันช่วงข้อมูลไม่ได้" : "ไม่สามารถโหลดข้อมูลวันหยุดได้ในขณะนี้"} · กรุณาเลือกปีที่มีข้อมูลก่อนยื่นลา</p>
            <Button type="button" variant="ghost" disabled={model.isSubmitting} onClick={() => { if (!isValidating) void mutate(); }}>ลองใหม่</Button>
        </div> : data ? <AnnualHolidayOverview events={events} year={year} /> : null}
    </section></CalendarEvents.Provider>;
}

const CalendarEvents = createContext(new Map<string, readonly HolidayReferenceEvent[]>());

function describeDay(key: string, events: readonly HolidayReferenceEvent[], blocked: boolean, tooOld: boolean): string {
    return [
        formatCalendarDate(key),
        ...(isWeekday(key) ? [] : ["วันหยุดสุดสัปดาห์"]),
        ...events.map((event) => `${holidayDisplayName(event.name)} (${HOLIDAY_LABELS[event.classification]})`),
        ...(tooOld ? [LEAVE_VALIDATION_MESSAGES.emergencyBackdateTooOld] : blocked ? ["เลือกเป็นวันเริ่มต้นหรือสิ้นสุดไม่ได้ ลาคร่อมได้"] : []),
    ].join(" · ");
}

function LegendItem({ mark, children }: { mark: ReactNode; children: ReactNode }): ReactElement {
    return <li className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="inline-flex shrink-0">{mark}</span>{children}</li>;
}

function LeaveDateModeField({ model }: { model: Model }): ReactElement {
    return (
        <div role="group" aria-label="จำนวนวันลา" className="grid min-w-44 max-w-60 flex-1 grid-cols-2 gap-1 rounded-lg bg-muted p-1">
            <button
                type="button"
                aria-pressed={!model.isMultiDay}
                disabled={model.isSubmitting}
                onClick={model.switchToSingleDay}
                className={getDateModeButtonClassName(!model.isMultiDay)}
            >
                วันเดียว
            </button>
            <button
                type="button"
                aria-pressed={model.isMultiDay}
                disabled={model.isSubmitting}
                onClick={model.switchToMultiDay}
                className={getDateModeButtonClassName(model.isMultiDay)}
            >
                หลายวัน
            </button>
        </div>
    );
}

function getDateModeButtonClassName(isSelected: boolean): string {
    return cn(
        "h-11 rounded-md px-3 text-sm font-medium transition-[color,background-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
        isSelected
            ? "bg-background text-primary shadow-xs"
            : "text-muted-foreground hover:text-foreground",
    );
}

function CalendarNavigationDropdown({ options, className: _className, ...props }: DropdownProps): ReactElement {
    return <select {...props} className="min-h-11 max-w-full shrink-0 rounded-md border border-input bg-background px-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
        {options?.map(({ value, label, disabled }) => <option key={value} value={value} disabled={disabled}>{label}</option>)}
    </select>;
}

function HolidayDayButton(props: DayButtonProps): ReactElement {
    const byDate = useContext(CalendarEvents);
    const { day, modifiers, children } = props;
    const items = byDate.get(dateKey(day.date)) ?? [];
    return <DayButton {...props} aria-disabled={props.disabled || modifiers.unavailable} aria-current={modifiers.today ? "date" : undefined}
        aria-pressed={!!(modifiers.selected || modifiers.range_start || modifiers.range_end)}>
        {children}<span aria-hidden="true" className="flex h-2 items-center gap-0.5">{[...new Set(items.map((item) => item.classification))].map((classification) => <span key={classification} className={EVENT_MARK_CLASS_NAMES[classification]} />)}</span>
    </DayButton>;
}
