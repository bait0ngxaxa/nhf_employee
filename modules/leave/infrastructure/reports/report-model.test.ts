import { describe, expect, it } from "vitest";

import { buildLeaveReportRows } from "./report-model";
import { balanceEmployee, balances, exportRequest, workbookInput } from "./report-fixtures.test-helpers";

describe("leave report model", () => {
    it("summarizes full-year balances and counts the period's requests", () => {
        const rows = buildLeaveReportRows(workbookInput({
            requests: [
                exportRequest(),
                exportRequest({ id: "p", status: "PENDING", leaveType: "SICK", startDate: new Date("2031-07-01T00:00:00.000Z"), endDate: new Date("2031-07-01T00:00:00.000Z"), durationHalfDays: 2, overQuotaHalfDays: 0 }),
                exportRequest({ id: "x", status: "REJECTED" }),
                exportRequest({ id: "n", status: "NOT_TAKEN" }),
            ],
        }));

        expect(rows.summaryRows[0]).toMatchObject({
            employeeName: "สมชาย ใจดี",
            vacationQuota: 6,
            vacationUsed: 5,
            vacationRemaining: 1,
            totalUsed: 5,
            overQuotaDays: 1,
            pendingDays: 1,
            approvedRequestCount: 1,
            pendingRequestCount: 1,
            inactiveRequestCount: 1,
            notTakenCount: 1,
            latestApprovedDate: new Date("2031-05-29T00:00:00.000Z"),
        });
        expect(rows.summaryRows.at(-1)).toMatchObject({ employeeName: "รวมทั้งทีม", vacationUsed: 5 });
        expect(rows.detailRows.map((row) => row.status)).toEqual(["อนุมัติแล้ว", "ไม่ได้ใช้วันลา", "ไม่อนุมัติ", "รออนุมัติ"]);
    });

    it("labels the organization total and keeps negative remaining balances", () => {
        const rows = buildLeaveReportRows(workbookInput({
            view: "organization",
            balancePopulation: [balanceEmployee({ balances: balances({ PERSONAL: 14 }) })],
            requests: [],
        }));

        expect(rows.summaryRows[0]?.personalRemaining).toBe(-1);
        expect(rows.summaryRows.at(-1)?.employeeName).toBe("รวมทั้งองค์กร");
        expect(rows.monthlyRows).toEqual([]);
    });

    it("allocates used days into the selected months only", () => {
        const rows = buildLeaveReportRows(workbookInput({ fromMonth: 6, toMonth: 7 }));

        expect(rows.monthlyRows).toEqual([{
            employeeName: "สมชาย ใจดี",
            department: "การเงิน",
            leaveType: "ลาพักร้อน",
            months: { 6: 3, 7: 0 },
            total: 3,
        }]);
    });

    it("keeps request rows of employees outside the balance population (ex-team history)", () => {
        const exMember = { id: 9, name: "อดีตลูกทีม", position: "เจ้าหน้าที่", departmentName: "บุคคล" };
        const input = workbookInput({ requests: [exportRequest({ employeeId: 9 })] });
        const rows = buildLeaveReportRows({ ...input, employees: new Map([...input.employees, [9, exMember]]) });

        expect(rows.detailRows.map((row) => row.employeeName)).toEqual(["อดีตลูกทีม"]);
        expect(rows.summaryRows.map((row) => row.employeeName)).toEqual(["สมชาย ใจดี", "รวมทั้งทีม"]);
        expect(rows.summaryRows[0]?.approvedRequestCount).toBe(0);
    });
});

it("keeps the stored total separate from the filtered historical allocation", () => {
    const request = exportRequest({ durationHalfDays: 8, publicDates: new Set(["2031-06-02"]) });
    const rows = buildLeaveReportRows(workbookInput({ fromMonth: 6, toMonth: 6, requests: [request] }));
    expect(rows.detailRows[0]).toMatchObject({ requestedDays: 4, effectiveDays: 2 });
    expect(rows.monthlyRows[0]).toMatchObject({ months: { 6: 2 }, total: 2 });
    const damaged = buildLeaveReportRows(workbookInput({ requests: [{ ...request, publicDates: null }] }));
    expect(damaged.monthlyRows).toEqual([]);
    expect(damaged.detailRows[0]?.status).toContain("ตรวจสอบยอดรายเดือนไม่ได้");
});
