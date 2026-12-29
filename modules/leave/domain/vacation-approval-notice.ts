import type { LeaveType } from "@prisma/client";

/** Shown to the approver of a vacation request that waits for a decision. A reminder, never a rule. */
export const VACATION_APPROVAL_NOTICE =
    "คำขอนี้เป็นการลาพักร้อน กรุณาตรวจสอบสิทธิ์ของพนักงานก่อนอนุมัติ";

/** For messages that already name the leave type. */
export const VACATION_APPROVAL_NOTICE_SHORT = "กรุณาตรวจสอบสิทธิ์ก่อนอนุมัติ";

export function needsVacationApprovalNotice(leaveType: LeaveType): boolean {
    return leaveType === "VACATION";
}
