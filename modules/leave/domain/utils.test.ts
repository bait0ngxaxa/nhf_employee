// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
    evaluateLeaveSelection,
    getCalendarDaysAgo,
    getStartOfDay,
    getLeaveDateRangeIssue,
    isAfterLeaveEnd,
    isBeforeLeaveStart,
    isPastDate,
    isWorkingDay,
    isWithinEmergencyBackdateWindow,
} from "./utils";
import {
    getBusinessDate,
    toDateOnlyString,
} from "./business-date";

describe("leave business date utilities", () => {
    it.each([
        ["2031-02-30", "2031-02-30", "invalid"],
        ["2030-05-12", "2030-05-09", "reversed"],
        ["2030-12-31", "2031-01-02", "cross-year"],
        ["2030-05-09", "2030-05-13", null],
    ] as const)("identifies the current leave date-range rules", (start, end, issue) => {
        expect(getLeaveDateRangeIssue(start, end)).toBe(issue);
    });

    it("parses date-only values without using the process timezone", () => {
        expect(getBusinessDate("2026-12-31")).toEqual({
            year: 2026,
            month: 12,
            day: 31,
        });
        expect(toDateOnlyString(new Date("2026-12-31T16:59:59.999Z"))).toBe(
            "2026-12-31",
        );
        expect(toDateOnlyString(new Date("2026-12-31T17:00:00.000Z"))).toBe(
            "2027-01-01",
        );
    });

    it("changes business date at Bangkok midnight", () => {
        const beforeBangkokMidnight = new Date("2026-01-01T16:59:59.999Z");
        const bangkokMidnight = new Date("2026-01-01T17:00:00.000Z");

        expect(isPastDate("2026-01-02", beforeBangkokMidnight)).toBe(false);
        expect(isPastDate("2026-01-01", bangkokMidnight)).toBe(true);
        expect(isBeforeLeaveStart("2026-01-02", beforeBangkokMidnight)).toBe(true);
        expect(isBeforeLeaveStart("2026-01-02", bangkokMidnight)).toBe(false);
        expect(isAfterLeaveEnd("2026-01-01", beforeBangkokMidnight)).toBe(false);
        expect(isAfterLeaveEnd("2026-01-01", bangkokMidnight)).toBe(true);
    });

    it("counts calendar days across month and year boundaries", () => {
        expect(getCalendarDaysAgo("2025-12-31", "2026-01-01")).toBe(1);
        expect(getCalendarDaysAgo("2026-01-01", "2026-01-01")).toBe(0);
        expect(evaluateLeaveSelection("2026-01-30", "2026-02-02", "FULL_DAY", new Set())).toMatchObject({ breakdown: { workingDays: 2 } });
        expect(getLeaveDateRangeIssue("2026-12-31", "2027-01-04")).toBe("cross-year");
    });

    it("uses calendar weekdays and enforces the seven-day backdate window", () => {
        expect(isWorkingDay("2026-01-30", new Set())).toBe(true);
        expect(isWorkingDay("2026-01-31", new Set())).toBe(false);
        expect(isWithinEmergencyBackdateWindow("2026-01-01", "2026-01-08")).toBe(true);
        expect(isWithinEmergencyBackdateWindow("2026-01-01", "2026-01-09")).toBe(false);
        expect(getStartOfDay("2026-01-01").toISOString()).toBe(
            "2026-01-01T00:00:00.000Z",
        );
    });
});


describe("leave selection", () => {
    it.each([
        ["2030-05-11", "2030-05-11", "FULL_DAY", "weekend-single"],
        ["2030-05-12", "2030-05-12", "FULL_DAY", "weekend-single"],
        ["2030-05-11", "2030-05-13", "FULL_DAY", "weekend-start"],
        ["2030-05-10", "2030-05-12", "FULL_DAY", "weekend-end"],
        ["2030-05-11", "2030-05-19", "FULL_DAY", "weekend-both"],
        ["2030-05-11", "2030-05-12", "FULL_DAY", "no-working-days"],
        ["2030-05-09", "2030-05-10", "MORNING", "half-day-multi-date"],
        ["2030-05-13", "2030-05-09", "FULL_DAY", "reversed"],
        ["2030-12-31", "2031-01-01", "FULL_DAY", "cross-year"],
        ["2030-02-30", "2030-02-30", "FULL_DAY", "invalid"],
    ] as const)("rejects %s to %s", (start, end, period, issue) => {
        const result = evaluateLeaveSelection(start, end, period, new Set());
        expect(result.valid).toBe(false);
        if (!result.valid) { expect(result.issue).toBe(issue); expect(result.message).toBeTruthy(); }
    });

    it.each(["MORNING", "AFTERNOON"] as const)("counts %s as half a day", (period) => {
        expect(evaluateLeaveSelection("2030-05-09", "2030-05-09", period, new Set())).toMatchObject({ valid: true, breakdown: { calendarDays: 1, weekendDays: 0, workingDays: 1, requestedDays: 0.5 } });
    });
    it("explains weekends and refuses a zero-day calculation", () => {
        expect(evaluateLeaveSelection("2030-05-09", "2030-05-13", "FULL_DAY", new Set())).toMatchObject({ valid: true, breakdown: { calendarDays: 5, weekendDays: 2, workingDays: 3, requestedDays: 3 } });
        expect(evaluateLeaveSelection("2030-05-06", "2030-05-10", "FULL_DAY", new Set())).toMatchObject({ valid: true, breakdown: { calendarDays: 5, weekendDays: 0, workingDays: 5, requestedDays: 5 } });
        expect(evaluateLeaveSelection("2030-05-10", "2030-05-13", "FULL_DAY", new Set())).toMatchObject({ valid: true, breakdown: { calendarDays: 4, weekendDays: 2, workingDays: 2, requestedDays: 2 } });
        expect(evaluateLeaveSelection("2030-05-11", "2030-05-12", "FULL_DAY", new Set())).toMatchObject({ issue: "no-working-days" });
        expect(evaluateLeaveSelection("2030-05-11", "2030-05-12", "FULL_DAY", new Set()).valid).toBe(false);
    });
});

describe("public holidays", () => {
    it.each([
        ["2027-04-05", "2027-04-09", ["2027-04-07"], 5, 0, 1, 8],
        ["2027-04-09", "2027-04-19", ["2027-04-13", "2027-04-14", "2027-04-15"], 11, 4, 3, 8],
        ["2027-04-09", "2027-04-13", ["2027-04-10", "2027-04-12", "2027-04-12"], 5, 2, 1, 4],
    ] as const)("counts eligible dates from %s to %s", (start, end, dates, calendarDays, weekendDays, publicHolidayDays, durationHalfDays) => {
        expect(evaluateLeaveSelection(start, end, "FULL_DAY", new Set(dates))).toMatchObject({
            valid: true, breakdown: { calendarDays, weekendDays, publicHolidayDays, durationHalfDays },
        });
    });
    it.each(["FULL_DAY", "MORNING", "AFTERNOON"] as const)("blocks %s on a holiday", period => {
        const date = "2027-04-13";
        expect(evaluateLeaveSelection(date, date, period, new Set([date]))).toMatchObject({ issue: "public-holiday" });
        expect(evaluateLeaveSelection(date, date, period, null)).toMatchObject({ issue: "calendar" });
    });
});
