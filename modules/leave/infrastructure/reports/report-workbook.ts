import ExcelJS from "exceljs";
import { styleWorksheet } from "@/lib/server/xlsx-style";

import { buildLeaveReportRows } from "@/modules/leave/infrastructure/reports/report-model";
import type {
    LeaveCarryCreditRow,
    LeaveDetailRow,
    LeaveReportEmployee,
    LeaveSummaryRow,
} from "@/modules/leave/infrastructure/reports/report-types";

const SUMMARY_SHEET_NAME = "สรุปรายคน";
const DETAIL_SHEET_NAME = "รายละเอียดคำขอลา";
const CARRY_CREDIT_SHEET_NAME = "ยอดลาสะสมเดิม";
const NUMBER_FORMAT = "0.#";
const DATE_FORMAT = "dd/mm/yyyy";

export interface CreateLeaveReportWorkbookOptions {
    includeSummarySheet?: boolean;
}

export function createLeaveReportWorkbook(
    employees: LeaveReportEmployee[],
    options: CreateLeaveReportWorkbookOptions = {},
): ExcelJS.Workbook {
    const workbook = new ExcelJS.Workbook();
    const rows = buildLeaveReportRows(employees);
    const includeSummarySheet = options.includeSummarySheet ?? true;

    workbook.creator = "NHF Employee";
    workbook.created = new Date();
    if (includeSummarySheet) {
        addSummarySheet(workbook, rows.summaryRows);
    }
    addDetailSheet(workbook, rows.detailRows);
    // Added only when a reported employee has a legacy carry credit (ADR 0004).
    if (rows.carryCreditRows.length > 0) {
        addCarryCreditSheet(workbook, rows.carryCreditRows);
    }

    return workbook;
}

function addCarryCreditSheet(workbook: ExcelJS.Workbook, rows: LeaveCarryCreditRow[]): void {
    const sheet = workbook.addWorksheet(CARRY_CREDIT_SHEET_NAME);
    sheet.columns = getCarryCreditColumns();
    sheet.addRows(rows.map((row) => ({ ...row })));
    finishWorksheet(sheet, 1);
    // A year is an identifier, not a quantity: no decimal format.
    sheet.getColumn("year").numFmt = "0";
}

function addSummarySheet(workbook: ExcelJS.Workbook, rows: LeaveSummaryRow[]): void {
    const sheet = workbook.addWorksheet(SUMMARY_SHEET_NAME);
    sheet.columns = getSummaryColumns();
    sheet.addRows(rows.map(toSummaryWorksheetRow));
    finishWorksheet(sheet, 3);
    styleTotalRow(sheet);
}

function addDetailSheet(workbook: ExcelJS.Workbook, rows: LeaveDetailRow[]): void {
    const sheet = workbook.addWorksheet(DETAIL_SHEET_NAME);
    sheet.columns = getDetailColumns();
    sheet.addRows(rows.map((row, index) => toDetailWorksheetRow(row, index + 1)));
    finishWorksheet(sheet, 5);
}

function finishWorksheet(sheet: ExcelJS.Worksheet, freezeColumnCount: number): void {
    styleWorksheet(sheet, { freezeColumns: freezeColumnCount });
    applyNumberFormat(sheet);
}

function styleTotalRow(sheet: ExcelJS.Worksheet): void {
    const row = sheet.getRow(sheet.rowCount);
    row.font = { name: "Arial", bold: true };
    row.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE0F2FE" },
    };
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

function toSummaryWorksheetRow(row: LeaveSummaryRow): Record<string, string | number | Date> {
    return {
        employeeName: row.employeeName,
        department: row.department,
        position: row.position,
        sickQuota: row.sickQuota,
        sickUsed: row.sickUsed,
        sickRemaining: row.sickRemaining,
        personalQuota: row.personalQuota,
        personalUsed: row.personalUsed,
        personalRemaining: row.personalRemaining,
        vacationQuota: row.vacationQuota,
        vacationUsed: row.vacationUsed,
        vacationRemaining: row.vacationRemaining,
        totalUsed: row.totalUsed,
        totalRemaining: row.totalRemaining,
        overQuotaDays: row.overQuotaDays,
        pendingDays: row.pendingDays,
        approvedRequestCount: row.approvedRequestCount,
        pendingRequestCount: row.pendingRequestCount,
        inactiveRequestCount: row.inactiveRequestCount,
        notTakenCount: row.notTakenCount,
        latestApprovedDate: row.latestApprovedDate ?? "-",
    };
}

function toDetailWorksheetRow(
    row: LeaveDetailRow,
    sequence: number,
): Record<string, string | number | Date> {
    return {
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
        reason: row.reason,
        emergencyReason: row.emergencyReason,
        specialReason: row.specialReason,
        rejectReason: row.rejectReason,
        notTakenReason: row.notTakenReason,
        createdAt: row.createdAt,
    };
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

function getCarryCreditColumns(): Partial<ExcelJS.Column>[] {
    return [
        { header: "ชื่อ-นามสกุล", key: "employeeName", width: 28 },
        { header: "แผนก", key: "department", width: 20 },
        { header: "ประเภทการลา", key: "leaveType", width: 16 },
        { header: "จำนวนวัน", key: "days", width: 12 },
        { header: "ปีการลา", key: "year", width: 10 },
        { header: "เลขที่อ้างอิง", key: "referenceNo", width: 22 },
        { header: "ผู้บันทึก", key: "createdByName", width: 24 },
        { header: "วันที่บันทึก", key: "createdAt", width: 14 },
        { header: "เพิ่มให้ตนเอง", key: "selfGrant", width: 14 },
    ];
}

function getDetailColumns(): Partial<ExcelJS.Column>[] {
    return [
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
        { header: "เหตุผลการลา", key: "reason", width: 32 },
        { header: "เหตุผลในการลาย้อนหลัง", key: "emergencyReason", width: 28 },
        { header: "เหตุผลพิเศษ", key: "specialReason", width: 28 },
        { header: "เหตุผลไม่อนุมัติ", key: "rejectReason", width: 28 },
        { header: "โน๊ตไม่ได้ใช้วันลา", key: "notTakenReason", width: 28 },
        { header: "วันที่ยื่น", key: "createdAt", width: 14 },
    ];
}
