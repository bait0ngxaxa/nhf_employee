import { describe, expect, it } from "vitest";

import { VACATION_APPROVAL_NOTICE } from "../domain/vacation-approval-notice";
import { describeApprovalLeave, describeApprovalOutcome, getApprovalReason, listApprovalWarnings } from "./approval-request";

describe("getApprovalReason", () => {
    const request = { reason: "พักผ่อน", cancellationReason: "เลื่อนการเดินทาง", notTakenReason: "มาทำงานตามปกติ" };

    it.each([
        ["LEAVE", request, "พักผ่อน"],
        ["CANCELLATION", request, "เหตุผลที่ขอยกเลิก: เลื่อนการเดินทาง"],
        ["CANCELLATION", { ...request, cancellationReason: null }, "ไม่ได้ระบุเหตุผลที่ขอยกเลิก"],
        ["NOT_TAKEN", request, "มาทำงานตามปกติ"],
    ] as const)("gives the reason of the %s that waits", (kind, input, expected) => {
        expect(getApprovalReason(kind, input)).toBe(expected);
    });
});

describe("listApprovalWarnings", () => {
    const plain = { leaveType: "SICK" as const, emergencyReason: null, specialReason: null, overQuotaDays: 0 };
    const long = "ก".repeat(1000);

    it.each([
        ["nothing", plain, []],
        ["backdated", { ...plain, emergencyReason: "ป่วยกะทันหัน" }, ["ลาย้อนหลัง: ป่วยกะทันหัน"]],
        ["over the entitlement", { ...plain, overQuotaDays: 1, specialReason: "ดูแลแม่" }, ["เกินสิทธิ์ 1 วัน เหตุผลพิเศษ: ดูแลแม่"]],
        ["over without a reason", { ...plain, overQuotaDays: 0.5 }, ["เกินสิทธิ์ 0.5 วัน"]],
        ["a special reason only", { ...plain, specialReason: "ดูแลแม่" }, ["เหตุผลพิเศษ: ดูแลแม่"]],
        ["a reason of 1,000 characters", { ...plain, emergencyReason: long }, [`ลาย้อนหลัง: ${long}`]],
        ["vacation", { ...plain, leaveType: "VACATION" as const }, [VACATION_APPROVAL_NOTICE]],
        [
            "everything",
            { leaveType: "VACATION" as const, emergencyReason: "ลืมส่ง", specialReason: "ดูแลแม่", overQuotaDays: 2 },
            ["ลาย้อนหลัง: ลืมส่ง", "เกินสิทธิ์ 2 วัน เหตุผลพิเศษ: ดูแลแม่", VACATION_APPROVAL_NOTICE],
        ],
    ])("lists %s in full", (_case, request, expected) => {
        expect(listApprovalWarnings("LEAVE", request)).toEqual(expected);
    });

    it.each(["CANCELLATION", "NOT_TAKEN"] as const)("does not ask to check a vacation in a %s", (kind) => {
        expect(listApprovalWarnings(kind, { ...plain, leaveType: "VACATION" })).toEqual([]);
    });
});

describe("what the card says about the leave", () => {
    it("names the amount and the dates with weekdays", () => {
        expect(describeApprovalLeave({
            leaveType: "VACATION", period: "FULL_DAY", durationDays: 3,
            startDate: "2027-03-22T00:00:00.000Z", endDate: "2027-03-24T00:00:00.000Z",
        })).toEqual({ title: "ลาพักร้อน 3 วัน", dates: "จ. 22 มี.ค. – พ. 24 มี.ค. 2570" });
    });

    it("says what the confirmation gives back, unless the leave has started", () => {
        const future = { startDate: "2099-01-05", durationDays: 2 };
        const started = { startDate: "2020-01-06", durationDays: 1 };
        expect(describeApprovalOutcome("LEAVE", future)).toBeNull();
        expect(describeApprovalOutcome("CANCELLATION", future)).toBe("ถ้ายืนยัน ระบบจะคืนวันลา 2 วันให้พนักงาน");
        expect(describeApprovalOutcome("CANCELLATION", started)).toBe("วันลาเริ่มแล้ว ไม่สามารถยืนยันการยกเลิกและคืนโควต้าได้");
        expect(describeApprovalOutcome("NOT_TAKEN", started)).toBe("ถ้ายืนยัน ระบบจะคืนวันลา 1 วันให้พนักงาน");
    });
});
