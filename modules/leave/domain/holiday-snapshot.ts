import { createHash } from "node:crypto";
import type { z } from "zod";
import { normalizedHolidayYearSchema } from "../schemas/holiday-reference";

function digest(text: string): string {
    return createHash("sha256").update(text).digest("hex");
}

export interface HolidayContent {
    year: number;
    events: Array<z.infer<typeof normalizedHolidayYearSchema>["events"][number] & { identity: string }>;
    contentHash: string;
    publicDates: Set<string>;
    observances: number;
    unverified: number;
}

export function holidayContent(year: number, input: unknown): HolidayContent {
    const { events } = normalizedHolidayYearSchema.parse({ year, events: input });
    const unique = new Map(events.map(event => [JSON.stringify([event.date, event.classification, event.name]), event]));
    const keys = [...unique.keys()].sort();
    const normalized = keys.map(key => {
        const event = unique.get(key);
        if (!event) throw new Error("Missing holiday event");
        return { ...event, identity: digest(key) };
    });
    const publicDates = new Set(normalized.filter(e => e.classification === "public-holiday").map(e => e.date));
    if (!publicDates.size || new Set(normalized.map(e => Math.floor((Number(e.date.slice(5, 7)) - 1) / 3))).size !== 4) {
        throw new Error("Incomplete holiday content");
    }
    return {
        year, events: normalized, publicDates, contentHash: digest(JSON.stringify(keys)),
        observances: normalized.filter(e => e.classification === "observance").length,
        unverified: normalized.filter(e => e.classification === "unverified").length,
    };
}

export function holidayChanges(previous: HolidayContent | undefined, next: HolidayContent): {
    added: string[]; removed: string[]; classificationChanges: string[]; previousPublicCount: number;
} {
    const before = previous?.publicDates ?? new Set<string>();
    // Compare classification multisets per date, even when a fallback changes names.
    function classes(content: HolidayContent | undefined): Map<string, string[]> {
        const result = new Map<string, string[]>();
        for (const event of content?.events ?? []) {
            const values = result.get(event.date) ?? [];
            values.push(event.classification);
            result.set(event.date, values);
        }
        return result;
    }
    const oldClasses = classes(previous);
    const newClasses = classes(next);
    return {
        added: [...next.publicDates].filter(d => !before.has(d)),
        removed: [...before].filter(d => !next.publicDates.has(d)),
        previousPublicCount: before.size,
        classificationChanges: [...oldClasses.keys()].filter(d => newClasses.has(d)
            && oldClasses.get(d)?.join() !== newClasses.get(d)?.join()),
    };
}

const HOUR_MS = 3_600_000;
const STALE_AFTER_MS = 48 * HOUR_MS;

export function holidayHealth(valid: boolean, verifiedAt: Date | null, outcome: string | undefined, now: Date): {
    health: "UNAVAILABLE" | "DEGRADED" | "STALE" | "READY";
    isStale: boolean | null;
    ageHours: number | null;
} {
    if (!valid || !verifiedAt) return { health: "UNAVAILABLE", isStale: null, ageHours: null };
    const elapsed = Math.max(0, now.getTime() - verifiedAt.getTime());
    const isStale = elapsed > STALE_AFTER_MS;
    const health = outcome === "FAILED" || outcome === "RUNNING" ? "DEGRADED" : isStale ? "STALE" : "READY";
    return { health, isStale, ageHours: Number((elapsed / HOUR_MS).toFixed(2)) };
}
