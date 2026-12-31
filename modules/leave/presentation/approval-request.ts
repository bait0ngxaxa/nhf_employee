import type { LeaveApprovalItem } from "./types";

/** What the approver is asked: a new leave, or a change of one that was approved. */
export type ApprovalRequestKind = "LEAVE" | "CANCELLATION" | "NOT_TAKEN";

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
