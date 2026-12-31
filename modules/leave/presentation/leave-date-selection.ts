import { addCalendarDays, getBusinessDate, toDateOnlyString, type BusinessDateInput } from "../domain/business-date";
import { EMERGENCY_BACKDATE_LIMIT_DAYS, isPastDate, isWeekday, isWithinEmergencyBackdateWindow, isWorkingDay } from "../domain/utils";
import { HOLIDAY_YEAR_RADIUS } from "../schemas/holiday-reference";

export type LeaveDateSlot = "start" | "end";

export interface LeaveDateDraft {
    start: string;
    end: string;
}

export interface LeaveDateRejection {
    date: string;
    slot: "single" | LeaveDateSlot;
    kind: "weekend" | "public-holiday" | "too-old";
    /** Working days that can be picked instead, earliest first. */
    suggestions: readonly string[];
}

interface LeaveDateSelectionState {
    isMultiDay: boolean;
    activeSlot: LeaveDateSlot;
    dates: LeaveDateDraft;
}

const SUGGESTION_SEARCH_DAYS = 31;

/** The first and last month that hold a day the server accepts, as YYYY-MM. */
export function getRequestableMonths(today: BusinessDateInput = new Date()): { first: string; last: string } {
    return {
        first: getOldestLeaveDate(today).slice(0, 7),
        last: `${getBusinessDate(today).year + HOLIDAY_YEAR_RADIUS}-12`,
    };
}

/** A past day outside the emergency window, which the server refuses for every leave type. */
export function isTooOldLeaveDate(date: string, today: BusinessDateInput = new Date()): boolean {
    return isPastDate(date, today) && !isWithinEmergencyBackdateWindow(date, today);
}

/** Moves the draft to a working day. The end slot stays active, so the next pick adjusts the end. */
export function applyLeaveDate({ isMultiDay, activeSlot, dates }: LeaveDateSelectionState, date: string): {
    dates: LeaveDateDraft;
    activeSlot: LeaveDateSlot;
} {
    if (!isMultiDay) return { dates: { start: date, end: date }, activeSlot: "start" };
    if (activeSlot === "start") {
        return { dates: { start: date, end: dates.end && date <= dates.end ? dates.end : "" }, activeSlot: "end" };
    }
    if (!dates.start || date < dates.start) return { dates: { start: date, end: "" }, activeSlot: "end" };
    return { dates: { start: dates.start, end: date }, activeSlot: "end" };
}

/**
 * Empties the slot a rejected day was meant for, so the dates stay pending until the user replaces them.
 * A day before the start would have restarted the range, so both slots are empty then.
 */
export function clearRejectedSlot({ activeSlot, dates }: LeaveDateSelectionState, { slot }: LeaveDateRejection): {
    dates: LeaveDateDraft;
    activeSlot: LeaveDateSlot;
} {
    if (slot === "end") return { dates: { start: dates.start, end: "" }, activeSlot: "end" };
    const keepsEnd = slot === "start" && activeSlot === "start";
    return { dates: { start: "", end: keepsEnd ? dates.end : "" }, activeSlot: "start" };
}

/** Explains why a day that is too old, a weekend or a public holiday cannot be a boundary; null for a day that can. */
export function rejectLeaveDate(
    { isMultiDay, activeSlot, dates }: LeaveDateSelectionState,
    date: string,
    publicDates: ReadonlySet<string>,
    today: BusinessDateInput = new Date(),
): LeaveDateRejection | null {
    if (isTooOldLeaveDate(date, today)) {
        const oldest = getOldestLeaveDate(today);
        const first = isWorkingDay(oldest, publicDates) ? oldest : findWorkingDay(oldest, 1, publicDates);
        // In the end slot the day restarts the range, so only an earlier start can replace it.
        const isRestart = !isMultiDay || activeSlot === "start" || !dates.start || (first !== null && first < dates.start);
        return { date, slot: isMultiDay ? "start" : "single", kind: "too-old", suggestions: first && isRestart ? [first] : [] };
    }
    if (isWorkingDay(date, publicDates)) return null;
    const kind = isWeekday(date) ? "public-holiday" : "weekend";
    const next = findWorkingDay(date, 1, publicDates);
    // Without a start, a pick in the end slot becomes the start.
    if (isMultiDay && activeSlot === "end" && dates.start) {
        const earlier = findWorkingDay(date, -1, publicDates);
        const previous = earlier && !isTooOldLeaveDate(earlier, today) ? earlier : null;
        // A pick before the start restarts the range there, so only earlier days can replace it.
        if (date < dates.start) {
            const restart = next && next < dates.start ? next : previous;
            return { date, slot: "start", kind, suggestions: restart ? [restart] : [] };
        }
        const suggestions = [previous, next]
            .filter((suggestion): suggestion is string => suggestion !== null && suggestion >= dates.start);
        return { date, slot: "end", kind, suggestions };
    }
    return { date, slot: isMultiDay ? "start" : "single", kind, suggestions: next ? [next] : [] };
}

function getOldestLeaveDate(today: BusinessDateInput): string {
    return toDateOnlyString(addCalendarDays(today, -EMERGENCY_BACKDATE_LIMIT_DAYS));
}

function findWorkingDay(from: string, step: 1 | -1, publicDates: ReadonlySet<string>): string | null {
    for (let offset = 1; offset <= SUGGESTION_SEARCH_DAYS; offset++) {
        const date = toDateOnlyString(addCalendarDays(from, offset * step));
        if (date.slice(0, 4) !== from.slice(0, 4)) return null;
        if (isWorkingDay(date, publicDates)) return date;
    }
    return null;
}
