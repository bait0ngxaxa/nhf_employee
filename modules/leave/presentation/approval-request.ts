import { toDateOnlyString } from "../domain/business-date";
import { VACATION_APPROVAL_NOTICE, needsVacationApprovalNotice } from "../domain/vacation-approval-notice";
import { formatShortThaiRange } from "./holiday-display";
import { formatLeaveTitle } from "./leave-request-row";
import type { ApproverLeaveAction, LeaveApprovalItem } from "./types";

/** What the approver is asked: a new leave, or a change of one that was approved. */
export type ApprovalRequestKind = "LEAVE" | "CANCELLATION" | "NOT_TAKEN";

type ApprovalWarningInput = Pick<
    LeaveApprovalItem,
    "leaveType" | "emergencyReason" | "specialReason" | "overQuotaDays"
>;

/** The words of each decision, the same on the button, in its confirmation and in both channels. */
export const APPROVER_ACTION_COPY: Record<ApproverLeaveAction, { label: string; question: string }> = {
    APPROVE: { label: "อนุมัติ", question: "อนุมัติคำขอนี้?" },
    REJECT: { label: "ไม่อนุมัติ", question: "ไม่อนุมัติคำขอนี้?" },
    CONFIRM_CANCELLATION: { label: "ยืนยันยกเลิก", question: "ยืนยันยกเลิกวันลา?" },
    REJECT_CANCELLATION: { label: "คงวันลาเดิม", question: "คงวันลาเดิมไว้?" },
    CONFIRM_NOT_TAKEN: { label: "ยืนยันคืนวันลา", question: "ยืนยันว่าไม่ได้ใช้วันลา?" },
};

/** What a decision does besides what its name says. */
export function describeDecisionEffect(action: ApproverLeaveAction, durationDays: number): string | null {
    if (action === "CONFIRM_CANCELLATION" || action === "CONFIRM_NOT_TAKEN") {
        return `ระบบจะคืนวันลา ${durationDays} วันให้พนักงาน`;
    }
    return action === "REJECT_CANCELLATION" ? "พนักงานจะขอยกเลิกใบนี้ซ้ำอีกไม่ได้" : null;
}

/** "ลาพักร้อน 3 วัน" and "จ. 22 มี.ค. – พ. 24 มี.ค. 2570" */
export function describeApprovalLeave(
    request: Pick<LeaveApprovalItem, "leaveType" | "startDate" | "endDate" | "period" | "durationDays">,
): { title: string; dates: string } {
    return {
        title: formatLeaveTitle(request),
        dates: formatShortThaiRange(toDateOnlyString(request.startDate), toDateOnlyString(request.endDate)),
    };
}

/** The reason of the request that waits, which is not always the reason for the leave. */
export function getApprovalReason(
    kind: ApprovalRequestKind,
    request: Pick<LeaveApprovalItem, "reason" | "cancellationReason" | "notTakenReason">,
): string | null {
    if (kind === "LEAVE") return request.reason;
    if (kind === "NOT_TAKEN") return request.notTakenReason;
    return request.cancellationReason
        ? `เหตุผลที่ขอยกเลิก: ${request.cancellationReason}`
        : "ไม่ได้ระบุเหตุผลที่ขอยกเลิก";
}

/** What the approver must see before deciding, always in full. */
export function listApprovalWarnings(kind: ApprovalRequestKind, request: ApprovalWarningInput): string[] {
    const special = [
        request.overQuotaDays > 0 ? `เกินสิทธิ์ ${request.overQuotaDays} วัน` : null,
        request.specialReason ? `เหตุผลพิเศษ: ${request.specialReason}` : null,
    ].filter((part) => part !== null).join(" ");

    return [
        request.emergencyReason ? `ลาย้อนหลัง: ${request.emergencyReason}` : null,
        special || null,
        kind === "LEAVE" && needsVacationApprovalNotice(request.leaveType) ? VACATION_APPROVAL_NOTICE : null,
    ].filter((warning) => warning !== null);
}
