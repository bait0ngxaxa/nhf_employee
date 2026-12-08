import { describe, expect, it } from "vitest";

import { getLeaveYearFromDateValue } from "../domain/quota-year";
import {
    leaveAnalyticsQuerySchema,
    leaveReportExportQuerySchema,
    leaveReportingPeriod,
} from "./analytics";

describe("leaveReportingPeriod", () => {
    it("returns half-open Asia/Bangkok month boundaries", () => {
        expect(leaveReportingPeriod(2031, 1, 12)).toEqual({
            start: new Date("2030-12-31T17:00:00.000Z"),
            end: new Date("2031-12-31T17:00:00.000Z"),
        });
        expect(leaveReportingPeriod(2036, 2, 2)).toEqual({
            start: new Date("2036-01-31T17:00:00.000Z"),
            end: new Date("2036-02-29T17:00:00.000Z"),
        });
    });

    it("agrees with the leave-year utility for stored UTC-midnight dates", () => {
        const { start, end } = leaveReportingPeriod(2031, 1, 12);
        for (const value of ["2030-12-31", "2031-01-01", "2031-12-31", "2032-01-01"]) {
            const stored = new Date(`${value}T00:00:00.000Z`);
            const inPeriod = stored >= start && stored < end;
            expect(inPeriod).toBe(getLeaveYearFromDateValue(stored) === 2031);
        }
    });
});

describe("leave report query schemas", () => {
    it("applies defaults and coerces query strings", () => {
        expect(leaveAnalyticsQuerySchema.parse({ view: "assigned", year: "2031" })).toEqual({
            view: "assigned",
            year: 2031,
            fromMonth: 1,
            toMonth: 12,
            page: 1,
        });
    });

    it("rejects unknown keys, reversed months and an assigned department filter", () => {
        expect(leaveAnalyticsQuerySchema.safeParse({ view: "assigned", employeeIds: "1,2" }).success).toBe(false);
        expect(leaveAnalyticsQuerySchema.safeParse({ view: "assigned", fromMonth: "5", toMonth: "4" }).success).toBe(false);
        expect(leaveAnalyticsQuerySchema.safeParse({ view: "assigned", departmentId: "3" }).success).toBe(false);
        expect(leaveAnalyticsQuerySchema.safeParse({ view: "organization", departmentId: "3" }).success).toBe(true);
    });

    it("keeps export parameters out of the analytics query and drill-down out of the export query", () => {
        expect(leaveReportExportQuerySchema.safeParse({ view: "assigned", metaOnly: "1", format: "xlsx" }).success).toBe(true);
        expect(leaveReportExportQuerySchema.safeParse({ view: "assigned", employeeId: "4" }).success).toBe(false);
        expect(leaveAnalyticsQuerySchema.safeParse({ view: "assigned", format: "xlsx" }).success).toBe(false);
    });
});
