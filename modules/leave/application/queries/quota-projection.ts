import type { LeaveQuota } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { ALL_LEAVE_TYPES, DEFAULT_LEAVE_QUOTA_HALF_DAYS } from "../../domain/constants";
import {
    LEAVE_CARRY_CREDIT_CONTRIBUTION_SELECT,
    resolveOpeningCarryBalanceHalfDays,
    sumCarryCreditHalfDays,
    type LeaveCarryCreditContribution,
} from "../../domain/carry-credit";
import { halfDaysToDays, toLeaveQuotaDays } from "../../domain/half-days";

type ProjectedLeaveQuota = ReturnType<typeof toLeaveQuotaDays<LeaveQuota>> & {
    /** Legacy carry credits included in this year's opening carry, in days. */
    carryCreditDays: number;
};

/** Mirrors ensureLeaveQuotaForYear without persisting initialization or reconciliation. */
export function projectLeaveQuotas(
    employeeId: number,
    year: number,
    records: readonly LeaveQuota[],
    credits: readonly LeaveCarryCreditContribution[],
): ProjectedLeaveQuota[] {
    return ALL_LEAVE_TYPES.map((leaveType) => {
        const rows = records.filter((row) => row.employeeId === employeeId && row.leaveType === leaveType);
        const current = rows.find((row) => row.year === year);
        const previous = rows.filter((row) => row.year < year).sort((a, b) => b.year - a.year)[0];
        const totalHalfDays = DEFAULT_LEAVE_QUOTA_HALF_DAYS[leaveType];
        const carryCreditHalfDays = sumCarryCreditHalfDays({
            leaveType,
            targetYear: year,
            previousQuotaYear: previous?.year ?? null,
            credits,
        });
        return {
            ...toLeaveQuotaDays({
                id: current?.id ?? `projection-${year}-${leaveType}`,
                employeeId,
                year,
                leaveType,
                totalHalfDays,
                carryBalanceHalfDays: resolveOpeningCarryBalanceHalfDays({
                    leaveType, totalHalfDays, targetYear: year, previousQuota: previous, credits,
                }),
                usedHalfDays: current?.usedHalfDays ?? 0,
            }),
            carryCreditDays: halfDaysToDays(carryCreditHalfDays),
        };
    });
}

export async function loadEmployeeQuotaProjectionInputs(
    employeeId: number,
    year: number,
): Promise<{ records: LeaveQuota[]; credits: LeaveCarryCreditContribution[] }> {
    const [records, credits] = await Promise.all([
        prisma.leaveQuota.findMany({
            where: { employeeId, year: { lte: year } },
        }),
        prisma.leaveCarryCredit.findMany({
            where: { employeeId, year: { lte: year } },
            select: LEAVE_CARRY_CREDIT_CONTRIBUTION_SELECT,
        }),
    ]);
    return { records, credits };
}

export async function getEmployeeLeaveQuotaProjection(
    employeeId: number,
    year: number,
): Promise<ReturnType<typeof projectLeaveQuotas>> {
    const { records, credits } = await loadEmployeeQuotaProjectionInputs(employeeId, year);
    return projectLeaveQuotas(employeeId, year, records, credits);
}
