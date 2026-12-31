import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findLeaveReviewBlocker, getLeaveReviewLabel, type LeaveReviewState } from "./leave-review-readiness";

const request = {
    leaveType: "SICK", startDate: "2031-01-06", endDate: "2031-01-06", period: "FULL_DAY",
    reason: "พักรักษาตัว", emergencyReason: "", specialReason: "",
};
const backdated = { ...request, startDate: "2031-01-03", endDate: "2031-01-03" };
const ready: LeaveReviewState = {
    values: request, isCheckingAttachment: false, calendarReady: true, hasPendingDates: false,
    isDateRangeValid: true, quotaStatus: "available", needsSpecialReason: false,
};
const blockerLabel = (state: Partial<LeaveReviewState>): string => getLeaveReviewLabel(findLeaveReviewBlocker({ ...ready, ...state }));

describe("findLeaveReviewBlocker", () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2031-01-06T12:00:00+07:00")); });
    afterEach(() => vi.useRealTimers());

    it.each([
        ["complete request", {}, null, "ตรวจสอบคำขอ"],
        ["complete backdated request", { values: { ...backdated, emergencyReason: "ป่วยกะทันหัน" } }, null, "ตรวจสอบคำขอ"],
        ["complete request over the entitlement", { needsSpecialReason: true, values: { ...request, specialReason: "จำเป็นต้องลา" } }, null, "ตรวจสอบคำขอ"],
        ["file check", { isCheckingAttachment: true }, "attachment-check", "กำลังตรวจสอบไฟล์…"],
        ["calendar", { calendarReady: false }, "calendar", "ตรวจสอบคำขอ"],
        ["pending dates", { hasPendingDates: true }, "dates", "เลือกวันลาก่อน"],
        ["dates the calendar refuses", { isDateRangeValid: false }, "dates", "เลือกวันลาก่อน"],
        ["a day that is too old", { values: { ...backdated, startDate: "2030-12-29", endDate: "2030-12-29" } }, "dates", "เลือกวันลาก่อน"],
        ["a missing date", { values: { ...request, endDate: "" } }, "dates", "เลือกวันลาก่อน"],
        ["loading entitlement", { quotaStatus: "loading" }, "quota-loading", "กำลังตรวจสิทธิ์ลา…"],
        ["failed entitlement", { quotaStatus: "error" }, "quota-unavailable", "ตรวจสิทธิ์ลาไม่ได้"],
        ["missing entitlement", { quotaStatus: "unavailable" }, "quota-unavailable", "ตรวจสิทธิ์ลาไม่ได้"],
        ["short reason", { values: { ...request, reason: "ป่วย" } }, "reason", "ใส่เหตุผลการลา"],
        ["blank reason", { values: { ...request, reason: "       " } }, "reason", "ใส่เหตุผลการลา"],
        ["no backdate reason", { values: backdated }, "emergency-reason", "ใส่เหตุผลลาย้อนหลัง"],
        ["short backdate reason", { values: { ...backdated, emergencyReason: "ป่วย" } }, "emergency-reason", "ใส่เหตุผลลาย้อนหลัง"],
        ["no special reason", { needsSpecialReason: true }, "special-reason", "ใส่เหตุผลพิเศษ"],
        ["blank special reason", { needsSpecialReason: true, values: { ...request, specialReason: "      " } }, "special-reason", "ใส่เหตุผลพิเศษ"],
        ["short special reason", { needsSpecialReason: true, values: { ...request, specialReason: "ป่วย" } }, "special-reason", "ใส่เหตุผลพิเศษ"],
        ["any other schema issue", { values: { ...request, leaveType: "OTHER" } }, "other", "ตรวจสอบคำขอ"],
    ] as const)("%s", (_label, state, blocker, label) => {
        expect(findLeaveReviewBlocker({ ...ready, ...state })).toBe(blocker);
        expect(blockerLabel(state)).toBe(label);
    });

    it("names one missing thing at a time, in the order of the form", () => {
        const values = { ...backdated, reason: "", emergencyReason: "" };
        const steps: Partial<LeaveReviewState>[] = [
            { isCheckingAttachment: false }, { calendarReady: true }, { hasPendingDates: false }, { quotaStatus: "available" },
            { values: { ...values, reason: request.reason } },
            { values: { ...values, reason: request.reason, emergencyReason: "ป่วยกะทันหัน" } },
            { values: { ...values, reason: request.reason, emergencyReason: "ป่วยกะทันหัน", specialReason: "จำเป็นต้องลา" } },
        ];
        let state: LeaveReviewState = {
            values, isCheckingAttachment: true, calendarReady: false, hasPendingDates: true,
            isDateRangeValid: true, quotaStatus: "loading", needsSpecialReason: true,
        };
        const order = [findLeaveReviewBlocker(state)];
        for (const step of steps) {
            state = { ...state, ...step };
            order.push(findLeaveReviewBlocker(state));
        }
        expect(order).toEqual(["attachment-check", "calendar", "dates", "quota-loading", "reason", "emergency-reason", "special-reason", null]);
    });
});
