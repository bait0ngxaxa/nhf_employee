import { runSerializableTransaction, hasPrismaErrorCode } from "@/lib/db/transaction";
import {
    assertLeaveCapabilityScope,
    resolveLeaveCapabilityInTransaction,
} from "@/modules/leave/application/authorization";
import { defineLeaveAuditDetails } from "@/modules/leave/domain/audit";
import { daysToHalfDays } from "@/modules/leave/domain/half-days";
import {
    ensureLeaveQuotaForYear,
    reconcileLeaveQuotaForward,
} from "@/modules/leave/domain/quota-entitlement";
import { getCurrentLeaveYear } from "@/modules/leave/domain/quota-year";
import { createLeaveCarryCreditAuditInTransaction } from "@/modules/leave/infrastructure/persistence/transaction";
import {
    leaveCarryCreditGrantSchema,
    type LeaveCarryCreditGrantInput,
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

/**
 * Add a verified legacy carry credit for one employee and leave type in the
 * current leave year (ADR 0004).
 *
 * Idempotency: the unique (employeeId, leaveType) constraint makes a retried
 * or double-submitted grant a deterministic 409 with no second credit,
 * revision, quota change or audit row. Corrections go through
 * updateLeaveCarryCredit. The initial revision (correctionReason = null) is
 * written in the same transaction as the credit.
 */
export async function grantLeaveCarryCredit(
    actor: LeaveCarryCreditActor,
    input: LeaveCarryCreditGrantInput,
    now: Date = new Date(),
): Promise<LeaveCarryCreditMutationResult> {
    const parsed = leaveCarryCreditGrantSchema.safeParse(input);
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

        const employee = await lockTargetEmployee(tx, data.employeeId);
        if (employee.status !== "ACTIVE") {
            throw new LeaveCarryCreditError(LEAVE_CARRY_CREDIT_ERROR_MESSAGES.employeeInactive, 400);
        }
        const existing = await tx.leaveCarryCredit.findUnique({
            where: {
                employeeId_leaveType: {
                    employeeId: data.employeeId,
                    leaveType: data.leaveType,
                },
            },
            select: { id: true },
        });
        if (existing) {
            throw new LeaveCarryCreditError(LEAVE_CARRY_CREDIT_ERROR_MESSAGES.duplicate, 409);
        }

        // Lock order (ADR 0004): employee row, then the credit (and revision)
        // insert, and only then any quota row. Under SERIALIZABLE even a plain
        // quota read takes a shared lock, so the quota rows are not touched
        // before the insert: a concurrent approval that holds a shared gap lock
        // on leave_carry_credits and waits for the quota row can always finish
        // first instead of forming a lock cycle with this insert.
        const isSelfGrant = actorEmployeeId === data.employeeId;
        const credit = await tx.leaveCarryCredit.create({
            data: {
                employeeId: data.employeeId,
                leaveType: data.leaveType,
                year,
                halfDays,
                reason: data.reason,
                createdById: userId,
                isSelfGrant,
            },
        }).catch((error: unknown) => {
            if (hasPrismaErrorCode(error, "P2002")) {
                throw new LeaveCarryCreditError(LEAVE_CARRY_CREDIT_ERROR_MESSAGES.duplicate, 409);
            }
            throw error;
        });
        await appendLeaveCarryCreditRevision(tx, {
            carryCreditId: credit.id,
            halfDays,
            reason: data.reason,
            correctionReason: null,
            changedById: userId,
        });

        // The insert does not change quota rows, so projecting them without
        // the new credit gives the entitlement before this grant.
        const effectiveEntitlementBeforeDays = await projectEffectiveEntitlementDaysInTransaction(tx, {
            employeeId: data.employeeId,
            employee,
            year,
            leaveType: data.leaveType,
            creditHalfDays: null,
        });
        const quotaAfter = await ensureLeaveQuotaForYear(tx, {
            employeeId: data.employeeId,
            employee,
            year,
            leaveType: data.leaveType,
        });
        await reconcileLeaveQuotaForward(tx, quotaAfter, employee);

        const effectiveEntitlementAfterDays = toEffectiveEntitlementDays(quotaAfter);
        await createLeaveCarryCreditAuditInTransaction(
            tx,
            "LEAVE_CARRY_CREDIT_GRANT",
            {
                userId,
                userEmail: actor.userEmail || `User ${userId}`,
                requestMetadata: actor.requestMetadata,
            },
            defineLeaveAuditDetails("LEAVE_CARRY_CREDIT_GRANT", {
                before: { effectiveEntitlementDays: effectiveEntitlementBeforeDays },
                after: {
                    effectiveEntitlementDays: effectiveEntitlementAfterDays,
                    creditDays: data.days,
                },
                metadata: {
                    carryCreditId: credit.id,
                    employeeId: employee.id,
                    employeeName: employee.displayName,
                    leaveType: data.leaveType,
                    year,
                    isSelfGrant,
                },
            }),
        );

        return {
            credit: toLeaveCarryCreditView(credit),
            changed: true,
            effectiveEntitlementBeforeDays,
            effectiveEntitlementAfterDays,
        };
    });
}
