import { addCalendarDays, toDateOnlyString } from "../domain/business-date";
import { isWeekday, isWorkingDay } from "../domain/utils";

export type LeaveDateSlot = "start" | "end";

export interface LeaveDateDraft {
    start: string;
    end: string;
}

export interface LeaveDateRejection {
    date: string;
    slot: "single" | LeaveDateSlot;
    kind: "weekend" | "public-holiday";
    /** Working days that can be picked instead, earliest first. */
    suggestions: readonly string[];
}

interface LeaveDateSelectionState {
    isMultiDay: boolean;
    activeSlot: LeaveDateSlot;
    dates: LeaveDateDraft;
}

const SUGGESTION_SEARCH_DAYS = 31;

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

/** Explains why a weekend or public holiday cannot be a boundary; null for a working day. */
export function rejectLeaveDate(
    { isMultiDay, activeSlot, dates }: LeaveDateSelectionState,
    date: string,
    publicDates: ReadonlySet<string>,
): LeaveDateRejection | null {
    if (isWorkingDay(date, publicDates)) return null;
    const kind = isWeekday(date) ? "public-holiday" : "weekend";
    const next = findWorkingDay(date, 1, publicDates);
    // Without a start, a pick in the end slot becomes the start.
    if (isMultiDay && activeSlot === "end" && dates.start) {
        const previous = findWorkingDay(date, -1, publicDates);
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

function findWorkingDay(from: string, step: 1 | -1, publicDates: ReadonlySet<string>): string | null {
    for (let offset = 1; offset <= SUGGESTION_SEARCH_DAYS; offset++) {
        const date = toDateOnlyString(addCalendarDays(from, offset * step));
        if (date.slice(0, 4) !== from.slice(0, 4)) return null;
        if (isWorkingDay(date, publicDates)) return date;
    }
    return null;
}
