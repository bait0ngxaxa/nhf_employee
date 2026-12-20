import { z } from "zod";

export const MAX_HOLIDAY_REFERENCE_EVENTS = 2000;

export const HOLIDAY_YEAR_RADIUS = 2;

// New requests and calendar previews share this window.
export function isSupportedHolidayYear(year: number, currentYear: number): boolean {
    return Number.isInteger(year) && year >= currentYear - HOLIDAY_YEAR_RADIUS && year <= currentYear + HOLIDAY_YEAR_RADIUS;
}

export const holidayReferenceEventSchema = z.object({
    date: z.iso.date(),
    name: z.string().trim().min(1).max(500),
    classification: z.enum(["public-holiday", "observance", "unverified"]),
});

export const normalizedHolidayYearSchema = z.object({
    year: z.number().int().min(1900).max(9999),
    events: z.array(holidayReferenceEventSchema).min(1).max(MAX_HOLIDAY_REFERENCE_EVENTS),
}).refine(({ year, events }) => events.every((event) => event.date.startsWith(`${year}-`)));

export const holidayReferenceSchema = normalizedHolidayYearSchema.and(z.object({
    revision: z.string().min(1).max(191),
}));

export type HolidayReferenceEvent = z.infer<typeof holidayReferenceEventSchema>;
export type HolidayReference = z.infer<typeof holidayReferenceSchema>;
