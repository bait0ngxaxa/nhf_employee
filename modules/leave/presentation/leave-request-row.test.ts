import { afterEach, describe, expect, it } from "vitest";

import { describeLeaveRequestRow } from "./leave-request-row";

type RowInput = Parameters<typeof describeLeaveRequestRow>[0];

const REQUEST: RowInput = {
    leaveType: "VACATION",
    startDate: "2027-03-22T00:00:00.000Z",
    endDate: "2027-03-24T00:00:00.000Z",
    period: "FULL_DAY",
    durationDays: 3,
    status: "PENDING",
    rejectReason: null,
    notTakenRequestedAt: null,
    notTakenConfirmedAt: null,
    cancellationRequestedAt: null,
};

const ORIGINAL_TIME_ZONE = process.env.TZ;

describe("describeLeaveRequestRow", () => {
    afterEach(() => {
        if (ORIGINAL_TIME_ZONE === undefined) delete process.env.TZ;
        else process.env.TZ = ORIGINAL_TIME_ZONE;
    });

    it("says the type with the stored amount, or the half of the day", () => {
        expect(describeLeaveRequestRow(REQUEST)).toEqual({ dates: "22–24 มี.ค. 2570", title: "ลาพักร้อน 3 วัน", note: null });
        expect(describeLeaveRequestRow({ ...REQUEST, period: "MORNING", durationDays: 0.5 }).title).toBe("ลาพักร้อน ครึ่งวันเช้า");
        expect(describeLeaveRequestRow({ ...REQUEST, period: "AFTERNOON", durationDays: 0.5 }).title).toBe("ลาพักร้อน ครึ่งวันบ่าย");
    });

    it("keeps the Bangkok date in a browser of another time zone", () => {
        process.env.TZ = "America/Los_Angeles";
        expect(new Date(REQUEST.startDate).getDate()).toBe(21);

        expect(describeLeaveRequestRow(REQUEST).dates).toBe("22–24 มี.ค. 2570");
    });

    it.each<[string, Partial<RowInput>, ReturnType<typeof describeLeaveRequestRow>["note"]]>([
        ["the reason of a rejection", { status: "REJECTED", rejectReason: "มีประชุม" }, { text: "มีประชุม", tone: "danger" }],
        ["a waiting not-taken request", { status: "APPROVED", notTakenRequestedAt: "x" }, { text: "รอผู้อนุมัติยืนยันว่าไม่ได้ใช้วันลา", tone: "neutral" }],
        ["a refused cancellation", { status: "APPROVED", cancellationRequestedAt: "x" }, { text: "คำขอยกเลิกไม่ได้รับอนุมัติ", tone: "neutral" }],
        ["the waiting request before the answered one", { status: "APPROVED", notTakenRequestedAt: "x", cancellationRequestedAt: "x" }, { text: "รอผู้อนุมัติยืนยันว่าไม่ได้ใช้วันลา", tone: "neutral" }],
        ["nothing once not-taken is confirmed", { status: "APPROVED", notTakenRequestedAt: "x", notTakenConfirmedAt: "x" }, null],
        ["nothing while a cancellation waits, which the status says", { status: "CANCELLATION_REQUESTED", cancellationRequestedAt: "x" }, null],
        ["nothing for a plain approval", { status: "APPROVED" }, null],
    ])("shows %s", (_case, overrides, note) => {
        expect(describeLeaveRequestRow({ ...REQUEST, ...overrides }).note).toEqual(note);
    });
});
