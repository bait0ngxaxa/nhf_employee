"use client";

import type { ReactElement } from "react";
import type { HolidayReferenceEvent } from "../schemas/holiday-reference";
import { formatCalendarDate, holidayDisplayName, HOLIDAY_LABELS } from "./holiday-display";

export function HolidayEventList({ events }: { events: readonly HolidayReferenceEvent[] }): ReactElement {
    return <ul className="space-y-2 text-sm leading-6">{events.map((event) => <li key={JSON.stringify(event)} className="break-words">
        <span>{holidayDisplayName(event.name)}</span>
        <span className="block text-xs text-muted-foreground">{HOLIDAY_LABELS[event.classification]}</span>
    </li>)}</ul>;
}

export function AnnualHolidayOverview({ events, year }: { events: readonly HolidayReferenceEvent[]; year: number }): ReactElement {
    return <details className="border-t pt-3">
        <summary className="min-h-11 cursor-pointer text-sm font-medium">รายการวันหยุดทั้งปี {year + 543} · {events.length} รายการ</summary>
        <div role="region" aria-label="รายการวันหยุดทั้งปี" tabIndex={0} className="max-h-64 space-y-4 overflow-y-auto overscroll-contain py-2 focus-visible:ring-2 focus-visible:ring-ring">
            {Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`).map((prefix) => {
                const monthEvents = events.filter((event) => event.date.startsWith(prefix));
                return monthEvents.length ? <section key={prefix}>
                    <h4 className="mb-2 text-sm font-semibold">{formatCalendarDate(`${prefix}-01`, true)}</h4>
                    {monthEvents.map((event) => <div key={JSON.stringify(event)} className="mb-2"><time className="text-xs text-muted-foreground" dateTime={event.date}>{formatCalendarDate(event.date)}</time><HolidayEventList events={[event]} /></div>)}
                </section> : null;
            })}
        </div>
    </details>;
}
