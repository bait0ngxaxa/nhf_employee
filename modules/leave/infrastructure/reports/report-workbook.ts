import ExcelJS from "exceljs";
import { styleWorksheet } from "@/lib/server/xlsx-style";

import { buildLeaveReportRows } from "@/modules/leave/infrastructure/reports/report-model";
import type {
    LeaveCarryCreditRow,
    LeaveDetailRow,
    LeaveMonthlyRow,
    LeaveReportWorkbookInput,
    LeaveSummaryRow,
} from "@/modules/leave/infrastructure/reports/report-types";

export const LEAVE_REPORT_SHEET_NAMES = {
    summary: "สรุปรายคน",
    monthly: "รายเดือน",
    detail: "รายละเอียดคำขอ",
    carryCredit: "ยอดลาสะสมเดิม",
} as const;

const NUMBER_FORMAT = "0.#";
const DATE_FORMAT = "dd/mm/yyyy";
const THAI_MONTHS_SHORT = [
    "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
    "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
] as const;
const YES = "ใช่";
const NO = "ไม่ใช่";

export function createLeaveReportWorkbook(input: LeaveReportWorkbookInput): ExcelJS.Workbook {
    const workbook = new ExcelJS.Workbook();
    const rows = buildLeaveReportRows(input);

    workbook.creator = "NHF Employee";
    workbook.created = new Date();
    addSummarySheet(workbook, rows.summaryRows, input);
    addMonthlySheet(workbook, rows.monthlyRows, input);
    addDetailSheet(workbook, rows.detailRows, input.view);
    // Added only when a reported employee has a legacy carry credit (ADR 0004).
    if (rows.carryCreditRows.length > 0) {
        addCarryCreditSheet(workbook, rows.carryCreditRows);
    }
    return workbook;
}

function finishWorksheet(sheet: ExcelJS.Worksheet, freezeColumnCount: number): void {
    styleWorksheet(sheet, { freezeColumns: freezeColumnCount });
    applyNumberFormat(sheet);
}

function applyNumberFormat(sheet: ExcelJS.Worksheet): void {
    sheet.columns.forEach((column) => {
        const key = String(column.key ?? "");
        if (key.endsWith("Date") || key === "createdAt") {
            column.numFmt = DATE_FORMAT;
            return;
        }
        if (column.values?.some((value) => typeof value === "number")) {
            column.numFmt = NUMBER_FORMAT;
        }
    });
}

function addSummarySheet(
    workbook: ExcelJS.Workbook,
    rows: LeaveSummaryRow[],
    { view, year }: Pick<LeaveReportWorkbookInput, "view" | "year">,
): void {
    const sheet = workbook.addWorksheet(LEAVE_REPORT_SHEET_NAMES.summary);
    sheet.columns = getSummaryColumns();
    sheet.addRows(rows.map((row) => ({ ...row, latestApprovedDate: row.latestApprovedDate ?? "-" })));
    finishWorksheet(sheet, 3);
    const totalRow = sheet.getRow(sheet.rowCount);
    totalRow.font = { name: "Arial", bold: true };
    totalRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE0F2FE" } };

    const population = view === "organization" ? "ตารางนี้มีเฉพาะพนักงานปัจจุบันที่มีผู้อนุมัติ " : "";
    const note = `${population}สิทธิรวม ใช้ไป และคงเหลือเป็นยอดทั้งปีการลา ${year} ของพนักงานที่ยังทำงานอยู่ ไม่ขึ้นกับช่วงเดือนหรือประเภทการลาที่เลือก ส่วนจำนวนคำขอ วันรออนุมัติ และวันเกินสิทธิ์นับจากคำขอในช่วงที่เลือก`;
    sheet.getCell("D1").note = note;
    sheet.addRow([]);
    const noteRow = sheet.addRow([`หมายเหตุ: ${note}`]);
    noteRow.font = { name: "Arial", size: 10, italic: true, color: { argb: "FF475569" } };
    noteRow.alignment = { wrapText: false, vertical: "middle" };
}

function addMonthlySheet(
    workbook: ExcelJS.Workbook,
    rows: LeaveMonthlyRow[],
    input: Pick<LeaveReportWorkbookInput, "fromMonth" | "toMonth">,
): void {
    const sheet = workbook.addWorksheet(LEAVE_REPORT_SHEET_NAMES.monthly);
    const months = Array.from({ length: input.toMonth - input.fromMonth + 1 }, (_, index) => input.fromMonth + index);
    sheet.columns = [
        { header: "ชื่อ-นามสกุล", key: "employeeName", width: 28 },
        { header: "แผนก", key: "department", width: 20 },
        { header: "ประเภทการลา", key: "leaveType", width: 16 },
        ...months.map((month) => ({ header: THAI_MONTHS_SHORT[month - 1], key: `m${month}`, width: 10 })),
        { header: "รวม", key: "total", width: 10 },
    ];
    sheet.addRows(rows.map((row) => ({
        employeeName: row.employeeName,
        department: row.department,
        leaveType: row.leaveType,
        ...Object.fromEntries(months.map((month) => [`m${month}`, row.months[month] ?? 0])),
        total: row.total,
    })));
    finishWorksheet(sheet, 3);
}

function addDetailSheet(
    workbook: ExcelJS.Workbook,
    rows: LeaveDetailRow[],
    view: LeaveReportWorkbookInput["view"],
): void {
    const sheet = workbook.addWorksheet(LEAVE_REPORT_SHEET_NAMES.detail);
    sheet.columns = getDetailColumns(view);
    sheet.addRows(rows.map((row, index) => toDetailWorksheetRow(row, index + 1)));
    finishWorksheet(sheet, 5);
}

function toDetailWorksheetRow(row: LeaveDetailRow, sequence: number): Record<string, string | number | Date> {
    const base = {
        sequence,
        employeeName: row.employeeName,
        department: row.department,
        position: row.position,
        leaveType: row.leaveType,
        startDate: row.startDate,
        endDate: row.endDate,
        period: row.period,
        status: row.status,
        requestedDays: row.requestedDays,
        effectiveDays: row.effectiveDays,
        overQuotaDays: row.overQuotaDays,
        createdAt: row.createdAt,
    };
    if (row.content.kind === "text") {
        return {
            ...base,
            reason: row.content.reason,
            emergencyReason: row.content.emergencyReason ?? "-",
            specialReason: row.content.specialReason ?? "-",
            rejectReason: row.content.rejectReason ?? "-",
            notTakenReason: row.content.notTakenReason ?? "-",
        };
    }
    return {
        ...base,
        isBackdated: row.content.isBackdated ? YES : NO,
        hasSpecialReason: row.content.hasSpecialReason ? YES : NO,
        hasRejectReason: row.content.hasRejectReason ? YES : NO,
        hasNotTakenReason: row.content.hasNotTakenReason ? YES : NO,
    };
}

function addCarryCreditSheet(workbook: ExcelJS.Workbook, rows: LeaveCarryCreditRow[]): void {
    const sheet = workbook.addWorksheet(LEAVE_REPORT_SHEET_NAMES.carryCredit);
    sheet.columns = [
        { header: "ชื่อ-นามสกุล", key: "employeeName", width: 28 },
        { header: "แผนก", key: "department", width: 20 },
        { header: "ประเภทการลา", key: "leaveType", width: 16 },
        { header: "จำนวนวัน", key: "days", width: 12 },
        { header: "ปีการลา", key: "year", width: 10 },
        { header: "ผู้บันทึก", key: "createdByName", width: 24 },
        { header: "วันที่บันทึก", key: "createdAt", width: 14 },
        { header: "เพิ่มให้ตนเอง", key: "selfGrant", width: 14 },
    ];
    sheet.addRows(rows.map((row) => ({ ...row })));
    finishWorksheet(sheet, 1);
    // A year is an identifier, not a quantity: no decimal format.
    sheet.getColumn("year").numFmt = "0";
}

function getSummaryColumns(): Partial<ExcelJS.Column>[] {
    return [
        { header: "ชื่อ-นามสกุล", key: "employeeName", width: 28 },
        { header: "แผนก", key: "department", width: 20 },
        { header: "ตำแหน่ง", key: "position", width: 24 },
        { header: "ลาป่วยสิทธิรวม", key: "sickQuota", width: 16 },
        { header: "ลาป่วยใช้ไป", key: "sickUsed", width: 14 },
        { header: "ลาป่วยคงเหลือ", key: "sickRemaining", width: 16 },
        { header: "ลากิจสิทธิรวม", key: "personalQuota", width: 16 },
        { header: "ลากิจใช้ไป", key: "personalUsed", width: 14 },
        { header: "ลากิจคงเหลือ", key: "personalRemaining", width: 16 },
        { header: "พักร้อนสิทธิรวม", key: "vacationQuota", width: 18 },
        { header: "พักร้อนใช้ไป", key: "vacationUsed", width: 16 },
        { header: "พักร้อนคงเหลือ", key: "vacationRemaining", width: 18 },
        { header: "รวมใช้ไป", key: "totalUsed", width: 12 },
        { header: "รวมคงเหลือ", key: "totalRemaining", width: 14 },
        { header: "เกินสิทธิ์", key: "overQuotaDays", width: 12 },
        { header: "วันลารออนุมัติ", key: "pendingDays", width: 18 },
        { header: "จำนวนคำขออนุมัติแล้ว", key: "approvedRequestCount", width: 22 },
        { header: "จำนวนคำขอรออนุมัติ", key: "pendingRequestCount", width: 22 },
        { header: "จำนวนคำขอไม่อนุมัติ/ยกเลิก", key: "inactiveRequestCount", width: 28 },
        { header: "จำนวนรายการไม่ได้ใช้วันลา", key: "notTakenCount", width: 26 },
        { header: "วันที่ลาล่าสุด", key: "latestApprovedDate", width: 16 },
    ];
}

function getDetailColumns(view: LeaveReportWorkbookInput["view"]): Partial<ExcelJS.Column>[] {
    const leading: Partial<ExcelJS.Column>[] = [
        { header: "ลำดับ", key: "sequence", width: 8 },
        { header: "ชื่อ-นามสกุล", key: "employeeName", width: 28 },
        { header: "แผนก", key: "department", width: 20 },
        { header: "ตำแหน่ง", key: "position", width: 24 },
        { header: "ประเภทการลา", key: "leaveType", width: 16 },
        { header: "วันที่เริ่ม", key: "startDate", width: 14 },
        { header: "วันที่สิ้นสุด", key: "endDate", width: 14 },
        { header: "ช่วงเวลา", key: "period", width: 16 },
        { header: "สถานะ", key: "status", width: 16 },
        { header: "จำนวนวันตามคำขอ", key: "requestedDays", width: 18 },
        { header: "วันลาสุทธิที่นับใช้", key: "effectiveDays", width: 20 },
        { header: "วันเกินสิทธิ์", key: "overQuotaDays", width: 14 },
    ];
    // ADR 0005: the organization export never contains free text, only presence flags.
    const content: Partial<ExcelJS.Column>[] = view === "assigned"
        ? [
            { header: "เหตุผลการลา", key: "reason", width: 32 },
            { header: "เหตุผลในการลาย้อนหลัง", key: "emergencyReason", width: 28 },
            { header: "เหตุผลพิเศษ", key: "specialReason", width: 28 },
            { header: "เหตุผลไม่อนุมัติ", key: "rejectReason", width: 28 },
            { header: "โน๊ตไม่ได้ใช้วันลา", key: "notTakenReason", width: 28 },
        ]
        : [
            { header: "ลาย้อนหลัง", key: "isBackdated", width: 14 },
            { header: "มีเหตุผลพิเศษ", key: "hasSpecialReason", width: 16 },
            { header: "มีเหตุผลไม่อนุมัติ", key: "hasRejectReason", width: 18 },
            { header: "มีโน้ตไม่ได้ใช้วันลา", key: "hasNotTakenReason", width: 20 },
        ];
    return [...leading, ...content, { header: "วันที่ยื่น", key: "createdAt", width: 14 }];
}
