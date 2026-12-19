import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { holidayOptions } from "../../application/holiday-operations";
import { holidayChanges, holidayContent, holidayHealth } from "../../domain/holiday-snapshot";
import { holidayFeedForRun } from "./holiday-feed";
import { parseGoogleHolidayReference } from "./google-holiday-reference";

const th = readFileSync(new URL("./fixtures/thai-reference.ics", import.meta.url), "utf8");
const en = readFileSync(new URL("./fixtures/reference.ics", import.meta.url), "utf8");
const response = (body: string | Uint8Array<ArrayBuffer>) => new Response(body, { headers: { "Content-Type": "text/calendar" } });
const events = parseGoogleHolidayReference(th, 2026).events;

afterEach(() => { vi.unstubAllGlobals(); });

it("downloads each fresh feed once and validates years independently", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response(th)).mockResolvedValueOnce(response(en.replaceAll("2026", "2028")));
    vi.stubGlobal("fetch", fetch);
    const feed = holidayFeedForRun();
    expect(await feed(2026)).toMatchObject({ source: "GOOGLE_TH" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await feed(2027)).toEqual({ failure: "incomplete/incomplete" });
    expect(await feed(2028)).toMatchObject({ source: "GOOGLE_EN", content: { unverified: 2, observances: 2 } });
    expect(fetch).toHaveBeenCalledTimes(2);
});

it.each(["", "invalid", th.replaceAll("วันหยุดนักขัตฤกษ์", "unknown"), new Uint8Array([255])])(
    "falls back after invalid Thai data %#", async body => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response(body)).mockResolvedValueOnce(response(en)));
        expect(await holidayFeedForRun()(2026)).toMatchObject({ source: "GOOGLE_EN" });
    },
);

it("retains rejected downloads across years", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("sensitive"));
    vi.stubGlobal("fetch", fetch);
    const feed = holidayFeedForRun();
    for (const year of [2026, 2027]) expect(await feed(year)).toEqual({ failure: "network/network" });
    expect(fetch).toHaveBeenCalledTimes(2);
});

it("compares normalized content separately from effective dates", () => {
    const a = holidayContent(2026, events);
    expect(holidayContent(2026, [...events, events[0]].reverse())).toEqual(a);
    const renamed = holidayContent(2026, events.map(e => ({ ...e, name: "English" })));
    expect(renamed.contentHash).not.toBe(a.contentHash);
    expect(holidayChanges(a, renamed)).toMatchObject({ added: [], removed: [] });
    const sameDay = holidayContent(2026, [...events, { ...events[0], name: "อีกชื่อ" }]);
    expect(sameDay.publicDates).toEqual(a.publicDates);
    expect(sameDay.events).toHaveLength(5);
    const b = holidayContent(2026, [{ ...events[0], classification: "observance" }, ...events.slice(1)]);
    expect(holidayChanges(a, b)).toMatchObject({ removed: ["2026-01-01"], classificationChanges: ["2026-01-01"] });
    expect(holidayChanges(b, a).added).toEqual(["2026-01-01"]);
    expect(() => holidayContent(2026, events.map(e => ({ ...e, classification: "unverified" })))).toThrow();
    for (const change of [{ date: "2026-02-30" }, { date: "2027-01-01" }, { classification: "bad" }]) {
        expect(() => holidayContent(2026, [...events, { ...events[0], ...change }])).toThrow();
    }
});

it("rolls over in Bangkok and parses flags strictly", () => {
    expect(holidayOptions(["sync"], new Date("2026-12-31T16:59Z"))?.years).toEqual([2024, 2025, 2026, 2027, 2028]);
    expect(holidayOptions(["status"], new Date("2026-12-31T17:00Z"))?.years).toEqual([2025, 2026, 2027, 2028, 2029]);
    expect(holidayOptions(["sync", "--dry-run", "--year", "2027"])).toMatchObject({ years: [2027], dryRun: true });
    for (const args of ["sync --year", "sync --year 1899", "sync --year 2027x", "sync --year 2027 --year 2028",
        "sync --dry-run --dry-run", "status --dry-run", "sync --url", "other"]) {
        expect(holidayOptions(args.split(" "))).toBeNull();
    }
});

it("gives failures precedence over the 48h warning", () => {
    const now = new Date(48 * 3600_000);
    expect(holidayHealth(true, new Date(0), "CREATED", now).health).toBe("READY");
    expect(holidayHealth(true, new Date(-1), "UNCHANGED", now).health).toBe("STALE");
    expect(holidayHealth(true, new Date(-1), "FAILED", now).health).toBe("DEGRADED");
    expect(holidayHealth(false, null, "FAILED", now).health).toBe("UNAVAILABLE");
});

it.each([
    [3600000, "UPDATED", "READY", false, 1],
    [48 * 3600000, "UNCHANGED", "READY", false, 48],
    [48 * 3600000 + 1, "UNCHANGED", "STALE", true, 48],
    [3600000, "FAILED", "DEGRADED", false, 1],
    [96 * 3600000, "FAILED", "DEGRADED", true, 96],
    [96 * 3600000, "RUNNING", "DEGRADED", true, 96],
    [-1000, "CREATED", "READY", false, 0],
    [4440000, "UPDATED", "READY", false, 1.23],
] as const)("reports freshness at %i ms for %s", (elapsed, outcome, health, isStale, ageHours) => {
    expect(holidayHealth(true, new Date(0), outcome, new Date(elapsed))).toEqual({ health, isStale, ageHours });
});

it("withholds freshness without a valid snapshot and verification time", () => {
    const unknown = { health: "UNAVAILABLE", isStale: null, ageHours: null };
    expect(holidayHealth(false, null, undefined, new Date(0))).toEqual(unknown);
    expect(holidayHealth(true, null, "CREATED", new Date(0))).toEqual(unknown);
    expect(holidayHealth(false, new Date(0), "FAILED", new Date(1))).toEqual(unknown);
});
