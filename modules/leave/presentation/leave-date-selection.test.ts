import { describe, expect, it } from "vitest";
import { applyLeaveDate, rejectLeaveDate } from "./leave-date-selection";

const multi = (activeSlot: "start" | "end", start = "", end = "") => ({ isMultiDay: true, activeSlot, dates: { start, end } });
const single = { isMultiDay: false, activeSlot: "start", dates: { start: "2026-12-01", end: "2026-12-01" } } as const;
// Monday 7 and Thursday 10 December 2026 are public holidays; the 5th is one on a Saturday.
const holidays = new Set(["2026-12-05", "2026-12-07", "2026-12-10", "2026-12-31"]);

describe("applyLeaveDate", () => {
    it.each([
        ["single day", single, "2026-12-08", "2026-12-08", "2026-12-08", "start"],
        ["start without an end", multi("start"), "2026-12-08", "2026-12-08", "", "end"],
        ["start before the end keeps it", multi("start", "2026-12-08", "2026-12-11"), "2026-12-09", "2026-12-09", "2026-12-11", "end"],
        ["start on the end keeps it", multi("start", "2026-12-08", "2026-12-11"), "2026-12-11", "2026-12-11", "2026-12-11", "end"],
        ["start after the end clears it", multi("start", "2026-12-08", "2026-12-11"), "2026-12-14", "2026-12-14", "", "end"],
        ["end", multi("end", "2026-12-08"), "2026-12-11", "2026-12-08", "2026-12-11", "end"],
        ["end on the start", multi("end", "2026-12-08"), "2026-12-08", "2026-12-08", "2026-12-08", "end"],
        ["end again adjusts the end", multi("end", "2026-12-08", "2026-12-11"), "2026-12-15", "2026-12-08", "2026-12-15", "end"],
        ["end before the start restarts", multi("end", "2026-12-08", "2026-12-11"), "2026-12-04", "2026-12-04", "", "end"],
        ["end without a start becomes the start", multi("end"), "2026-12-08", "2026-12-08", "", "end"],
    ] as const)("%s", (_label, state, date, start, end, activeSlot) => {
        expect(applyLeaveDate(state, date)).toEqual({ dates: { start, end }, activeSlot });
    });
});

describe("rejectLeaveDate", () => {
    it("accepts working days", () => {
        expect(rejectLeaveDate(single, "2026-12-08", holidays)).toBeNull();
    });

    it.each([
        ["public holiday as a single day", single, "2026-12-10", "single", "public-holiday", ["2026-12-11"]],
        ["weekend as the start, skipping a Monday holiday", multi("start"), "2026-12-05", "start", "weekend", ["2026-12-08"]],
        ["end slot without a start", multi("end"), "2026-12-12", "start", "weekend", ["2026-12-14"]],
        ["public holiday as the end", multi("end", "2026-12-08"), "2026-12-10", "end", "public-holiday", ["2026-12-09", "2026-12-11"]],
        ["just before the start, where the next working day is the start", multi("end", "2026-12-08"), "2026-12-06", "start", "weekend", ["2026-12-04"]],
        ["weekend holiday before the start", multi("end", "2026-12-08"), "2026-12-05", "start", "weekend", ["2026-12-04"]],
        ["well before the start", multi("end", "2026-12-21"), "2026-12-06", "start", "weekend", ["2026-12-08"]],
        ["before the start of a complete range", multi("end", "2026-12-11", "2026-12-15"), "2026-12-10", "start", "public-holiday", ["2026-12-09"]],
        ["before the start without an earlier working day in the year", multi("end", "2026-01-05"), "2026-01-03", "start", "weekend", ["2026-01-02"]],
        ["last day of the year", multi("end", "2026-12-28"), "2026-12-31", "end", "public-holiday", ["2026-12-30"]],
    ] as const)("%s", (_label, state, date, slot, kind, suggestions) => {
        expect(rejectLeaveDate(state, date, holidays)).toEqual({ date, slot, kind, suggestions });
    });

    it("restarts the range when a suggestion before the start is picked", () => {
        const state = multi("end", "2026-12-08", "2026-12-11");
        const [suggestion] = rejectLeaveDate(state, "2026-12-05", holidays)?.suggestions ?? [];
        expect(suggestion).toBe("2026-12-04");
        expect(applyLeaveDate(state, suggestion)).toEqual({ dates: { start: "2026-12-04", end: "" }, activeSlot: "end" });
    });

    it("never suggests a day outside the year or beyond the search window", () => {
        expect(rejectLeaveDate(single, "2026-12-31", holidays)?.suggestions).toEqual([]);
        expect(rejectLeaveDate(multi("end", "2028-01-03"), "2028-01-02", new Set())?.suggestions).toEqual([]);
        expect(rejectLeaveDate(multi("end", "2027-01-01"), "2027-01-02", new Set())?.suggestions).toEqual(["2027-01-01", "2027-01-04"]);
        const june = new Set(Array.from({ length: 61 }, (_, index) => new Date(Date.UTC(2026, 5, 1 + index)).toISOString().slice(0, 10)));
        expect(rejectLeaveDate(single, "2026-06-01", june)?.suggestions).toEqual([]);
    });
});
