import type { LeaveStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";

import {
    aggregateLeaveAnalytics,
    allocateLeaveHalfDaysByMonth,
    averageDaysPerEmployee,
    classifyLeaveStatusForReport,
    computeLeaveBalances,
    doesLeaveOverlapRange,
    rankTopLeaveEmployees,
    type LeaveAnalyticsEmployee,
    type LeaveAnalyticsRequest,
} from "./analytics";

function request(overrides: Partial<LeaveAnalyticsRequest> = {}): LeaveAnalyticsRequest {
    return {
        id: "r1",
        employeeId: 1,
        leaveType: "VACATION",
        status: "APPROVED",
        startDate: "2031-06-09",
        endDate: "2031-06-13",
        period: "FULL_DAY",
        publicDates: new Set<string>(),
        durationHalfDays: 10,
        overQuotaHalfDays: 0,
        ...overrides,
    };
}

const EMPLOYEES = new Map<number, LeaveAnalyticsEmployee>([
    [1, { id: 1, name: "A", departmentId: 10, departmentName: "การเงิน" }],
    [2, { id: 2, name: "B", departmentId: 20, departmentName: "บุคคล" }],
    [3, { id: 3, name: "C", departmentId: 10, departmentName: "การเงิน" }],
]);

const FULL_YEAR = { year: 2031, fromMonth: 1, toMonth: 12 } as const;

describe("allocateLeaveHalfDaysByMonth", () => {
    it("keeps a single-month request in its month", () => {
        expect(allocateLeaveHalfDaysByMonth(request())).toEqual({
            allocations: [{ year: 2031, month: 6, halfDays: 10 }],
            mismatched: false,
        });
    });

    it("splits a cross-month request by working days", () => {
        // Thu 29 May 2031 - Wed 4 Jun 2031: May 29, 30 + Jun 2, 3, 4.
        expect(allocateLeaveHalfDaysByMonth(request({
            startDate: "2031-05-29",
            endDate: "2031-06-04",
            durationHalfDays: 10,
        }))).toEqual({
            allocations: [
                { year: 2031, month: 5, halfDays: 4 },
                { year: 2031, month: 6, halfDays: 6 },
            ],
            mismatched: false,
        });
    });

    it("skips the weekend for a Friday to Monday request across months", () => {
        // Fri 31 Oct 2031 - Mon 3 Nov 2031.
        expect(allocateLeaveHalfDaysByMonth(request({
            startDate: "2031-10-31",
            endDate: "2031-11-03",
            durationHalfDays: 4,
        }))).toEqual({
            allocations: [
                { year: 2031, month: 10, halfDays: 2 },
                { year: 2031, month: 11, halfDays: 2 },
            ],
            mismatched: false,
        });
    });

    it("places a half-day period in its single date's month", () => {
        expect(allocateLeaveHalfDaysByMonth(request({
            startDate: "2031-03-14",
            endDate: "2031-03-14",
            period: "AFTERNOON",
            durationHalfDays: 1,
        }))).toEqual({
            allocations: [{ year: 2031, month: 3, halfDays: 1 }],
            mismatched: false,
        });
    });

    it("counts 29 February in a leap year", () => {
        // Thu 28 Feb 2036 - Mon 3 Mar 2036 (2036 is a leap year): Feb 28, 29 + Mar 3.
        expect(allocateLeaveHalfDaysByMonth(request({
            startDate: "2036-02-28",
            endDate: "2036-03-03",
            durationHalfDays: 6,
        }))).toEqual({
            allocations: [
                { year: 2036, month: 2, halfDays: 4 },
                { year: 2036, month: 3, halfDays: 2 },
            ],
            mismatched: false,
        });
    });

    it("flags mismatches without inventing a month", () => {
        expect(allocateLeaveHalfDaysByMonth(request({
            startDate: "2031-05-29",
            endDate: "2031-06-04",
            durationHalfDays: 7,
        }))).toEqual({
            allocations: [],
            mismatched: true,
        });
        expect(allocateLeaveHalfDaysByMonth(request({
            startDate: "2031-06-14",
            endDate: "2031-06-14",
            period: "MORNING",
            durationHalfDays: 1,
        }))).toEqual({
            allocations: [],
            mismatched: true,
        });
    });

    it("accepts stored UTC-midnight date values", () => {
        expect(allocateLeaveHalfDaysByMonth(request({
            startDate: new Date("2031-05-29T00:00:00.000Z"),
            endDate: new Date("2031-06-04T00:00:00.000Z"),
            durationHalfDays: 10,
        })).allocations).toEqual([
            { year: 2031, month: 5, halfDays: 4 },
            { year: 2031, month: 6, halfDays: 6 },
        ]);
    });
});

describe("classifyLeaveStatusForReport", () => {
    it.each([
        ["APPROVED", "used"],
        ["CANCELLATION_REQUESTED", "used"],
        ["PENDING", "pending"],
        ["REJECTED", "inactive"],
        ["CANCELLED", "inactive"],
        ["CANCELLED_AFTER_APPROVAL", "inactive"],
        ["NOT_TAKEN", "notTaken"],
    ] as const satisfies readonly (readonly [LeaveStatus, string])[])(
        "classifies %s as %s",
        (status, expected) => {
            expect(classifyLeaveStatusForReport(status)).toBe(expected);
        },
    );
});

describe("doesLeaveOverlapRange", () => {
    it("uses inclusive leave dates against the month range", () => {
        const range = { year: 2031, fromMonth: 6, toMonth: 6 };
        expect(doesLeaveOverlapRange({ startDate: "2031-05-29", endDate: "2031-06-02" }, range)).toBe(true);
        expect(doesLeaveOverlapRange({ startDate: "2031-05-26", endDate: "2031-05-30" }, range)).toBe(false);
        expect(doesLeaveOverlapRange({ startDate: "2031-06-30", endDate: "2031-07-02" }, range)).toBe(true);
    });
});

describe("aggregateLeaveAnalytics", () => {
    it("clips used days to the month filter", () => {
        const result = aggregateLeaveAnalytics([
            request({ startDate: "2031-05-29", endDate: "2031-06-04", durationHalfDays: 10 }),
        ], EMPLOYEES, { year: 2031, fromMonth: 6, toMonth: 12 });

        expect(result.kpis.usedHalfDays).toBe(6);
        expect(result.monthly[0]).toEqual({
            month: 6,
            halfDays: { SICK: 0, PERSONAL: 0, VACATION: 6 },
        });
        expect(result.monthly).toHaveLength(7);
        expect(result.usedByEmployee.get(1)).toBe(6);
    });

    it("counts every status class into its own KPI", () => {
        const result = aggregateLeaveAnalytics([
            request({ id: "a", status: "APPROVED", overQuotaHalfDays: 2 }),
            request({ id: "b", status: "CANCELLATION_REQUESTED", employeeId: 2, leaveType: "SICK", durationHalfDays: 10 }),
            request({ id: "c", status: "PENDING", startDate: "2031-07-01", endDate: "2031-07-01", durationHalfDays: 2 }),
            request({ id: "d", status: "REJECTED" }),
            request({ id: "e", status: "CANCELLED" }),
            request({ id: "f", status: "CANCELLED_AFTER_APPROVAL" }),
            request({ id: "g", status: "NOT_TAKEN" }),
        ], EMPLOYEES, FULL_YEAR);

        expect(result.kpis).toEqual({
            usedHalfDays: 20,
            employeesOnLeave: 2,
            pendingCount: 1,
            pendingHalfDays: 2,
            inactiveCount: 3,
            notTakenCount: 1,
            overQuotaHalfDays: 2,
        });
        expect(result.typeShare).toEqual([
            { leaveType: "SICK", halfDays: 10 },
            { leaveType: "PERSONAL", halfDays: 0 },
            { leaveType: "VACATION", halfDays: 10 },
        ]);
        expect(result.departments).toEqual([
            { departmentId: 20, name: "บุคคล", halfDays: 10 },
            { departmentId: 10, name: "การเงิน", halfDays: 10 },
        ].sort((left, right) => left.name.localeCompare(right.name, "th")));
    });

    it("ignores non-used requests outside the period and reports mismatches", () => {
        const result = aggregateLeaveAnalytics([
            request({ id: "a", status: "PENDING", startDate: "2031-01-06", endDate: "2031-01-06", durationHalfDays: 2 }),
            request({ id: "b", startDate: "2031-06-02", endDate: "2031-06-03", durationHalfDays: 3 }),
        ], EMPLOYEES, { year: 2031, fromMonth: 6, toMonth: 6 });

        expect(result.kpis.pendingCount).toBe(0);
        expect(result.kpis.usedHalfDays).toBe(0);
        expect(result.mismatchedRequests).toBe(1);
    });
});

describe("rankTopLeaveEmployees", () => {
    it("sorts by used days descending, then employee id ascending, limited to 10", () => {
        const used = new Map<number, number>([[5, 4], [2, 8], [3, 4], [9, 0]]);
        for (let id = 100; id < 120; id++) used.set(id, 1);

        const ranked = rankTopLeaveEmployees(used);

        expect(ranked.slice(0, 3)).toEqual([
            { employeeId: 2, halfDays: 8 },
            { employeeId: 3, halfDays: 4 },
            { employeeId: 5, halfDays: 4 },
        ]);
        expect(ranked).toHaveLength(10);
        expect(ranked.at(-1)).toEqual({ employeeId: 106, halfDays: 1 });
    });
});

describe("balances and averages", () => {
    it("computes remaining as entitlement minus used, allowing negative over-quota balances", () => {
        expect(computeLeaveBalances(
            { SICK: 60, PERSONAL: 12, VACATION: 22 },
            { SICK: 4, PERSONAL: 14, VACATION: 0 },
        )).toEqual({
            SICK: { entitlementHalfDays: 60, usedHalfDays: 4, remainingHalfDays: 56 },
            PERSONAL: { entitlementHalfDays: 12, usedHalfDays: 14, remainingHalfDays: -2 },
            VACATION: { entitlementHalfDays: 22, usedHalfDays: 0, remainingHalfDays: 22 },
        });
    });

    it("divides used days by current headcount, keeps fractions and returns zero without headcount", () => {
        expect(averageDaysPerEmployee(12, 3)).toBe(2);
        // 15 half-days = 7.5 days over 2 people: a fractional half-day count.
        expect(averageDaysPerEmployee(15, 2)).toBe(3.75);
        expect(averageDaysPerEmployee(10, 3)).toBe(1.67);
        expect(averageDaysPerEmployee(9, 0)).toBe(0);
    });
});

it("allocates only historical working dates across April and May", () => {
    const row = request({ startDate: "2027-04-29", endDate: "2027-05-04", durationHalfDays: 6,
        publicDates: new Set(["2027-05-01", "2027-05-03"]) });
    expect(allocateLeaveHalfDaysByMonth(row)).toEqual({ mismatched: false, allocations: [
        { year: 2027, month: 4, halfDays: 4 }, { year: 2027, month: 5, halfDays: 2 },
    ] });
    expect(allocateLeaveHalfDaysByMonth({ ...row, publicDates: null })).toEqual({ mismatched: true, allocations: [] });
});
