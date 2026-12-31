import { describe, expect, it } from "vitest";

import { describeLeaveQuota, getLeaveQuotaHeading, type LeaveQuotaAmounts } from "./quota-display";

function quota(overrides: Partial<LeaveQuotaAmounts> = {}): LeaveQuotaAmounts {
    return { carryBalanceDays: 0, carryCreditDays: 0, effectiveTotalDays: 10, remainingDays: 9, ...overrides };
}

describe("describeLeaveQuota", () => {
    it("says what is left of the effective total and nothing else in the ordinary case", () => {
        expect(describeLeaveQuota("SICK", quota({ effectiveTotalDays: 30, remainingDays: 27.5 }))).toEqual({
            typeLabel: "ลาป่วย",
            remainingDays: 27.5,
            overText: null,
            totalText: "วัน จาก 30 วัน",
            remainingPercent: (27.5 / 30) * 100,
            lines: [],
        });
    });

    it.each([
        ["a debt", "SICK", { carryBalanceDays: -2 }, [["หักวันที่ใช้เกินจากปีก่อน 2 วัน", "danger"]]],
        ["a debt of personal leave", "PERSONAL", { carryBalanceDays: -0.5 }, [["หักวันที่ใช้เกินจากปีก่อน 0.5 วัน", "danger"]]],
        ["a debt of vacation", "VACATION", { carryBalanceDays: -2 }, [["หักวันที่ใช้เกินจากปีก่อน 2 วัน", "danger"]]],
        ["a carry", "VACATION", { carryBalanceDays: 5 }, [["รวมยกมาจากปีก่อน 5 วัน", "neutral"]]],
        ["a carry that is the legacy credit", "VACATION", { carryBalanceDays: 4, carryCreditDays: 4 }, [["รวมยอดสะสมเดิม 4 วัน", "neutral"]]],
        ["a carry with some legacy credit", "VACATION", { carryBalanceDays: 5, carryCreditDays: 3 }, [
            ["ยอดยกมา +5 วัน", "neutral"], ["รวมยอดลาสะสมเดิม +3 วัน", "neutral"],
        ]],
        ["a debt larger than the legacy credit", "VACATION", { carryBalanceDays: -2, carryCreditDays: 3 }, [
            ["ยอดเกินสิทธิ์ยกมา -2 วัน", "danger"], ["รวมยอดลาสะสมเดิม +3 วัน", "neutral"],
        ]],
        ["the vacation ceiling", "VACATION", { carryBalanceDays: 14, effectiveTotalDays: 20 }, [
            ["รวมยกมาจากปีก่อน 14 วัน", "neutral"], ["ครบเพดาน 20 วันต่อปี", "neutral"],
        ]],
        ["the same total of another type", "SICK", { effectiveTotalDays: 20 }, []],
    ] as const)("explains %s", (_case, type, overrides, lines) => {
        expect(describeLeaveQuota(type, quota(overrides)).lines.map(({ text, tone }) => [text, tone])).toEqual(lines);
    });

    it("replaces the number when the entitlement is exceeded", () => {
        expect(describeLeaveQuota("PERSONAL", quota({ remainingDays: -2 }))).toMatchObject({
            remainingDays: null, overText: "เกินสิทธิ์ 2 วัน", totalText: "จาก 10 วัน", remainingPercent: 0,
        });
    });

    it.each([0, -2])("drops the total when it is %s", (effectiveTotalDays) => {
        expect(describeLeaveQuota("SICK", quota({ effectiveTotalDays, remainingDays: -3 }))).toMatchObject({
            overText: "เกินสิทธิ์ 3 วัน", totalText: null, remainingPercent: 0,
        });
    });

    it("shows zero days without a total when nothing was granted or no row exists", () => {
        const empty = { remainingDays: 0, overText: null, totalText: "วัน", remainingPercent: 0, lines: [] };
        expect(describeLeaveQuota("SICK", quota({ effectiveTotalDays: 0, remainingDays: 0 }))).toMatchObject(empty);
        expect(describeLeaveQuota("SICK", undefined)).toMatchObject(empty);
    });
});

it("takes the heading year from the quota rows", () => {
    expect(getLeaveQuotaHeading([{ year: 2027 }])).toBe("วันลาคงเหลือ ปี 2570");
    expect(getLeaveQuotaHeading([])).toBe("วันลาคงเหลือ");
});
