import { holidayContent, type HolidayContent } from "../../domain/holiday-snapshot";
import { downloadHolidayFeed, HolidayReferenceError, parseGoogleHolidayReference } from "./google-holiday-reference";

export type HolidaySource = Parameters<typeof downloadHolidayFeed>[0];
export type Candidate = { source: HolidaySource; content: HolidayContent; fallbackReason?: string };

export function holidayFeedForRun(): (year: number) => Promise<Candidate | { failure: string }> {
    const feeds = new Map<HolidaySource, Promise<string>>();
    return async year => {
        const errors: string[] = [];
        for (const source of ["GOOGLE_TH", "GOOGLE_EN"] as const) {
            const feed = feeds.get(source) ?? downloadHolidayFeed(source);
            feeds.set(source, feed);
            try {
                const parsed = parseGoogleHolidayReference(await feed, year);
                return { source, content: holidayContent(year, parsed.events), fallbackReason: errors[0] };
            } catch (error) {
                errors.push(error instanceof HolidayReferenceError ? error.reason : "invalid-content");
            }
        }
        return { failure: errors.join("/") };
    };
}
