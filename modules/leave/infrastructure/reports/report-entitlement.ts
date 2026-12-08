import type { LeaveQuota, LeaveType, Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { ALL_LEAVE_TYPES } from "@/modules/leave/domain/constants";
import { halfDaysToDays, signedHalfDaysToDays } from "@/modules/leave/domain/half-days";
import { calculateEffectiveEntitlementForYearHalfDays } from "@/modules/leave/domain/quota-entitlement";
import {
    LEAVE_CARRY_CREDIT_CONTRIBUTION_SELECT,
    type LeaveCarryCreditContribution,
} from "@/modules/leave/domain/carry-credit";
import type {
    LeaveReportCarryCredit,
    LeaveReportQuota,
} from "@/modules/leave/infrastructure/reports/report-types";

/**
 * Shared report entitlement path: quota rows plus legacy carry credits go
 * through calculateEffectiveEntitlementForYearHalfDays, in parity with the
 * quota projection (ADR 0004/0005).
 */

export function createEmployeeReportSelect(year: number) {
    return {
        id: true,
        firstName: true,
        lastName: true,
        nickname: true,
        position: true,
        dept: { select: { name: true } },
        leaveQuotas: {
            where: { year: { lte: year } },
            select: {
                leaveType: true,
                year: true,
                totalHalfDays: true,
                carryBalanceHalfDays: true,
                usedHalfDays: true,
            },
        },
    } as const;
}

export type LeaveReportQuotaSnapshot = Pick<
    LeaveQuota,
    | "leaveType"
    | "year"
    | "totalHalfDays"
    | "carryBalanceHalfDays"
    | "usedHalfDays"
>;

export function toLeaveReportQuotaDays(
    quotas: readonly LeaveReportQuotaSnapshot[],
    year: number,
    credits: readonly LeaveCarryCreditContribution[],
): LeaveReportQuota[] {
    const halfDays = toLeaveReportQuotaHalfDays(quotas, year, credits);
    return ALL_LEAVE_TYPES.map((leaveType) => ({
        leaveType,
        effectiveTotalDays: signedHalfDaysToDays(halfDays[leaveType]),
    }));
}

/** Effective entitlement per leave type in half-days; the single report resolver path. */
export function toLeaveReportQuotaHalfDays(
    quotas: readonly LeaveReportQuotaSnapshot[],
    year: number,
    credits: readonly LeaveCarryCreditContribution[],
): Record<LeaveType, number> {
    const latestByType = new Map<LeaveType, LeaveReportQuotaSnapshot>();
    for (const quota of quotas) {
        const currentLatest = latestByType.get(quota.leaveType);
        if (!currentLatest || quota.year > currentLatest.year) {
            latestByType.set(quota.leaveType, quota);
        }
    }

    const entries = ALL_LEAVE_TYPES.map((leaveType) => [
        leaveType,
        calculateEffectiveEntitlementForYearHalfDays({
            leaveType,
            year,
            latestQuota: latestByType.get(leaveType),
            credits,
        }),
    ] as const);
    return Object.fromEntries(entries) as Record<LeaveType, number>;
}

export type ReportEmployeeCarryCredits = {
    contributions: LeaveCarryCreditContribution[];
    reportCredits: LeaveReportCarryCredit[];
};

/**
 * One credit query and one creator query for every reported employee,
 * grouped in memory to avoid N+1.
 */
export async function loadReportCarryCredits(
    employeeIds: readonly number[],
    year: number,
    client: Prisma.TransactionClient = prisma,
): Promise<Map<number, ReportEmployeeCarryCredits>> {
    const creditsByEmployee = new Map<number, ReportEmployeeCarryCredits>();
    if (employeeIds.length === 0) {
        return creditsByEmployee;
    }

    const credits = await client.leaveCarryCredit.findMany({
        where: { employeeId: { in: [...employeeIds] }, year: { lte: year } },
        select: {
            employeeId: true,
            ...LEAVE_CARRY_CREDIT_CONTRIBUTION_SELECT,
            referenceNo: true,
            createdById: true,
            isSelfGrant: true,
            createdAt: true,
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const creatorIds = Array.from(new Set(credits.map(({ createdById }) => createdById)));
    const creators = creatorIds.length === 0
        ? []
        : await client.user.findMany({
            where: { id: { in: creatorIds } },
            select: { id: true, name: true },
        });
    const creatorNames = new Map(creators.map(({ id, name }) => [id, name]));

    for (const credit of credits) {
        const entry = creditsByEmployee.get(credit.employeeId)
            ?? { contributions: [], reportCredits: [] };
        entry.contributions.push({
            leaveType: credit.leaveType,
            year: credit.year,
            halfDays: credit.halfDays,
        });
        entry.reportCredits.push({
            leaveType: credit.leaveType,
            year: credit.year,
            days: halfDaysToDays(credit.halfDays),
            referenceNo: credit.referenceNo,
            createdByName: creatorNames.get(credit.createdById) ?? null,
            createdAt: credit.createdAt,
            isSelfGrant: credit.isSelfGrant,
        });
        creditsByEmployee.set(credit.employeeId, entry);
    }
    return creditsByEmployee;
}
