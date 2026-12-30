import type { LeaveCarryCredit } from "@prisma/client";

import { runSerializableTransaction } from "@/lib/db/transaction";
import {
    assertLeaveCapabilityScope,
    resolveLeaveCapabilityInTransaction,
} from "@/modules/leave/application/authorization";
import {
    defineLeaveAuditDetails,
    type LeaveCarryCreditChangedField,
} from "@/modules/leave/domain/audit";
import { isCarryCreditLeaveType } from "@/modules/leave/domain/carry-credit";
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
    appendLeaveCarryCreditRevision,
    lockTargetEmployee,
    projectEffectiveEntitlementDaysInTransaction,
    toEffectiveEntitlementDays,
    toLeaveCarryCreditView,
    type LeaveCarryCreditActor,
    type LeaveCarryCreditMutationResult,
} from "./shared";

/** Which stored values a correction changes; empty means an identical retry. */
function getChangedFields(
    current: Pick<LeaveCarryCredit, "halfDays" | "reason">,
    next: Pick<LeaveCarryCredit, "halfDays" | "reason">,
): LeaveCarryCreditChangedField[] {
    const fields: LeaveCarryCreditChangedField[] = [];
    if (current.halfDays !== next.halfDays) fields.push("days");
    if (current.reason !== next.reason) fields.push("reason");
    return fields;
}

/**
 * Correct a mistaken legacy carry credit of the current leave year. There is
 * no hard delete. Past-year records and personal credits recorded before
 * ADR 0006 are read-only.
 *
 * Idempotency: an identical retry (same days and reason) is
 * a no-op without quota writes, revision or audit; any change requires a
 * correction reason and appends one revision row in the same transaction.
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
        const { leaveType } = credit;
        if (!isCarryCreditLeaveType(leaveType)) {
            throw new LeaveCarryCreditError(LEAVE_CARRY_CREDIT_ERROR_MESSAGES.vacationOnly, 400);
        }
        if (credit.year !== year) {
            throw new LeaveCarryCreditError(LEAVE_CARRY_CREDIT_ERROR_MESSAGES.pastYearReadOnly, 400);
        }

        const changedFields = getChangedFields(credit, {
            halfDays,
            reason: data.reason,
        });
        if (changedFields.length === 0) {
            // Read-only: an identical retry writes no quota, revision or audit row.
            const effectiveDays = await projectEffectiveEntitlementDaysInTransaction(tx, {
                employeeId: credit.employeeId,
                employee,
                year,
                leaveType,
                creditHalfDays: credit.halfDays,
            });
            return {
                credit: toLeaveCarryCreditView(credit),
                changed: false,
                effectiveEntitlementBeforeDays: effectiveDays,
                effectiveEntitlementAfterDays: effectiveDays,
            };
        }

        // Same lock order as the grant (ADR 0004): employee row, credit row
        // (and revision), and only then quota rows.
        const updated = await tx.leaveCarryCredit.update({
            where: { id: credit.id },
            data: {
                halfDays,
                reason: data.reason,
                updatedById: userId,
            },
        });
        await appendLeaveCarryCreditRevision(tx, {
            carryCreditId: credit.id,
            halfDays,
            reason: data.reason,
            correctionReason: data.correctionReason,
            changedById: userId,
        });
        const effectiveEntitlementBeforeDays = await projectEffectiveEntitlementDaysInTransaction(tx, {
            employeeId: credit.employeeId,
            employee,
            year,
            leaveType,
            creditHalfDays: credit.halfDays,
        });
        const quotaAfter = await ensureLeaveQuotaForYear(tx, {
            employeeId: credit.employeeId,
            employee,
            year,
            leaveType,
        });
        await reconcileLeaveQuotaForward(tx, quotaAfter, employee);

        const effectiveEntitlementAfterDays = toEffectiveEntitlementDays(quotaAfter);
        await createLeaveCarryCreditAuditInTransaction(
            tx,
            "LEAVE_CARRY_CREDIT_UPDATE",
            {
                userId,
                userEmail: actor.userEmail || `User ${userId}`,
                requestMetadata: actor.requestMetadata,
            },
            defineLeaveAuditDetails("LEAVE_CARRY_CREDIT_UPDATE", {
                before: {
                    effectiveEntitlementDays: effectiveEntitlementBeforeDays,
                    creditDays: halfDaysToDays(credit.halfDays),
                },
                after: {
                    effectiveEntitlementDays: effectiveEntitlementAfterDays,
                    creditDays: data.days,
                },
                metadata: {
                    carryCreditId: credit.id,
                    employeeId: employee.id,
                    employeeName: employee.displayName,
                    leaveType,
                    year,
                    isSelfGrant: credit.isSelfGrant,
                    changedFields,
                    hasCorrectionReason: true,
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
