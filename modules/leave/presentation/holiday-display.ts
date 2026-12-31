import { getBusinessDayOfWeek } from "../domain/business-date";
import { isWeekday } from "../domain/utils";
import type { HolidayReferenceEvent } from "../schemas/holiday-reference";

// Exact source-title pairs checked against Google's Thai/English feeds. Unknown
// titles stay unchanged; localization never determines identity or classification.
const THAI_NAMES: Readonly<Record<string, string>> = {
    "Valentine's Day": "วันวาเลนไทน์",
    "Chakri Day": "วันจักรี",
    "Songkran Holiday": "วันสงกรานต์",
    "Songkran": "วันสงกรานต์",
    "Chulalongkorn Day": "วันปิยมหาราช",
    "Constitution Day": "วันรัฐธรรมนูญ",
    "New Year's Eve": "วันสิ้นปี",
};

export function holidayDisplayName(name: string): string {
    return THAI_NAMES[name] ?? name;
}

export const HOLIDAY_LABELS: Record<HolidayReferenceEvent["classification"], string> = {
    "public-holiday": "วันหยุดตาม Google",
    observance: "วันสำคัญ",
    unverified: "ยังไม่ยืนยันประเภท",
};

const DATE_FORMAT = new Intl.DateTimeFormat("th-TH", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok",
});
const MONTH_FORMAT = new Intl.DateTimeFormat("th-TH", {
    month: "long", year: "numeric", timeZone: "Asia/Bangkok",
});

export function formatCalendarDate(date: string, monthOnly = false): string {
    if (!date) return "ยังไม่ได้เลือก";
    return (monthOnly ? MONTH_FORMAT : DATE_FORMAT).format(new Date(`${date}T12:00:00+07:00`));
}

/** Weekday abbreviations, Sunday first. Intl spells Thursday "พฤหัส", so they are fixed here. */
export const THAI_WEEKDAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"] as const;

export function formatBuddhistYear(year: number): string {
    return String(year + 543);
}

const SHORT_DATE_FORMAT = new Intl.DateTimeFormat("th-TH", {
    day: "numeric", month: "short", timeZone: "Asia/Bangkok",
});

/** "พฤ. 10 ธ.ค." or, with the Buddhist-era year, "พฤ. 10 ธ.ค. 2569". */
export function formatShortThaiDate(date: string, withYear = false): string {
    const short = `${THAI_WEEKDAYS[getBusinessDayOfWeek(date)]}. ${SHORT_DATE_FORMAT.format(new Date(`${date}T12:00:00+07:00`))}`;
    return withYear ? `${short} ${formatBuddhistYear(Number(date.slice(0, 4)))}` : short;
}

export function formatShortThaiRange(start: string, end: string): string {
    return start === end ? formatShortThaiDate(start, true) : `${formatShortThaiDate(start)} – ${formatShortThaiDate(end, true)}`;
}

/** The shortest form, for a button: "พ. 15 ม.ค.", "13–15 ม.ค." or "30 ม.ค. – 3 ก.พ.". */
export function formatCompactThaiRange(start: string, end: string): string {
    return start === end ? formatShortThaiDate(start) : formatDayMonthRange(start, end);
}

/** For a list row, without the weekday: "9 เม.ย. 2570", "22–24 มี.ค. 2570" or "30 มี.ค. – 2 เม.ย. 2570". */
export function formatCompactThaiRangeWithYear(start: string, end: string): string {
    const year = formatBuddhistYear(Number(end.slice(0, 4)));
    return `${start === end ? formatDayMonth(start) : formatDayMonthRange(start, end)} ${year}`;
}

function formatDayMonth(date: string): string {
    return SHORT_DATE_FORMAT.format(new Date(`${date}T12:00:00+07:00`));
}

function formatDayMonthRange(start: string, end: string): string {
    return start.slice(0, 7) === end.slice(0, 7)
        ? `${Number(start.slice(8))}–${formatDayMonth(end)}`
        : `${formatDayMonth(start)} – ${formatDayMonth(end)}`;
}

/** One "date name" label per public holiday that falls on a weekday inside the range. */
export function listWeekdayHolidays(events: readonly HolidayReferenceEvent[], start: string, end: string): string[] {
    const names = new Map<string, string>();
    for (const { date, name, classification } of events) {
        if (classification === "public-holiday" && date >= start && date <= end && isWeekday(date) && !names.has(date)) names.set(date, name);
    }
    return [...names].sort(([left], [right]) => left.localeCompare(right))
        .map(([date, name]) => `${formatShortThaiDate(date)} ${holidayDisplayName(name)}`);
}

/** Why a day that looks like a holiday still counts as leave; null for an ordinary day. */
export function describeCountedEvent(events: readonly HolidayReferenceEvent[], date: string): string | null {
    const onDate = events.filter((event) => event.date === date);
    if (onDate.some((event) => event.classification === "public-holiday")) return null;
    const event = onDate.find((item) => item.classification === "observance") ?? onDate[0];
    if (!event) return null;
    const label = `${formatShortThaiDate(date)} ${holidayDisplayName(event.name)}`;
    return event.classification === "observance"
        ? `${label} เป็นวันสำคัญ ไม่ใช่วันหยุด จึงนับเป็นวันลา`
        : `${label} ยังไม่ยืนยันประเภท ระบบนับเป็นวันทำงาน`;
}
