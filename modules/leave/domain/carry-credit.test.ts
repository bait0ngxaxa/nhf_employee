import type { LeaveType } from "@prisma/client";
import { describe, expect, it } from "vitest";

import {
    isCarryCreditLeaveType,
    resolveOpeningCarry,
    resolveOpeningCarryBalanceHalfDays,
    sumCarryCreditHalfDays,
    type LeaveCarryCreditContribution,
} from "./carry-credit";
import { DEFAULT_LEAVE_QUOTA_HALF_DAYS } from "./constants";

/** Hired long before the system: every year from 2027 carries over. */
const employee = {
    hireDate: new Date("2015-06-01T00:00:00.000Z"),
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
};

const vacation = (year: number, halfDays: number): LeaveCarryCreditContribution => ({
    leaveType: "VACATION", year, halfDays,
});

describe("legacy carry credit resolver", () => {
    it("gives Mr A 6 + 5 = 11 vacation days while others stay at 6", () => {
        const total = DEFAULT_LEAVE_QUOTA_HALF_DAYS.VACATION;
        const carry = resolveOpeningCarryBalanceHalfDays({
            leaveType: "VACATION", totalHalfDays: total, targetYear: 2027, employee, previousQuota: null,
            credits: [vacation(2027, 10)],
        });
        const others = resolveOpeningCarryBalanceHalfDays({
            leaveType: "VACATION", totalHalfDays: total, targetYear: 2027, employee, previousQuota: null, credits: [],
        });
        expect((total + carry) / 2).toBe(11);
        expect((total + others) / 2).toBe(6);
    });

    it("counts credits only in the window (previous row year, target year]", () => {
        const credits = [vacation(2027, 10), vacation(2029, 2)];
        expect(sumCarryCreditHalfDays({ leaveType: "VACATION", targetYear: 2028, previousQuotaYear: null, credits })).toBe(10);
        expect(sumCarryCreditHalfDays({ leaveType: "VACATION", targetYear: 2028, previousQuotaYear: 2027, credits })).toBe(0);
        expect(sumCarryCreditHalfDays({ leaveType: "VACATION", targetYear: 2029, previousQuotaYear: 2027, credits })).toBe(2);
    });

    it("adds the credit on top of the existing derived carry, which may be negative", () => {
        expect(resolveOpeningCarryBalanceHalfDays({
            leaveType: "VACATION", totalHalfDays: 12, targetYear: 2028, employee,
            previousQuota: { year: 2027, carryBalanceHalfDays: 0, usedHalfDays: 16 },
            credits: [vacation(2028, 3)],
        })).toBe(-4 + 3);
    });

    it("credits only vacation and ignores other leave types", () => {
        const sick: LeaveCarryCreditContribution = { leaveType: "SICK", year: 2027, halfDays: 10 };
        expect(sumCarryCreditHalfDays({ leaveType: "SICK", targetYear: 2027, previousQuotaYear: null, credits: [sick] })).toBe(0);
        expect(sumCarryCreditHalfDays({ leaveType: "PERSONAL", targetYear: 2027, previousQuotaYear: null, credits: [vacation(2027, 10)] })).toBe(0);
        const personal: LeaveCarryCreditContribution = { leaveType: "PERSONAL", year: 2027, halfDays: 10 };
        expect(sumCarryCreditHalfDays({ leaveType: "PERSONAL", targetYear: 2027, previousQuotaYear: null, credits: [personal] })).toBe(0);
        expect(isCarryCreditLeaveType("PERSONAL")).toBe(false);
        expect(isCarryCreditLeaveType("VACATION")).toBe(true);
        expect(isCarryCreditLeaveType("SICK")).toBe(false);
    });

    it.each([0, -2, 1.5])("rejects a malformed stored credit of %s half days", (halfDays) => {
        expect(() => sumCarryCreditHalfDays({
            leaveType: "VACATION", targetYear: 2027, previousQuotaYear: null, credits: [vacation(2027, halfDays)],
        })).toThrow(RangeError);
    });
});

describe("carry limits per leave type", () => {
    const carryInto2028 = (
        leaveType: LeaveType,
        usedHalfDays: number,
        credits: readonly LeaveCarryCreditContribution[] = [],
        carryBalanceHalfDays = 0,
    ) => resolveOpeningCarry({
        leaveType,
        totalHalfDays: DEFAULT_LEAVE_QUOTA_HALF_DAYS[leaveType],
        targetYear: 2028,
        employee,
        previousQuota: { year: 2027, carryBalanceHalfDays, usedHalfDays },
        credits,
    });

    it.each([
        ["SICK", 40, 0],
        ["SICK", 60, 0],
        ["SICK", 61, -1],
        ["SICK", 70, -10],
        ["PERSONAL", 6, 0],
        ["PERSONAL", 19, 0],
        ["PERSONAL", 21, -1],
        ["PERSONAL", 24, -4],
        ["VACATION", 8, 4],
        ["VACATION", 11, 1],
        ["VACATION", 13, -1],
        ["VACATION", 16, -4],
    ] as const)("%s with %i half days used carries %i", (leaveType, used, carry) => {
        expect(carryInto2028(leaveType, used).carryBalanceHalfDays).toBe(carry);
    });

    it("keeps the debt that one year cannot absorb", () => {
        expect(carryInto2028("PERSONAL", 16, [], -8).carryBalanceHalfDays).toBe(-4);
    });

    it("limits the vacation carry to 14 days", () => {
        expect(carryInto2028("VACATION", 0, [], 28).carryBalanceHalfDays).toBe(28);
    });

    it("never reports more credit than the carry it is part of", () => {
        expect(resolveOpeningCarry({
            leaveType: "VACATION", totalHalfDays: 12, targetYear: 2027, employee, credits: [vacation(2027, 36)],
        })).toEqual({ carryBalanceHalfDays: 28, carryCreditHalfDays: 28 });
        expect(carryInto2028("VACATION", 24, [vacation(2028, 4)]))
            .toEqual({ carryBalanceHalfDays: -8, carryCreditHalfDays: 0 });
    });
});
