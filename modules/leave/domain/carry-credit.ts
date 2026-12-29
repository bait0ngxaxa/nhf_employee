import type { LeaveType } from "@prisma/client";

import { MAX_VACATION_ENTITLEMENT_DAYS } from "@/modules/leave/domain/constants";
import { daysToHalfDays } from "@/modules/leave/domain/half-days";
import { calculateOpeningCarryBalanceHalfDays } from "@/modules/leave/domain/quota-accounting";
import {
    getFirstCarryYear,
    type LeaveCarryEmployee,
} from "@/modules/leave/domain/carry-start-year";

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

/** Unused personal leave is lost, so only vacation can receive a credit (ADR 0006). */
export const CARRY_CREDIT_LEAVE_TYPES = ["VACATION"] as const;

export type CarryCreditLeaveType = (typeof CARRY_CREDIT_LEAVE_TYPES)[number];

/** Personal credits recorded before ADR 0006 stay readable, but never count. */
export type StoredCarryCreditLeaveType = CarryCreditLeaveType | "PERSONAL";

/** The single column shape every computation path loads credits with. */
export const LEAVE_CARRY_CREDIT_CONTRIBUTION_SELECT = {
    leaveType: true,
    year: true,
    halfDays: true,
} as const;

export function isCarryCreditLeaveType(
    leaveType: LeaveType,
): leaveType is CarryCreditLeaveType {
    return (CARRY_CREDIT_LEAVE_TYPES as readonly LeaveType[]).includes(leaveType);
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
    if (!isCarryCreditLeaveType(leaveType)) {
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

/**
 * Vacation carries unused days up to the yearly maximum. Sick and personal
 * leave lose unused days. The debt of every leave type carries over.
 */
function limitCarryHalfDays(
    leaveType: LeaveType,
    totalHalfDays: number,
    carryHalfDays: number,
): number {
    const maxCarryHalfDays = leaveType === "VACATION"
        ? daysToHalfDays(MAX_VACATION_ENTITLEMENT_DAYS) - totalHalfDays
        : 0;
    return Math.min(maxCarryHalfDays, carryHalfDays);
}

/**
 * Opening carry of `targetYear`: the carry derived from earlier leave years
 * plus legacy credits.
 *
 * A row before the employee's first carry year is ignored. Without a row, every
 * year since then was unused. One limit at the end is enough, also across years
 * without a row (ADR 0006).
 */
export function resolveOpeningCarry(input: {
    leaveType: LeaveType;
    totalHalfDays: number;
    targetYear: number;
    employee: LeaveCarryEmployee;
    previousQuota?: PreviousQuotaBalance | null;
    credits: readonly LeaveCarryCreditContribution[];
}): { carryBalanceHalfDays: number; carryCreditHalfDays: number } {
    const { leaveType, totalHalfDays, targetYear, employee, previousQuota, credits } = input;
    const firstCarryYear = getFirstCarryYear(leaveType, employee);
    const carryingQuota = previousQuota && previousQuota.year >= firstCarryYear
        ? previousQuota
        : null;
    const derivedCarryHalfDays = carryingQuota
        ? calculateOpeningCarryBalanceHalfDays({
            totalHalfDays,
            targetYear,
            previousQuota: carryingQuota,
        })
        : Math.max(0, targetYear - firstCarryYear) * totalHalfDays;
    const creditHalfDays = sumCarryCreditHalfDays({
        leaveType,
        targetYear,
        previousQuotaYear: carryingQuota?.year ?? null,
        credits,
    });
    const unlimitedCarryHalfDays = derivedCarryHalfDays + creditHalfDays;
    if (!Number.isSafeInteger(unlimitedCarryHalfDays)) {
        throw new RangeError("ผลคำนวณโควต้าวันลาเกินช่วงจำนวนเต็มที่ปลอดภัย");
    }
    const carryBalanceHalfDays = limitCarryHalfDays(
        leaveType,
        totalHalfDays,
        unlimitedCarryHalfDays,
    );
    return {
        carryBalanceHalfDays,
        // The credit is part of the carry, so it never exceeds it.
        carryCreditHalfDays: Math.max(0, Math.min(creditHalfDays, carryBalanceHalfDays)),
    };
}

export function resolveOpeningCarryBalanceHalfDays(
    input: Parameters<typeof resolveOpeningCarry>[0],
): number {
    return resolveOpeningCarry(input).carryBalanceHalfDays;
}
