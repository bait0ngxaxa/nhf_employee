import type { LeaveType } from "@prisma/client";

import {
    calculateOpeningCarryBalanceHalfDays,
    isCarryForwardLeaveType,
} from "@/modules/leave/domain/quota-accounting";

/**
 * Per-employee legacy carry credit (ADR 0004). A credit is added into the
 * opening carry of its leave year, so it is part of that year's closing
 * balance and flows forward through the existing carry policy.
 */
export type LeaveCarryCreditContribution = {
    leaveType: LeaveType;
    year: number;
    halfDays: number;
};

type PreviousQuotaBalance = {
    year: number;
    carryBalanceHalfDays: number;
    usedHalfDays: number;
};

export const CARRY_CREDIT_LEAVE_TYPES = ["PERSONAL", "VACATION"] as const;

export type CarryCreditLeaveType = (typeof CARRY_CREDIT_LEAVE_TYPES)[number];

/** The single column shape every computation path loads credits with. */
export const LEAVE_CARRY_CREDIT_CONTRIBUTION_SELECT = {
    leaveType: true,
    year: true,
    halfDays: true,
} as const;

export function isCarryCreditLeaveType(
    leaveType: LeaveType,
): leaveType is CarryCreditLeaveType {
    return isCarryForwardLeaveType(leaveType);
}

function assertValidCredit(credit: LeaveCarryCreditContribution): void {
    if (!Number.isSafeInteger(credit.year)) {
        throw new RangeError("ปีของยอดลาสะสมเดิมต้องเป็นจำนวนเต็มที่ปลอดภัย");
    }
    if (!Number.isSafeInteger(credit.halfDays) || credit.halfDays <= 0) {
        throw new RangeError("ยอดลาสะสมเดิมต้องเป็นจำนวนครึ่งวันที่มากกว่าศูนย์");
    }
}

/**
 * Sum credits for one leave type inside the window (previousQuotaYear, targetYear].
 * Without a previous quota row every credit up to the target year counts.
 * The window prevents both loss across a missing quota year and double counting.
 */
export function sumCarryCreditHalfDays(input: {
    leaveType: LeaveType;
    targetYear: number;
    previousQuotaYear: number | null;
    credits: readonly LeaveCarryCreditContribution[];
}): number {
    const { leaveType, targetYear, previousQuotaYear, credits } = input;
    if (!isCarryForwardLeaveType(leaveType)) {
        return 0;
    }

    let total = 0;
    for (const credit of credits) {
        if (credit.leaveType !== leaveType) continue;
        assertValidCredit(credit);
        const isAfterPrevious = previousQuotaYear === null
            || credit.year > previousQuotaYear;
        if (isAfterPrevious && credit.year <= targetYear) {
            total += credit.halfDays;
        }
    }

    if (!Number.isSafeInteger(total)) {
        throw new RangeError("ผลรวมยอดลาสะสมเดิมเกินช่วงจำนวนเต็มที่ปลอดภัย");
    }
    return total;
}

/** Opening carry of `targetYear`: derived previous-year carry plus legacy credits. */
export function resolveOpeningCarryBalanceHalfDays(input: {
    leaveType: LeaveType;
    totalHalfDays: number;
    targetYear: number;
    previousQuota?: PreviousQuotaBalance | null;
    credits: readonly LeaveCarryCreditContribution[];
}): number {
    const { leaveType, totalHalfDays, targetYear, previousQuota, credits } = input;
    const derivedCarryHalfDays = calculateOpeningCarryBalanceHalfDays({
        leaveType,
        totalHalfDays,
        targetYear,
        previousQuota,
    });
    const creditHalfDays = sumCarryCreditHalfDays({
        leaveType,
        targetYear,
        previousQuotaYear: previousQuota?.year ?? null,
        credits,
    });
    const carryHalfDays = derivedCarryHalfDays + creditHalfDays;
    if (!Number.isSafeInteger(carryHalfDays)) {
        throw new RangeError("ผลคำนวณโควต้าวันลาเกินช่วงจำนวนเต็มที่ปลอดภัย");
    }
    return carryHalfDays;
}
