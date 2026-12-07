import { runSerializableTransaction } from "@/lib/db/transaction";
import {
    assertLeaveCapabilityScope,
    resolveLeaveCapabilityInTransaction,
} from "@/modules/leave/application/authorization";
import { defineLeaveAuditDetails } from "@/modules/leave/domain/audit";
import { daysToHalfDays, halfDaysToDays } from "@/modules/leave/domain/half-days";
import {
    ensureLeaveQuotaForYear,
    reconcileLeaveQuotaForward,
} from "@/modules/leave/domain/quota-entitlement";
import { getCurrentLeaveYear } from "@/modules/leave/domain/quota-year";
import { createLeaveCarryCreditAuditInTransaction } from "@/modules/leave/infrastructure/persistence/transaction";
import {
    leaveCarryCreditUpdateSchema,
    type LeaveCarryCreditUpdateInput,
} from "@/modules/leave/schemas/carry-credit";

import {
    LEAVE_CARRY_CREDIT_CAPABILITY,
    LEAVE_CARRY_CREDIT_ERROR_MESSAGES,
    LeaveCarryCreditError,
    lockTargetEmployee,
    toCarryCreditLeaveType,
    toEffectiveEntitlementDays,
    toLeaveCarryCreditView,
    type LeaveCarryCreditActor,
    type LeaveCarryCreditMutationResult,
} from "./shared";

/**
 * Correct a mistaken legacy carry credit of the current leave year. There is
 * no hard delete and past-year records are read-only.
 *
 * Idempotency: an identical retry (same days, reference number and reason) is
 * a no-op without quota writes or audit; any change requires a correction reason.
 */
export async function updateLeaveCarryCredit(
    actor: LeaveCarryCreditActor,
    input: LeaveCarryCreditUpdateInput,
    now: Date = new Date(),
): Promise<LeaveCarryCreditMutationResult> {
    const parsed = leaveCarryCreditUpdateSchema.safeParse(input);
    if (!parsed.success) {
        throw new LeaveCarryCreditError(
            parsed.error.issues[0]?.message ?? LEAVE_CARRY_CREDIT_ERROR_MESSAGES.failed,
            400,
        );
    }
    const data = parsed.data;
    const halfDays = daysToHalfDays(data.days);

    return runSerializableTransaction(async (tx) => {
        const authorization = assertLeaveCapabilityScope(
            await resolveLeaveCapabilityInTransaction(
                tx,
                actor.authorization,
                LEAVE_CARRY_CREDIT_CAPABILITY,
            ),
            "ALL",
        );
        const { userId, employeeId: actorEmployeeId } = authorization.actor;
        const year = getCurrentLeaveYear(now);

        const located = await tx.leaveCarryCredit.findUnique({
            where: { id: data.carryCreditId },
            select: { employeeId: true },
        });
        if (!located) {
            throw new LeaveCarryCreditError(LEAVE_CARRY_CREDIT_ERROR_MESSAGES.creditNotFound, 404);
        }
        const employee = await lockTargetEmployee(tx, located.employeeId);
        // Re-read under the employee lock so concurrent corrections serialize.
        const credit = await tx.leaveCarryCredit.findUnique({
            where: { id: data.carryCreditId },
        });
        if (!credit || credit.employeeId !== employee.id) {
            throw new LeaveCarryCreditError(LEAVE_CARRY_CREDIT_ERROR_MESSAGES.creditNotFound, 404);
        }
        if (credit.year !== year) {
            throw new LeaveCarryCreditError(LEAVE_CARRY_CREDIT_ERROR_MESSAGES.pastYearReadOnly, 400);
        }

        const quotaKey = { employeeId: credit.employeeId, year, leaveType: credit.leaveType };
        const isUnchanged = credit.halfDays === halfDays
            && credit.referenceNo === data.referenceNo
            && credit.reason === data.reason;
        if (isUnchanged) {
            const quota = await ensureLeaveQuotaForYear(tx, quotaKey);
            const effectiveDays = toEffectiveEntitlementDays(quota);
            return {
                credit: toLeaveCarryCreditView(credit),
                changed: false,
                effectiveEntitlementBeforeDays: effectiveDays,
                effectiveEntitlementAfterDays: effectiveDays,
            };
        }

        const quotaBefore = await ensureLeaveQuotaForYear(tx, quotaKey);
        const updated = await tx.leaveCarryCredit.update({
            where: { id: credit.id },
            data: {
                halfDays,
                referenceNo: data.referenceNo,
                reason: data.reason,
                updatedById: userId,
            },
        });
        const quotaAfter = await ensureLeaveQuotaForYear(tx, quotaKey);
        await reconcileLeaveQuotaForward(tx, quotaAfter);

        const effectiveEntitlementBeforeDays = toEffectiveEntitlementDays(quotaBefore);
        const effectiveEntitlementAfterDays = toEffectiveEntitlementDays(quotaAfter);
        await createLeaveCarryCreditAuditInTransaction(
            tx,
            "LEAVE_CARRY_CREDIT_UPDATE",
            { userId, userEmail: actor.userEmail || `User ${userId}` },
            defineLeaveAuditDetails("LEAVE_CARRY_CREDIT_UPDATE", {
                before: {
                    effectiveEntitlementDays: effectiveEntitlementBeforeDays,
                    creditDays: halfDaysToDays(credit.halfDays),
                    referenceNo: credit.referenceNo,
                    reason: credit.reason,
                },
                after: {
                    effectiveEntitlementDays: effectiveEntitlementAfterDays,
                    creditDays: data.days,
                    referenceNo: data.referenceNo,
                    reason: data.reason,
                },
                metadata: {
                    carryCreditId: credit.id,
                    employeeId: employee.id,
                    employeeName: employee.displayName,
                    leaveType: toCarryCreditLeaveType(credit.leaveType),
                    year,
                    isSelfGrant: credit.isSelfGrant,
                    correctionReason: data.correctionReason,
                    isSelfCorrection: actorEmployeeId === credit.employeeId,
                },
            }),
        );

        return {
            credit: toLeaveCarryCreditView(updated),
            changed: true,
            effectiveEntitlementBeforeDays,
            effectiveEntitlementAfterDays,
        };
    });
}
