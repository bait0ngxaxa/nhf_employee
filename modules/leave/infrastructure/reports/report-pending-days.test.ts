import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import { aggregateLeaveAnalytics } from "@/modules/leave/domain/analytics";
import { signedHalfDaysToDays } from "@/modules/leave/domain/half-days";
import type { LeaveExportRequest, LeaveReportWorkbookInput } from "./report-types";
import { createLeaveReportWorkbook, LEAVE_REPORT_SHEET_NAMES } from "./report-workbook";
import { balanceEmployee, exportRequest, workbookInput } from "./report-fixtures.test-helpers";

const date = (value: string): Date => new Date(`${value}T00:00:00.000Z`);

/** Thu 29 Apr - Tue 4 May 2027: Sat/Sun excluded, Mon 3 May is a public holiday. */
function pendingRequest(overrides: Partial<LeaveExportRequest> = {}): LeaveExportRequest {
    return exportRequest({
        id: "pending",
        status: "PENDING",
        startDate: date("2027-04-29"),
        endDate: date("2027-05-04"),
        publicDates: new Set(["2027-05-03"]),
        durationHalfDays: 6,
        overQuotaHalfDays: 0,
        ...overrides,
    });
}

function singleDay(id: string, day: string, overrides: Partial<LeaveExportRequest> = {}): LeaveExportRequest {
    return pendingRequest({ id, startDate: date(day), endDate: date(day), durationHalfDays: 2, ...overrides });
}

async function readSheet(input: LeaveReportWorkbookInput, name: string): Promise<{ rows: Record<string, unknown>[] }> {
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(await createLeaveReportWorkbook(input).xlsx.writeBuffer());
    const sheet = loaded.getWorksheet(name);
    if (!sheet) throw new Error(`Missing worksheet ${name}`);
    const headers = new Map<number, string>();
    sheet.getRow(1).eachCell((cell, column) => headers.set(column, String(cell.value)));
    const rows: Record<string, unknown>[] = [];
    sheet.eachRow((row, number) => {
        if (number === 1) return;
        rows.push(Object.fromEntries(Array.from(headers, ([column, header]) => [header, row.getCell(column).value])));
    });
    return { rows };
}

/** Reads the pending columns back from the generated XLSX total row and from the dashboard aggregation. */
async function compare(
    requests: readonly LeaveExportRequest[],
    fromMonth: number,
    toMonth: number,
    overrides: Partial<LeaveReportWorkbookInput> = {},
) {
    const input = workbookInput({ year: 2027, fromMonth, toMonth, requests, ...overrides });
    const { rows } = await readSheet(input, LEAVE_REPORT_SHEET_NAMES.summary);
    const total = rows.find((row) => String(row["ชื่อ-นามสกุล"]).startsWith("รวมทั้ง"));
    const dashboard = aggregateLeaveAnalytics(requests, new Map(), { year: 2027, fromMonth, toMonth });
    return {
        rows,
        excel: { count: total?.["จำนวนคำขอรออนุมัติ"], days: total?.["วันลารออนุมัติ"] },
        dashboard: { count: dashboard.kpis.pendingCount, days: signedHalfDaysToDays(dashboard.kpis.pendingHalfDays) },
        mismatched: dashboard.mismatchedRequests,
    };
}

describe("pending days in the generated summary sheet match the dashboard", () => {
    it.each([
        ["April only", 4, 4, 2],
        ["May only", 5, 5, 1],
        ["April through May", 4, 5, 3],
        ["full year", 1, 12, 3],
    ] as const)("%s", async (_label, fromMonth, toMonth, days) => {
        const result = await compare([pendingRequest()], fromMonth, toMonth);
        expect(result.excel).toEqual({ count: 1, days });
        expect(result.dashboard).toEqual({ count: 1, days });
    });

    it.each([
        ["a single-month request", [singleDay("one", "2027-06-09")], 6, 6, 1],
        // 28-30 Apr (3), May (21 weekdays - 1 holiday), 1-2 Jun (2).
        ["a request spanning three months", [pendingRequest({ startDate: date("2027-04-28"), endDate: date("2027-06-02"), durationHalfDays: 50 })], 5, 5, 20],
        ["a morning half day", [singleDay("am", "2027-04-29", { period: "MORNING", durationHalfDays: 1 })], 4, 4, 0.5],
        ["an afternoon half day", [singleDay("pm", "2027-04-29", { period: "AFTERNOON", durationHalfDays: 1 })], 4, 4, 0.5],
        // Sat 1 May is also a public holiday: it must not be deducted twice.
        ["a holiday on a weekend", [pendingRequest({ publicDates: new Set(["2027-05-01", "2027-05-03"]) })], 4, 5, 3],
        // Every May weekday is closed, so the request overlaps May without any leave day.
        ["a month without eligible dates", [pendingRequest({
            startDate: date("2027-04-30"), endDate: date("2027-06-01"), durationHalfDays: 4,
            publicDates: new Set(Array.from({ length: 31 }, (_, index) => `2027-05-${String(index + 1).padStart(2, "0")}`)),
        })], 5, 5, 0],
        // Each request keeps its own snapshot: only the first one treats 3 May as a holiday.
        ["requests with different snapshots", [
            pendingRequest(),
            pendingRequest({ id: "other", publicDates: new Set(), durationHalfDays: 8 }),
        ], 5, 5, 3],
    ] as const)("%s", async (_label, requests, fromMonth, toMonth, days) => {
        const result = await compare(requests, fromMonth, toMonth);
        expect(result.excel).toEqual({ count: requests.length, days });
        expect(result.dashboard).toEqual({ count: requests.length, days });
        expect(result.mismatched).toBe(0);
    });

    it.each([
        ["an unavailable snapshot", pendingRequest({ publicDates: null })],
        ["a stored duration mismatch", pendingRequest({ durationHalfDays: 8 })],
    ])("counts the request but no days for %s, keeping the stored duration in the detail", async (_label, request) => {
        const result = await compare([request], 4, 4);
        expect(result.excel).toEqual({ count: 1, days: 0 });
        expect(result.dashboard).toEqual({ count: 1, days: 0 });
        expect(result.mismatched).toBe(1);

        const { rows } = await readSheet(
            workbookInput({ year: 2027, fromMonth: 4, toMonth: 4, requests: [request] }),
            LEAVE_REPORT_SHEET_NAMES.detail,
        );
        expect(Object.values(rows[0] ?? {})).toContain(request.durationHalfDays / 2);
        expect(Object.values(rows[0] ?? {}).join("|")).toContain("ตรวจสอบยอดรายเดือนไม่ได้");
    });

    it.each(["assigned", "organization"] as const)("sums several employees in the %s view without touching annual balances", async (view) => {
        const second = balanceEmployee({ id: 2, name: "สมหญิง ใจดี" });
        const population = [balanceEmployee(), second];
        const overrides = { view, balancePopulation: population, employees: new Map(population.map((employee) => [employee.id, employee])) };
        const requests = [pendingRequest(), pendingRequest({ id: "second", employeeId: 2 })];
        const april = await compare(requests, 4, 4, overrides);
        const year = await compare(requests, 1, 12, overrides);

        expect(april.excel).toEqual({ count: 2, days: 4 });
        expect(april.dashboard).toEqual(april.excel);
        expect(year.excel).toEqual({ count: 2, days: 6 });
        expect(april.rows[0]).toMatchObject({ "พักร้อนสิทธิรวม": 6, "พักร้อนใช้ไป": 5, "พักร้อนคงเหลือ": 1 });
        const withoutPending = (row: Record<string, unknown> | undefined) => ({ ...row, "วันลารออนุมัติ": null });
        expect(withoutPending(april.rows[0])).toEqual(withoutPending(year.rows[0]));
    });

    it("does not add former team members to the summary to force equal totals", async () => {
        const result = await compare([pendingRequest(), pendingRequest({ id: "former", employeeId: 9 })], 4, 4);
        expect(result.excel).toEqual({ count: 1, days: 2 });
        expect(result.dashboard).toEqual({ count: 2, days: 4 });
    });
});
