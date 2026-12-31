import { describe, expect, it } from "vitest";
import { applyLeaveDate, clearRejectedSlot, getRequestableMonths, isTooOldLeaveDate, rejectLeaveDate } from "./leave-date-selection";

// Before every date below that is not about the backdate window.
const TODAY = "2026-01-01";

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

describe("clearRejectedSlot", () => {
    // The 10th is a public holiday, the 12th a Saturday and 1 December too old on the 9th.
    it.each([
        ["single day, public holiday", single, "2026-12-10", "", "", "start", ["2026-12-11"]],
        ["single day, weekend", single, "2026-12-12", "", "", "start", ["2026-12-14"]],
        ["single day, too old", single, "2026-12-01", "", "", "start", ["2026-12-02"]],
        ["end, public holiday", multi("end", "2026-12-08", "2026-12-11"), "2026-12-10", "2026-12-08", "", "end", ["2026-12-09", "2026-12-11"]],
        ["end, weekend", multi("end", "2026-12-08", "2026-12-11"), "2026-12-12", "2026-12-08", "", "end", ["2026-12-11", "2026-12-14"]],
        ["start slot, public holiday", multi("start", "2026-12-08", "2026-12-15"), "2026-12-10", "", "2026-12-15", "start", ["2026-12-11"]],
        ["start slot, weekend", multi("start", "2026-12-08", "2026-12-15"), "2026-12-12", "", "2026-12-15", "start", ["2026-12-14"]],
        ["start slot, too old", multi("start", "2026-12-08", "2026-12-15"), "2026-12-01", "", "2026-12-15", "start", ["2026-12-02"]],
        ["restart, public holiday", multi("end", "2026-12-14", "2026-12-15"), "2026-12-10", "", "", "start", ["2026-12-11"]],
        ["restart, weekend", multi("end", "2026-12-14", "2026-12-15"), "2026-12-12", "", "", "start", ["2026-12-11"]],
        ["restart, too old", multi("end", "2026-12-14", "2026-12-15"), "2026-12-01", "", "", "start", ["2026-12-02"]],
    ] as const)("%s", (_label, state, date, start, end, activeSlot, suggestions) => {
        const rejection = rejectLeaveDate(state, date, holidays, date === "2026-12-01" ? "2026-12-09" : TODAY);
        if (!rejection) throw new Error("Expected a rejection");
        const cleared = clearRejectedSlot(state, rejection);
        expect(cleared).toEqual({ dates: { start, end }, activeSlot });
        expect(rejection.suggestions).toEqual(suggestions);
        // Each quick fix still sets the boundary that its label names.
        for (const suggestion of suggestions) {
            const fixed = applyLeaveDate({ ...cleared, isMultiDay: state.isMultiDay }, suggestion).dates;
            expect(rejection.slot === "end" ? fixed.end : fixed.start).toBe(suggestion);
            if (rejection.slot === "end") expect(fixed.start).toBe(start);
        }
    });
});

describe("rejectLeaveDate", () => {
    it("accepts working days", () => {
        expect(rejectLeaveDate(single, "2026-12-08", holidays, TODAY)).toBeNull();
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
        expect(rejectLeaveDate(state, date, holidays, TODAY)).toEqual({ date, slot, kind, suggestions });
    });

    it("restarts the range when a suggestion before the start is picked", () => {
        const state = multi("end", "2026-12-08", "2026-12-11");
        const [suggestion] = rejectLeaveDate(state, "2026-12-05", holidays, TODAY)?.suggestions ?? [];
        expect(suggestion).toBe("2026-12-04");
        expect(applyLeaveDate(state, suggestion)).toEqual({ dates: { start: "2026-12-04", end: "" }, activeSlot: "end" });
    });

    it("never suggests a day outside the year or beyond the search window", () => {
        expect(rejectLeaveDate(single, "2026-12-31", holidays, TODAY)?.suggestions).toEqual([]);
        expect(rejectLeaveDate(multi("end", "2028-01-03"), "2028-01-02", new Set(), TODAY)?.suggestions).toEqual([]);
        expect(rejectLeaveDate(multi("end", "2027-01-01"), "2027-01-02", new Set(), TODAY)?.suggestions).toEqual(["2027-01-01", "2027-01-04"]);
        const june = new Set(Array.from({ length: 61 }, (_, index) => new Date(Date.UTC(2026, 5, 1 + index)).toISOString().slice(0, 10)));
        expect(rejectLeaveDate(single, "2026-06-01", june, TODAY)?.suggestions).toEqual([]);
    });
});

describe("the emergency backdate window", () => {
    it.each([
        ["across a month", "2026-12-04", "2026-11-27", "2026-11-26"],
        ["across a year", "2027-01-05", "2026-12-29", "2026-12-28"],
    ])("accepts day 7 and refuses day 8 %s, in every slot", (_label, today, seventh, eighth) => {
        for (const state of [single, multi("start"), multi("end"), multi("end", today)]) {
            expect(rejectLeaveDate(state, seventh, new Set(), today)).toBeNull();
            expect(rejectLeaveDate(state, eighth, new Set(), today)).toEqual({
                date: eighth, slot: state.isMultiDay ? "start" : "single", kind: "too-old", suggestions: [seventh],
            });
        }
        expect(isTooOldLeaveDate(today, today)).toBe(false);
        expect(isTooOldLeaveDate("2028-01-03", today)).toBe(false);
    });

    it("explains a weekend or holiday that is too old by its age and suggests the first working day of the window", () => {
        // The window opens on Saturday 5 December; the 7th is a holiday.
        expect(rejectLeaveDate(single, "2026-11-29", holidays, "2026-12-12")).toMatchObject({ kind: "too-old", suggestions: ["2026-12-08"] });
        expect(rejectLeaveDate(single, "2026-12-05", holidays, "2026-12-12")).toMatchObject({ kind: "weekend", suggestions: ["2026-12-08"] });
    });

    it("never suggests a day that is too old for another reason, or one that would only change the end", () => {
        // Friday 4 December is too old on the 12th, so the weekend before the start has no replacement.
        expect(rejectLeaveDate(multi("end", "2026-12-08"), "2026-12-06", holidays, "2026-12-12")).toMatchObject({ kind: "weekend", suggestions: [] });
        expect(rejectLeaveDate(multi("end", "2026-12-08"), "2026-12-02", holidays, "2026-12-12")).toMatchObject({ kind: "too-old", suggestions: [] });
        expect(rejectLeaveDate(multi("end", "2026-12-11"), "2026-12-02", holidays, "2026-12-12")).toMatchObject({ kind: "too-old", suggestions: ["2026-12-08"] });
    });

    it.each([
        ["2026-12-29", "2026-12", "2028-12"],
        ["2027-01-03", "2026-12", "2029-12"],
        ["2027-01-07", "2026-12", "2029-12"],
        ["2027-01-08", "2027-01", "2029-12"],
        ["2026-12-31T17:30:00Z", "2026-12", "2029-12"],
    ])("offers the months around %s from %s to %s", (today, first, last) => {
        expect(getRequestableMonths(new Date(today))).toEqual({ first, last });
    });
});
