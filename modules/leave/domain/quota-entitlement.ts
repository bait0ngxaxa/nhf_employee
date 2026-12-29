import type { LeaveQuota, LeaveType, Prisma } from "@prisma/client";

import { DEFAULT_LEAVE_QUOTA_HALF_DAYS } from "@/modules/leave/domain/constants";
import {
    resolveOpeningCarryBalanceHalfDays,
    type LeaveCarryCreditContribution,
} from "@/modules/leave/domain/carry-credit";
import type { LeaveCarryEmployee } from "@/modules/leave/domain/carry-start-year";
import {
    calculateEffectiveEntitlementHalfDays,
    isCarryForwardLeaveType,
} from "@/modules/leave/domain/quota-accounting";

type EnsureLeaveQuotaInput = {
    employeeId: number;
    /** Read through the same transaction, before any quota row is written. */
    employee: LeaveCarryEmployee;
    year: number;
    leaveType: LeaveType;
};

type QuotaBalanceSnapshot = Pick<
    LeaveQuota,
    "year" | "carryBalanceHalfDays" | "usedHalfDays"
>;

/**
 * `previousQuota` is the latest row before `year`. The stored carry of `year`
 * itself is never an input: it can predate a correction of the hire date.
 */
export function calculateEffectiveEntitlementForYearHalfDays(input: {
    leaveType: LeaveType;
    year: number;
    employee: LeaveCarryEmployee;
    previousQuota?: QuotaBalanceSnapshot | null;
    credits: readonly LeaveCarryCreditContribution[];
}): number {
    const { leaveType, year, employee, previousQuota, credits } = input;
    const totalHalfDays = DEFAULT_LEAVE_QUOTA_HALF_DAYS[leaveType];

    return calculateEffectiveEntitlementHalfDays(
        totalHalfDays,
        resolveOpeningCarryBalanceHalfDays({
            leaveType,
            totalHalfDays,
            targetYear: year,
            employee,
            previousQuota,
            credits,
        }),
    );
}

function getNormalizedQuotaData(
    leaveType: LeaveType,
    carryBalanceHalfDays: number,
): Pick<LeaveQuota, "totalHalfDays" | "carryBalanceHalfDays"> {
    return {
        totalHalfDays: DEFAULT_LEAVE_QUOTA_HALF_DAYS[leaveType],
        carryBalanceHalfDays: isCarryForwardLeaveType(leaveType)
            ? carryBalanceHalfDays
            : 0,
    };
}

/**
 * Explicit locking read (FOR SHARE). Leave mutations run SERIALIZABLE, where
 * InnoDB already turns plain SELECTs into shared locking reads; the explicit
 * clause is defense-in-depth should a caller's isolation level change, so the
 * persisted carry always includes every committed credit (ADR 0004).
 */
export async function loadLeaveCarryCreditsForShare(
    tx: Prisma.TransactionClient,
    employeeId: number,
    leaveType: LeaveType,
): Promise<LeaveCarryCreditContribution[]> {
    if (!isCarryForwardLeaveType(leaveType)) {
        return [];
    }

    const rows = await tx.$queryRaw<Array<{ year: number; halfDays: number }>>`
        SELECT year, halfDays
        FROM leave_carry_credits
        WHERE employeeId = ${employeeId}
            AND leaveType = ${leaveType}
        FOR SHARE
    `;
    return rows.map((row) => ({
        leaveType,
        year: Number(row.year),
        halfDays: Number(row.halfDays),
    }));
}

async function normalizeQuota(
    tx: Prisma.TransactionClient,
    quota: LeaveQuota,
): Promise<LeaveQuota> {
    const normalized = getNormalizedQuotaData(
        quota.leaveType,
        quota.carryBalanceHalfDays,
    );
    if (
        quota.totalHalfDays === normalized.totalHalfDays
        && quota.carryBalanceHalfDays === normalized.carryBalanceHalfDays
    ) {
        return quota;
    }

    return tx.leaveQuota.update({
        where: { id: quota.id },
        data: normalized,
    });
}

export async function ensureLeaveQuotaForYear(
    tx: Prisma.TransactionClient,
    input: EnsureLeaveQuotaInput,
): Promise<LeaveQuota> {
    const { employeeId, employee, year, leaveType } = input;
    const totalHalfDays = DEFAULT_LEAVE_QUOTA_HALF_DAYS[leaveType];
    const previousQuota = isCarryForwardLeaveType(leaveType)
        ? await tx.leaveQuota.findFirst({
            where: {
                employeeId,
                leaveType,
                year: { lt: year },
            },
            orderBy: { year: "desc" },
        })
        : null;
    const normalizedPreviousQuota = previousQuota
        ? await normalizeQuota(tx, previousQuota)
        : null;
    const credits = await loadLeaveCarryCreditsForShare(tx, employeeId, leaveType);
    const carryBalanceHalfDays = resolveOpeningCarryBalanceHalfDays({
        leaveType,
        totalHalfDays,
        targetYear: year,
        employee,
        previousQuota: normalizedPreviousQuota,
        credits,
    });

    return tx.leaveQuota.upsert({
        where: {
            employeeId_year_leaveType: {
                employeeId,
                year,
                leaveType,
            },
        },
        update: {
            totalHalfDays,
            carryBalanceHalfDays,
        },
        create: {
            employeeId,
            year,
            leaveType,
            totalHalfDays,
            carryBalanceHalfDays,
            usedHalfDays: 0,
        },
    });
}

export async function reconcileLeaveQuotaForward(
    tx: Prisma.TransactionClient,
    changedQuota: LeaveQuota,
    employee: LeaveCarryEmployee,
): Promise<void> {
    let previousQuota = await normalizeQuota(tx, changedQuota);
    if (!isCarryForwardLeaveType(previousQuota.leaveType)) {
        return;
    }

    const futureQuotas = await tx.leaveQuota.findMany({
        where: {
            employeeId: previousQuota.employeeId,
            leaveType: previousQuota.leaveType,
            year: { gt: previousQuota.year },
        },
        orderBy: { year: "asc" },
    });
    if (futureQuotas.length === 0) {
        return;
    }
    const credits = await loadLeaveCarryCreditsForShare(
        tx,
        previousQuota.employeeId,
        previousQuota.leaveType,
    );

    for (const futureQuota of futureQuotas) {
        const totalHalfDays = DEFAULT_LEAVE_QUOTA_HALF_DAYS[futureQuota.leaveType];
        const carryBalanceHalfDays = resolveOpeningCarryBalanceHalfDays({
            leaveType: futureQuota.leaveType,
            totalHalfDays,
            targetYear: futureQuota.year,
            employee,
            previousQuota,
            credits,
        });
        const isAlreadyReconciled =
            futureQuota.totalHalfDays === totalHalfDays
            && futureQuota.carryBalanceHalfDays === carryBalanceHalfDays;

        previousQuota = isAlreadyReconciled
            ? futureQuota
            : await tx.leaveQuota.update({
                where: { id: futureQuota.id },
                data: {
                    totalHalfDays,
                    carryBalanceHalfDays,
                },
            });
    }
}
