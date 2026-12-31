import type { LeaveTypeValue } from "../../../application/notifications/notification-format";

export const LEAVE_REPORT_TYPES: readonly LeaveTypeValue[] = ["SICK", "PERSONAL", "VACATION"];

/**
 * Series colours for the three leave types. Every chart also carries a text
 * legend and value list, so the colour is never the only signal.
 */
export const LEAVE_TYPE_SERIES_COLOR: Record<LeaveTypeValue, string> = {
    SICK: "var(--status-warning-solid)",
    PERSONAL: "var(--status-info-solid)",
    VACATION: "var(--module-leave-solid)",
};

export const THAI_MONTHS_SHORT = [
    "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
    "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
] as const;

export const THAI_MONTHS = [
    "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
    "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
] as const;

export const LEAVE_REPORT_VIEW_LABELS = {
    assigned: "ทีมที่ฉันอนุมัติ",
    organization: "ทั้งองค์กร",
} as const;

export function formatReportDays(days: number): string {
    return days.toLocaleString("th-TH", { maximumFractionDigits: 2, minimumFractionDigits: 0 });
}

/** Names the employees that the organization view leaves out; empty when there are none, and for the assigned view. */
export function formatUnassignedNote(count: number | null): string {
    return count ? `ไม่รวม ${count.toLocaleString("th-TH")} คนที่ยังไม่กำหนดผู้อนุมัติ` : "";
}

export function formatMonthRange(fromMonth: number, toMonth: number): string {
    const from = THAI_MONTHS_SHORT[fromMonth - 1] ?? String(fromMonth);
    const to = THAI_MONTHS_SHORT[toMonth - 1] ?? String(toMonth);
    return fromMonth === 1 && toMonth === 12 ? "ทั้งปี" : fromMonth === toMonth ? from : `${from}–${to}`;
}
