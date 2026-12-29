import { describe, expect, it } from "vitest";

import {
    calculateClosingBalanceHalfDays,
    calculateEffectiveEntitlementHalfDays,
    calculateOpeningCarryBalanceHalfDays,
    calculateRemainingBalanceHalfDays,
} from "./quota-accounting";

describe("leave quota accounting", () => {
    it("calculates positive, zero, and negative effective entitlements", () => {
        expect(calculateEffectiveEntitlementHalfDays(20, 14)).toBe(34);
        expect(calculateEffectiveEntitlementHalfDays(20, -20)).toBe(0);
        expect(calculateEffectiveEntitlementHalfDays(20, -24)).toBe(-4);
    });

    it("calculates positive and negative remaining balances", () => {
        expect(calculateRemainingBalanceHalfDays(20, 14, 10)).toBe(24);
        expect(calculateRemainingBalanceHalfDays(20, -4, 18)).toBe(-2);
        expect(calculateClosingBalanceHalfDays(20, 0, 19)).toBe(1);
        expect(calculateClosingBalanceHalfDays(20, 0, 21)).toBe(-1);
    });

    it("accounts for annual entitlement in missing intermediate years", () => {
        expect(calculateOpeningCarryBalanceHalfDays({
            totalHalfDays: 20,
            targetYear: 2028,
            previousQuota: {
                year: 2026,
                carryBalanceHalfDays: 0,
                usedHalfDays: 12,
            },
        })).toBe(28);
    });

    it("rejects unsafe integer inputs", () => {
        expect(() => calculateEffectiveEntitlementHalfDays(
            20,
            Number.MAX_SAFE_INTEGER + 1,
        )).toThrow(RangeError);
    });
});
