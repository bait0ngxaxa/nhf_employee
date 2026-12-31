import { leaveRequestSchema } from "../schemas/leave";

/** The first thing that keeps the review closed, in the order the user should solve it. */
export type LeaveReviewBlocker =
    | "attachment-check"
    | "calendar"
    | "dates"
    | "quota-loading"
    | "quota-unavailable"
    | "reason"
    | "emergency-reason"
    | "special-reason"
    | "other";

export interface LeaveReviewState {
    /** The form values as they are, checked here with the request schema. */
    values: unknown;
    isCheckingAttachment: boolean;
    calendarReady: boolean;
    hasPendingDates: boolean;
    isDateRangeValid: boolean;
    quotaStatus: "available" | "loading" | "unavailable" | "error";
    needsSpecialReason: boolean;
}

/** What is missing before the request can be reviewed; null when it passes every rule known to the browser. */
export function findLeaveReviewBlocker(state: LeaveReviewState): LeaveReviewBlocker | null {
    if (state.isCheckingAttachment) return "attachment-check";
    if (!state.calendarReady) return "calendar";
    const parsed = leaveRequestSchema.safeParse(state.values);
    const invalidFields = new Set(parsed.error?.issues.map((issue) => issue.path[0]));
    if (state.hasPendingDates || !state.isDateRangeValid || invalidFields.has("startDate") || invalidFields.has("endDate")) return "dates";
    if (state.quotaStatus !== "available") return state.quotaStatus === "loading" ? "quota-loading" : "quota-unavailable";
    if (invalidFields.has("reason")) return "reason";
    if (invalidFields.has("emergencyReason")) return "emergency-reason";
    if (invalidFields.has("specialReason")) return "special-reason";
    if (!parsed.success) return "other";
    return state.needsSpecialReason && !parsed.data.specialReason ? "special-reason" : null;
}

const REVIEW_LABEL = "ตรวจสอบคำขอ";

const BLOCKER_LABELS: Record<LeaveReviewBlocker, string> = {
    "attachment-check": "กำลังตรวจสอบไฟล์…",
    calendar: REVIEW_LABEL,
    dates: "เลือกวันลาก่อน",
    "quota-loading": "กำลังตรวจสิทธิ์ลา…",
    "quota-unavailable": "ตรวจสิทธิ์ลาไม่ได้",
    reason: "ใส่เหตุผลการลา",
    "emergency-reason": "ใส่เหตุผลลาย้อนหลัง",
    "special-reason": "ใส่เหตุผลพิเศษ",
    other: REVIEW_LABEL,
};

export function getLeaveReviewLabel(blocker: LeaveReviewBlocker | null): string {
    return blocker ? BLOCKER_LABELS[blocker] : REVIEW_LABEL;
}
