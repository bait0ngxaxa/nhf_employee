import { describe, expect, it } from "vitest";

import { createLeaveReportFilenamePrefix, toLeaveExportRequest } from "./report-export";

const row = {
    holidaySnapshotId: "fixture",
    id: "r1",
    employeeId: 1,
    leaveType: "VACATION" as const,
    status: "APPROVED" as const,
    startDate: new Date("2031-05-29T00:00:00.000Z"),
    endDate: new Date("2031-06-04T00:00:00.000Z"),
    period: "FULL_DAY" as const,
    durationHalfDays: 10,
    overQuotaHalfDays: 0,
    createdAt: new Date("2031-05-01T00:00:00.000Z"),
    reason: "ข้อความส่วนตัว",
    emergencyReason: "ฉุกเฉิน",
    specialReason: "   ",
    rejectReason: null,
    notTakenReason: "ไม่ได้ไป",
};

describe("leave report export", () => {
    it("keeps free text for the assigned view", () => {
        expect(toLeaveExportRequest(row, "assigned").content).toEqual({
            kind: "text",
            reason: "ข้อความส่วนตัว",
            emergencyReason: "ฉุกเฉิน",
            specialReason: "   ",
            rejectReason: null,
            notTakenReason: "ไม่ได้ไป",
        });
    });

    it("maps free text to presence flags for the organization view and drops the text", () => {
        const exported = toLeaveExportRequest(row, "organization");

        expect(exported.content).toEqual({
            kind: "flags",
            isBackdated: true,
            hasSpecialReason: false,
            hasRejectReason: false,
            hasNotTakenReason: true,
        });
        expect(JSON.stringify(exported)).not.toContain("ข้อความส่วนตัว");
        expect(JSON.stringify(exported)).not.toContain("ฉุกเฉิน");
    });

    it.each([
        [{ view: "assigned", fromMonth: 1, toMonth: 12 }, "รายงานการลา_ทีมที่อนุมัติ_ปี-2031"],
        [{ view: "organization", fromMonth: 3, toMonth: 6 }, "รายงานการลา_ทั้งองค์กร_ปี-2031_เดือน-3-6"],
    ] as const)("names the file for %o", (input, expected) => {
        expect(createLeaveReportFilenamePrefix({
            view: input.view,
            actorEmployeeId: 9,
            filters: { view: input.view, year: 2031, fromMonth: input.fromMonth, toMonth: input.toMonth },
        })).toBe(expected);
    });
});
