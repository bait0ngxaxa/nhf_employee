"use client";

import { useEffect, useId, useRef, useState, type ReactElement, type Ref, type RefObject } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormField, FormItem, FormMessage } from "@/components/ui/form";
import { cn } from "@/lib/ui/utils";
import type { LeaveDurationBreakdown } from "../domain/utils";
import type { HolidayReferenceEvent } from "../schemas/holiday-reference";
import { LEAVE_VALIDATION_MESSAGES } from "../schemas/leave";
import type { useLeaveRequestFormModel } from "./dashboard/hooks/useLeaveRequestFormModel";
import { describeCountedEvent, formatCompactThaiRange, formatShortThaiDate, formatShortThaiRange, holidayDisplayName, listWeekdayHolidays } from "./holiday-display";
import type { LeaveDateRejection, LeaveDateSlot } from "./leave-date-selection";
import { formatLeaveDays } from "./liff/leave-format";

type Model = ReturnType<typeof useLeaveRequestFormModel>;

interface LeaveDateTrayProps {
    trayRef: RefObject<HTMLDivElement | null>;
    model: Model;
    /** Events of the year on screen. */
    events: readonly HolidayReferenceEvent[];
    lastPicked: string | null;
    onPick: (date: string) => void;
    onRestore: () => void;
}

const SLOT_LABELS: Record<LeaveDateRejection["slot"], string> = { single: "วันที่ลา", start: "วันเริ่มต้น", end: "วันสิ้นสุด" };
const FIX_VERBS: Record<LeaveDateRejection["slot"], string> = { single: "ใช้", start: "เริ่ม", end: "สิ้นสุด" };
const PERIODS = [
    { value: "FULL_DAY", label: "เต็มวัน" },
    { value: "MORNING", label: "ครึ่งเช้า" },
    { value: "AFTERNOON", label: "ครึ่งบ่าย" },
] as const;

/**
 * Holds only what answers a tap: the status and, for a range, the slots that decide the next tap.
 * Below the grid it stays at the bottom of the dialog's scroll area, so every pick is answered in
 * view; beside the grid (@xl, the card's own width) it does not need to. No ancestor up to that scroll area may clip overflow, or the sticky position is lost.
 * The negative offset cancels the scroll area's bottom padding (py-5), which sticky boxes respect.
 */
export function LeaveDateTray({ trayRef, model, events, lastPicked, onPick, onRestore }: LeaveDateTrayProps): ReactElement {
    const activeSlotRef = useRef<HTMLElement>(null);
    const [focusRequest, setFocusRequest] = useState(0);
    const handledFocusRequest = useRef(focusRequest);
    const { takeDatesAttention } = model;
    const namesWayBack = model.dateRejection !== null && model.canNameCommittedDates;

    useEffect(() => {
        const needsAttention = takeDatesAttention();
        if (!needsAttention && handledFocusRequest.current === focusRequest) return;
        handledFocusRequest.current = focusRequest;
        if (needsAttention) trayRef.current?.scrollIntoView({ block: "end" });
        activeSlotRef.current?.focus({ preventScroll: true });
    }, [trayRef, takeDatesAttention, focusRequest]);

    // For controls that disappear once used. Focus leaves the grid first: where a tap does not move
    // it, DayPicker would otherwise take it back to a day when the month changes.
    const focusActiveSlotAfter = (action: () => void): void => {
        activeSlotRef.current?.focus({ preventScroll: true });
        action();
        setFocusRequest((count) => count + 1);
    };

    return (
        <div
            ref={trayRef}
            data-testid="leave-date-tray"
            className="sticky -bottom-5 z-10 flex flex-col gap-2 border-y border-border-subtle bg-surface-raised px-4 py-2.5 @xl:static @xl:col-start-2 @xl:border-y-0"
        >
            {model.hasPendingDates && !namesWayBack ? (
                <Button
                    type="button"
                    variant="ghost"
                    className="-my-2.5 -mr-2 min-h-11 self-end px-2"
                    disabled={model.isSubmitting}
                    onClick={() => focusActiveSlotAfter(onRestore)}
                >
                    คืนค่าวันที่เดิม
                </Button>
            ) : null}
            {model.isMultiDay ? (
                <div className="grid grid-cols-2 gap-2">
                    {(["start", "end"] as const).map((slot) => (
                        <DateSlotButton
                            key={slot}
                            slot={slot}
                            model={model}
                            buttonRef={model.activeSlot === slot ? (node) => { activeSlotRef.current = node; } : undefined}
                        />
                    ))}
                </div>
            ) : null}
            {/* A single day has no slot to tap, so its status is what focus returns to. */}
            <div
                ref={model.isMultiDay ? undefined : (node) => { activeSlotRef.current = node; }}
                tabIndex={model.isMultiDay ? undefined : -1}
                className={cn("flex flex-col justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", model.isMultiDay ? "min-h-12" : "min-h-10")}
            >
                {model.dateRejection ? (
                    <RejectionNotice
                        rejection={model.dateRejection}
                        events={events}
                        disabled={model.isSubmitting}
                        onFix={(date) => focusActiveSlotAfter(() => onPick(date))}
                        wayBack={namesWayBack ? formatCompactThaiRange(model.startDateValue, model.endDateValue) : null}
                        onRestore={() => focusActiveSlotAfter(onRestore)}
                    />
                ) : model.previewBreakdown && model.hoverDate ? (
                    <p aria-hidden="true" className="text-sm leading-6 text-action-primary-foreground">
                        {describePreview(model.draftDates.start, model.hoverDate, model.previewBreakdown, events)}
                    </p>
                ) : null}
                {/* Stays mounted so changes are announced; a preview only hides it visually. */}
                <div aria-live="polite" aria-atomic="true" className={model.previewBreakdown ? "sr-only" : undefined}>
                    {model.dateRejection ? null : <SelectionStatus model={model} events={events} lastPicked={lastPicked} />}
                </div>
            </div>
        </div>
    );
}

function SlotText({ label, date, placeholder }: { label: string; date: string; placeholder: string }): ReactElement {
    return (
        <>
            <span className="text-xs font-semibold text-content-muted">{label}</span>
            <span className={cn("text-[15px] leading-6", date ? "font-bold text-content-heading" : "font-medium text-content-muted")}>
                {date ? formatShortThaiDate(date) : placeholder}
            </span>
        </>
    );
}

function DateSlotButton({ slot, model, buttonRef }: {
    slot: LeaveDateSlot;
    model: Model;
    buttonRef: Ref<HTMLButtonElement> | undefined;
}): ReactElement {
    const isActive = model.activeSlot === slot;
    return (
        <button
            ref={buttonRef}
            type="button"
            aria-pressed={isActive}
            disabled={model.isSubmitting}
            onClick={() => model.setActiveSlot(slot)}
            className={cn(
                "flex min-h-14 min-w-0 flex-col justify-center rounded-lg px-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50",
                isActive ? "border-2 border-action-primary-focus bg-action-primary-surface" : "border border-input bg-background",
            )}
        >
            <SlotText
                label={SLOT_LABELS[slot]}
                date={model.draftDates[slot]}
                placeholder={slot === "end" && isActive ? "กำลังเลือก…" : "แตะวันในปฏิทิน"}
            />
        </button>
    );
}

export function LeavePeriodField({ model }: { model: Model }): ReactElement {
    const name = useId();
    return (
        <FormField
            control={model.form.control}
            name="period"
            render={({ field }) => (
                <FormItem>
                    <div role="radiogroup" aria-label="ช่วงเวลา" className="grid min-h-14 grid-cols-3 gap-1 rounded-lg bg-muted p-1">
                        {PERIODS.map(({ value, label }) => (
                            <label key={value} className="relative flex min-h-11 cursor-pointer items-center justify-center rounded-md px-2 text-sm font-medium text-muted-foreground transition-[color,background-color,box-shadow] hover:text-foreground has-[:checked]:bg-background has-[:checked]:text-primary has-[:checked]:shadow-xs has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:disabled]:pointer-events-none has-[:disabled]:opacity-50">
                                <input
                                    type="radio"
                                    name={name}
                                    value={value}
                                    checked={field.value === value}
                                    disabled={model.isSubmitting}
                                    onChange={() => field.onChange(value)}
                                    onBlur={field.onBlur}
                                    className="sr-only"
                                />
                                {label}
                            </label>
                        ))}
                    </div>
                    <FormMessage />
                </FormItem>
            )}
        />
    );
}

function RejectionNotice({ rejection, events, disabled, onFix, wayBack, onRestore }: {
    rejection: LeaveDateRejection;
    events: readonly HolidayReferenceEvent[];
    disabled: boolean;
    onFix: (date: string) => void;
    /** The dates in the request, when they can be used again. */
    wayBack: string | null;
    onRestore: () => void;
}): ReactElement {
    const { date, slot, kind, suggestions } = rejection;
    const onDate = events.filter((event) => event.date === date);
    const holiday = onDate.find((event) => event.classification === "public-holiday") ?? onDate[0];
    const isTooOld = kind === "too-old";
    const reason = isTooOld ? LEAVE_VALIDATION_MESSAGES.emergencyBackdateTooOld
        : !holiday ? "วันหยุดสุดสัปดาห์"
        : holidayDisplayName(holiday.name) + (kind === "weekend" ? " (ตรงวันเสาร์–อาทิตย์)" : "");
    const subject = kind === "public-holiday" ? "วันหยุดนักขัตฤกษ์ " : "";
    return (
        <div role="alert" className="space-y-2 rounded-lg border border-status-warning-border bg-status-warning-surface px-3 py-2.5">
            <div className="flex gap-2.5">
                <TriangleAlert className="mt-0.5 size-5 shrink-0 text-status-warning-icon" aria-hidden="true" />
                <div className="min-w-0 space-y-1">
                    <p className="break-words text-sm font-bold leading-6 text-status-warning-strong">{formatShortThaiDate(date)} · {reason}</p>
                    {isTooOld ? null : <p className="text-sm leading-6 text-content-body">
                        {slot === "end"
                            ? `${subject}เลือกเป็นวันสิ้นสุดไม่ได้ · ลาคร่อมวันนี้ได้ โดยเลือกวันทำงานเป็นวันสิ้นสุด ระบบไม่นับวันหยุดเป็นวันลา`
                            : `${subject}เลือกเป็น${SLOT_LABELS[slot]}ไม่ได้ · กรุณาเลือกวันทำงาน (จันทร์–ศุกร์ที่ไม่ใช่วันหยุด)`}
                    </p>}
                </div>
            </div>
            {suggestions.length || wayBack ? (
                // Narrow padding fits two buttons on one line on the smallest phones.
                <div className="flex flex-wrap gap-1">
                    {suggestions.map((suggestion) => (
                        <Button
                            key={suggestion}
                            type="button"
                            variant="outline"
                            className="min-h-11 px-2 border-status-warning-border-strong bg-status-warning-surface-strong text-status-warning-strong hover:bg-status-warning-surface hover:text-status-warning-strong"
                            disabled={disabled}
                            onClick={() => onFix(suggestion)}
                        >
                            {FIX_VERBS[slot]} {formatShortThaiDate(suggestion)}
                        </Button>
                    ))}
                    {wayBack ? (
                        <Button
                            type="button"
                            variant="ghost"
                            className="min-h-11 px-1.5 text-status-warning-strong hover:bg-status-warning-surface-strong hover:text-status-warning-strong"
                            disabled={disabled}
                            onClick={onRestore}
                        >
                            กลับไปใช้ {wayBack}
                        </Button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

function SelectionStatus({ model, events, lastPicked }: {
    model: Model;
    events: readonly HolidayReferenceEvent[];
    lastPicked: string | null;
}): ReactElement {
    const { start, end } = model.draftDates;
    if (!start || !end) {
        return (
            <p className="text-sm leading-6 text-content-body">
                {start ? "เลือกวันสิ้นสุด · วันหยุดอยู่กลางช่วงลาได้ และไม่นับเป็นวันลา"
                    : `แตะวันทำงานในปฏิทินเพื่อเลือก${model.isMultiDay ? SLOT_LABELS.start : SLOT_LABELS.single}`}
            </p>
        );
    }
    // The label would wrap the line on a phone; the check mark and the grid already say it visually.
    const committed = <><span className="sr-only">วันที่ในคำขอ: </span>{formatShortThaiRange(model.startDateValue, model.endDateValue)}</>;
    if (model.hasPendingDates || !model.breakdown || model.requestDateError) {
        const draftWarning = model.visibleCalendar.isLoading ? null : model.draftDateWarning;
        const warning = draftWarning ?? (model.hasPendingDates ? null : model.requestDateError);
        return (
            <div className="text-sm leading-6">
                {warning ? <p className="font-medium text-status-danger-strong">{warning}</p> : null}
                {model.hasPendingDates ? null : <p className="text-content-muted">{committed}</p>}
            </div>
        );
    }
    const pickedNote = lastPicked === start || lastPicked === end ? describeCountedEvent(events, lastPicked) : null;
    const skipped = listSkippedDays(start, end, model.breakdown, model.rangeHolidayEvents);
    const detail = pickedNote ?? (skipped ? `ไม่นับ ${skipped}` : model.isMultiDay ? "แตะช่องวันที่ด้านบนเพื่อแก้เฉพาะวันนั้น" : null);
    return (
        <div className="flex items-start gap-2.5">
            <Check className="mt-0.5 size-5 shrink-0 text-status-success-icon" aria-hidden="true" />
            <div className="min-w-0 text-sm leading-6">
                <p className="font-bold text-content-heading">{committed} · {`ลา\u00a0${formatLeaveDays(model.breakdown.requestedDays)}\u00a0วัน`}</p>
                {detail ? <p className="break-words text-content-muted">{detail}</p> : null}
            </div>
        </div>
    );
}

const MAX_HOLIDAY_NAMES = 2;

/** Names only the first holidays, so a long range cannot grow the sticky tray; the review lists them all. */
function listSkippedDays(start: string, end: string, breakdown: LeaveDurationBreakdown, events: readonly HolidayReferenceEvent[]): string {
    const holidays = listWeekdayHolidays(events, start, end);
    const named = holidays.slice(0, MAX_HOLIDAY_NAMES).join(", ");
    const unnamed = holidays.length - MAX_HOLIDAY_NAMES;
    return [
        ...(named ? [unnamed > 0 ? `${named} และวันหยุดอีก ${unnamed} วัน` : named] : []),
        ...(breakdown.weekendDays > 0 ? [`เสาร์–อาทิตย์ ${breakdown.weekendDays} วัน`] : []),
    ].join(", ");
}

function describePreview(start: string, end: string, breakdown: LeaveDurationBreakdown, events: readonly HolidayReferenceEvent[]): string {
    const skipped = listSkippedDays(start, end, breakdown, events);
    return `ตัวอย่าง: ${formatShortThaiDate(start)} – ${formatShortThaiDate(end)} · ${breakdown.workingDays} วันทำงาน${skipped ? ` · ไม่นับ ${skipped}` : ""}`;
}
