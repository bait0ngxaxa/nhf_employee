import { getLeavePeriodLabel, getLeaveTypeLabel } from "../application/notifications/notification-format";
import { toDateOnlyString } from "../domain/business-date";
import { formatCompactThaiRangeWithYear } from "./holiday-display";
import type { LeaveRequestSummary } from "./types";

export interface LeaveRequestRow {
    /** "22–24 มี.ค. 2570" */
    dates: string;
    /** "ลาพักร้อน 3 วัน" or "ลาป่วย ครึ่งวันเช้า" */
    title: string;
    /** What the employee must know without opening the request. */
    note: { text: string; tone: "neutral" | "danger" } | null;
}

type LeaveRequestRowInput = Pick<
    LeaveRequestSummary,
    | "leaveType"
    | "startDate"
    | "endDate"
    | "period"
    | "durationDays"
    | "status"
    | "rejectReason"
    | "notTakenRequestedAt"
    | "notTakenConfirmedAt"
    | "cancellationRequestedAt"
>;

/** "ลาพักร้อน 3 วัน" or "ลาป่วย ครึ่งวันเช้า" */
export function formatLeaveTitle(
    request: Pick<LeaveRequestRowInput, "leaveType" | "period" | "durationDays">,
): string {
    const amount = request.period === "FULL_DAY"
        ? `${request.durationDays} วัน`
        : getLeavePeriodLabel(request.period);
    return `${getLeaveTypeLabel(request.leaveType)} ${amount}`;
}

/** "22–24 มี.ค. 2570" */
export function formatLeaveRowDates(request: Pick<LeaveRequestRowInput, "startDate" | "endDate">): string {
    return formatCompactThaiRangeWithYear(
        toDateOnlyString(request.startDate),
        toDateOnlyString(request.endDate),
    );
}

/** What one closed row of the leave history says, on the Dashboard and in LIFF. */
export function describeLeaveRequestRow(request: LeaveRequestRowInput): LeaveRequestRow {
    return {
        dates: formatLeaveRowDates(request),
        title: formatLeaveTitle(request),
        note: describeNote(request),
    };
}

function describeNote(request: LeaveRequestRowInput): LeaveRequestRow["note"] {
    if (request.status === "REJECTED" && request.rejectReason) {
        return { text: request.rejectReason, tone: "danger" };
    }
    if (request.status !== "APPROVED") return null;
    // Still waiting for an answer, so it comes before a cancellation that was already answered.
    if (request.notTakenRequestedAt && !request.notTakenConfirmedAt) {
        return { text: "รอผู้อนุมัติยืนยันว่าไม่ได้ใช้วันลา", tone: "neutral" };
    }
    if (request.cancellationRequestedAt) {
        return { text: "คำขอยกเลิกไม่ได้รับอนุมัติ", tone: "neutral" };
    }
    return null;
}
