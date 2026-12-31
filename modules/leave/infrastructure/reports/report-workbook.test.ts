import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import { createLeaveReportWorkbook, LEAVE_REPORT_SHEET_NAMES } from "./report-workbook";
import { balanceEmployee, exportRequest, workbookInput } from "./report-fixtures.test-helpers";

async function roundTrip(workbook: ExcelJS.Workbook): Promise<ExcelJS.Workbook> {
    const buffer = await workbook.xlsx.writeBuffer();
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer);
    return loaded;
}

function headers(sheet: ExcelJS.Worksheet | undefined): string[] {
    const values = sheet?.getRow(1).values;
    return Array.isArray(values) ? values.filter((value): value is string => typeof value === "string") : [];
}

function allText(workbook: ExcelJS.Workbook): string {
    const parts: string[] = [];
    workbook.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => parts.push(String(cell.value)))));
    return parts.join("|");
}

describe("leave report workbook", () => {
    it("creates summary, monthly and detail sheets with free text for the assigned view", async () => {
        const workbook = await roundTrip(createLeaveReportWorkbook(workbookInput()));

        expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
            LEAVE_REPORT_SHEET_NAMES.summary,
            LEAVE_REPORT_SHEET_NAMES.monthly,
            LEAVE_REPORT_SHEET_NAMES.detail,
        ]);
        const detail = workbook.getWorksheet(LEAVE_REPORT_SHEET_NAMES.detail);
        expect(headers(detail)).toEqual(expect.arrayContaining(["เหตุผลการลา", "เหตุผลพิเศษ", "เหตุผลไม่อนุมัติ", "โน๊ตไม่ได้ใช้วันลา"]));
        expect(allText(workbook)).toContain("พาลูกไปหาหมอ");
        expect(headers(workbook.getWorksheet(LEAVE_REPORT_SHEET_NAMES.summary))).toContain("พักร้อนคงเหลือ");
        expect(allText(workbook)).toContain("ยอดทั้งปีการลา 2031");
    });

    it("replaces every free-text column with presence flags for the organization view", async () => {
        const workbook = await roundTrip(createLeaveReportWorkbook(workbookInput({
            view: "organization",
            requests: [exportRequest({
                content: { kind: "flags", isBackdated: true, hasSpecialReason: true, hasRejectReason: false, hasNotTakenReason: false },
            })],
        })));

        const detailHeaders = headers(workbook.getWorksheet(LEAVE_REPORT_SHEET_NAMES.detail));
        expect(detailHeaders).toEqual(expect.arrayContaining(["ลาย้อนหลัง", "มีเหตุผลพิเศษ", "มีเหตุผลไม่อนุมัติ", "มีโน้ตไม่ได้ใช้วันลา"]));
        for (const textHeader of ["เหตุผลการลา", "เหตุผลในการลาย้อนหลัง", "เหตุผลพิเศษ", "เหตุผลไม่อนุมัติ", "โน๊ตไม่ได้ใช้วันลา"]) {
            expect(detailHeaders).not.toContain(textHeader);
        }
        const row = workbook.getWorksheet(LEAVE_REPORT_SHEET_NAMES.detail)?.getRow(2);
        const values = Array.isArray(row?.values) ? row.values : [];
        expect(values).toEqual(expect.arrayContaining(["ใช่", "ไม่ใช่"]));
    });

    it("says that the summary holds only employees with an approver, for the organization view only", async () => {
        const text = "เฉพาะพนักงานปัจจุบันที่มีผู้อนุมัติ";
        const organization = await roundTrip(createLeaveReportWorkbook(workbookInput({ view: "organization" })));
        const summary = organization.getWorksheet(LEAVE_REPORT_SHEET_NAMES.summary);
        expect(String(summary?.getRow(summary.rowCount).getCell(1).value)).toContain(text);
        expect(allText(await roundTrip(createLeaveReportWorkbook(workbookInput())))).not.toContain(text);
    });

    it("limits monthly columns to the selected range", async () => {
        const workbook = await roundTrip(createLeaveReportWorkbook(workbookInput({ fromMonth: 5, toMonth: 6 })));
        expect(headers(workbook.getWorksheet(LEAVE_REPORT_SHEET_NAMES.monthly))).toEqual(["ชื่อ-นามสกุล", "แผนก", "ประเภทการลา", "พ.ค.", "มิ.ย.", "รวม"]);
    });

    it("adds the carry credit sheet only when the view's employees have credits", async () => {
        const without = await roundTrip(createLeaveReportWorkbook(workbookInput()));
        expect(without.getWorksheet(LEAVE_REPORT_SHEET_NAMES.carryCredit)).toBeUndefined();

        const employee = balanceEmployee({
            carryCredits: [{
                leaveType: "VACATION",
                year: 2031,
                days: 5,
                createdByName: null,
                createdAt: new Date("2031-03-02T03:00:00.000Z"),
                isSelfGrant: true,
            }],
        });
        const withCredit = await roundTrip(createLeaveReportWorkbook(workbookInput({
            balancePopulation: [employee],
            employees: new Map([[employee.id, employee]]),
        })));
        const sheet = withCredit.getWorksheet(LEAVE_REPORT_SHEET_NAMES.carryCredit);
        expect(headers(sheet)).toEqual([
            "ชื่อ-นามสกุล", "แผนก", "ประเภทการลา", "จำนวนวัน", "ปีการลา", "ผู้บันทึก", "วันที่บันทึก", "เพิ่มให้ตนเอง",
        ]);
        expect(sheet?.getRow(2).getCell(6).value).toBe("ไม่พบผู้ใช้");
        expect(sheet?.getRow(2).getCell(8).value).toBe("ใช่");
    });
});
