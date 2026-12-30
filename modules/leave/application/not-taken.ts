import type { LeaveRequest } from "@prisma/client";

import { isActiveEmployeeInTransaction } from "./queries/active-employee-session";
import {
    assertLeaveCapabilityScope,
    canUseLeaveRecoveryOverride,
    resolveLeaveCapabilityInTransaction,
    resolveOptionalLeaveRecoveryCapabilityInTransaction,
    type LeaveAuthorizationContext,
} from "./authorization";
import {
    getEffectiveLeaveApprover,
    getEffectiveLeaveApproverId,
    getLeaveDecisionAuthorization,
    normalizeLeaveRecoveryReason,
    persistLeaveExceptionApprover,
    resolveLeaveExceptionApprover,
} from "./approvals/exception-approver";
import { buildLeaveAuditContext } from "./notifications/audit-details";
import {
    buildConfiguredApproverSnapshot,
    buildLeaveRecipientSnapshot,
    type LeaveNotTakenConfirmedPayload,
    type LeaveNotTakenRequestedPayload,
} from "./notifications/notification-payloads";
import { formatLeaveSummary, getLeaveTypeLabel } from "./notifications/notification-format";
import {
    ACTIVE_LEAVE_APPROVER_USER_SELECT,
    isActiveLeaveApprover,
} from "../domain/approver-eligibility";
import { halfDaysToDays } from "../domain/half-days";
import { reconcileLeaveQuotaForward } from "../domain/quota-entitlement";
import { getLeaveYearFromDateValue } from "../domain/quota-year";
import { isAfterLeaveEnd } from "../domain/utils";
import {
    createLeaveAuditInTransaction,
    lockLeaveRequestRow,
} from "../infrastructure/persistence/transaction";
import { runSerializableTransaction } from "@/lib/db/transaction";
import type { RequestClientMetadata } from "@/lib/network/request-client-metadata";
import { getEmployeeDisplayName } from "@/modules/employee";
import { APP_DASHBOARD_TABS, toDashboardMenuPath } from "@/lib/ssot/routes";
import {
    createForUser,
    markUnreadByReferenceForUser,
} from "@/modules/notification";

const NOT_TAKEN_MESSAGES = {
    requestNotFound: "ไม่พบคำขอลาที่แจ้งไม่ได้ใช้วันลาได้",
    confirmNotFound: "ไม่พบคำขอคืนโควต้าที่รอยืนยัน",
    invalidStatus: "แจ้งไม่ได้ใช้วันลาได้เฉพาะคำขอที่อนุมัติแล้ว",
    tooEarly: "แจ้งไม่ได้ใช้วันลาได้หลังวันสิ้นสุดการลาผ่านไปแล้ว",
    alreadyRequested: "คำขอนี้ถูกแจ้งว่าไม่ได้ใช้วันลาแล้ว",
    forbidden: "คุณไม่มีสิทธิ์ดำเนินการกับคำขอนี้",
    adminOverrideReasonRequired: "กรุณาระบุเหตุผลสำหรับการกู้คืนรายการโดยผู้ดูแลระบบ",
    quotaNotFound: "ไม่สามารถตรวจสอบสิทธิ์ลาของคำขอนี้ได้ กรุณาติดต่อผู้ดูแลระบบ",
    approverUnavailable: "ไม่พบผู้ดำเนินการคืนโควต้าที่พร้อมใช้งาน กรุณาติดต่อผู้ดูแลระบบ",
} as const;

export class LeaveNotTakenError extends Error {
    readonly statusCode: number;

    constructor(message: string, statusCode: number) {
        super(message);
        this.name = "LeaveNotTakenError";
        this.statusCode = statusCode;
    }
}

export interface LeaveNotTakenActor {
    user: {
        id: number;
        role: string;
        email: string;
        name: string | null;
    };
    employeeId: number;
    authorization: LeaveAuthorizationContext;
    requestMetadata: RequestClientMetadata;
}

export interface RequestLeaveNotTakenInput {
    actor: LeaveNotTakenActor;
    leaveId: string;
    note: string;
}

export interface ConfirmLeaveNotTakenInput {
    actor: LeaveNotTakenActor;
    leaveId: string;
    reason?: string | null;
    allowAdminOverride: boolean;
}

export interface LeaveNotTakenResult {
    request: LeaveRequest;
}

export async function requestLeaveNotTaken(
    input: RequestLeaveNotTakenInput,
): Promise<LeaveNotTakenResult> {
    return runSerializableTransaction(async (tx) => {
        if (!await isActiveEmployeeInTransaction(
            tx,
            input.actor.user.id,
            input.actor.employeeId,
        )) {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.forbidden, 403);
        }
        const capabilityAuthorization = assertLeaveCapabilityScope(
            await resolveLeaveCapabilityInTransaction(
                tx,
                input.actor.authorization,
                "leave.request.not_taken",
            ),
            "OWN",
        );
        const userId = capabilityAuthorization.actor.userId;
        const employeeId = capabilityAuthorization.actor.employeeId;
        if (
            userId !== input.actor.user.id
            || employeeId === null
            || employeeId !== input.actor.employeeId
        ) {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.forbidden, 403);
        }

        await lockLeaveRequestRow(tx, input.leaveId);
        const leaveRequest = await tx.leaveRequest.findUnique({
            where: { id: input.leaveId },
            include: {
                employee: { include: { user: { select: { id: true } } } },
                approver: {
                    include: { user: { select: ACTIVE_LEAVE_APPROVER_USER_SELECT } },
                },
                exceptionApprover: {
                    include: { user: { select: ACTIVE_LEAVE_APPROVER_USER_SELECT } },
                },
            },
        });

        if (!leaveRequest || leaveRequest.employeeId !== employeeId) {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.requestNotFound, 404);
        }
        if (leaveRequest.status !== "APPROVED") {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.invalidStatus, 409);
        }
        if (!isAfterLeaveEnd(leaveRequest.endDate)) {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.tooEarly, 400);
        }
        if (leaveRequest.notTakenRequestedAt) {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.alreadyRequested, 409);
        }

        const exceptionApprover = await resolveLeaveExceptionApprover(tx, {
            employeeId: leaveRequest.employeeId,
            originalApprover: leaveRequest.approver,
            existingApprover: leaveRequest.exceptionApprover,
            reuseExisting: false,
        });
        await persistLeaveExceptionApprover(tx, leaveRequest.id, exceptionApprover);
        const requestedAt = new Date();
        const claimedRequest = await tx.leaveRequest.updateMany({
            where: {
                id: leaveRequest.id,
                employeeId,
                status: "APPROVED",
                notTakenRequestedAt: null,
            },
            data: {
                notTakenReason: input.note,
                notTakenRequestedAt: requestedAt,
            },
        });
        if (claimedRequest.count !== 1) {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.alreadyRequested, 409);
        }

        const updatedRequest = {
            ...leaveRequest,
            notTakenReason: input.note,
            notTakenRequestedAt: requestedAt,
            exceptionApproverId: exceptionApprover?.exceptionApproverId ?? null,
            exceptionApproverAssignedAt: exceptionApprover?.assignedAt ?? null,
            exceptionApprover: exceptionApprover && exceptionApprover.exceptionApproverId !== null
                ? exceptionApprover.approver
                : null,
        };
        const leaveSummary = {
            startDate: leaveRequest.startDate.toISOString(),
            endDate: leaveRequest.endDate.toISOString(),
            period: leaveRequest.period,
            durationDays: halfDaysToDays(leaveRequest.durationHalfDays),
        };
        if (exceptionApprover) {
            const payload: LeaveNotTakenRequestedPayload = {
                leaveId: leaveRequest.id,
                employee: buildLeaveRecipientSnapshot(leaveRequest.employee),
                approver: buildConfiguredApproverSnapshot(exceptionApprover.approver),
                leaveType: leaveRequest.leaveType,
                ...leaveSummary,
                note: input.note,
            };

            await tx.notificationOutbox.create({
                data: {
                    type: "LEAVE_NOT_TAKEN_REQUESTED",
                    eventKey: `leave:${leaveRequest.id}:not-taken-requested`,
                    payload: JSON.stringify(payload),
                },
            });
        }
        await createForUser({
            userId,
            type: "LEAVE_NOT_TAKEN_REQUESTED",
            title: "แจ้งไม่ได้ใช้วันลาแล้ว",
            message: `${getLeaveTypeLabel(leaveRequest.leaveType)} ${formatLeaveSummary(leaveSummary)}`,
            actionUrl: toDashboardMenuPath(APP_DASHBOARD_TABS.leaveHistory),
            referenceId: leaveRequest.id,
        }, tx);
        await createLeaveAuditInTransaction(
            tx,
            "LEAVE_REQUEST_NOT_TAKEN_REQUEST",
            leaveRequest.id,
            userId,
            input.actor.user.email,
            input.actor.requestMetadata,
            {
                before: { status: "APPROVED" },
                after: { status: "APPROVED" },
                metadata: {
                    ...buildLeaveAuditContext(leaveRequest, { reason: input.note }),
                    originalApproverId: leaveRequest.approverId,
                    exceptionApproverId: exceptionApprover?.exceptionApproverId ?? null,
                    ...(exceptionApprover
                        ? { exceptionApproverSource: exceptionApprover.source }
                        : {}),
                },
            },
        );

        return { request: updatedRequest };
    });
}

export async function confirmLeaveNotTaken(
    input: ConfirmLeaveNotTakenInput,
): Promise<LeaveNotTakenResult> {
    return runSerializableTransaction(async (tx) => {
        if (!await isActiveEmployeeInTransaction(
            tx,
            input.actor.user.id,
            input.actor.employeeId,
        )) {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.forbidden, 403);
        }
        const recoveryCapabilityAuthorization = input.allowAdminOverride
            && input.actor.authorization.authorizationActor.channel === "DASHBOARD"
            ? await resolveOptionalLeaveRecoveryCapabilityInTransaction(
                tx,
                input.actor.authorization,
            )
            : null;
        const hasRecoveryAuthority = recoveryCapabilityAuthorization !== null
            && canUseLeaveRecoveryOverride(recoveryCapabilityAuthorization);
        const capabilityAuthorization = hasRecoveryAuthority
            ? recoveryCapabilityAuthorization
            : assertLeaveCapabilityScope(
                await resolveLeaveCapabilityInTransaction(
                    tx,
                    input.actor.authorization,
                    "leave.request.not_taken",
                ),
                "ASSIGNED",
            );
        const userId = capabilityAuthorization.actor.userId;
        const managerId = capabilityAuthorization.actor.employeeId;
        if (
            userId !== input.actor.user.id
            || managerId === null
            || managerId !== input.actor.employeeId
        ) {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.forbidden, 403);
        }
        await lockLeaveRequestRow(tx, input.leaveId);
        let leaveRequest = await tx.leaveRequest.findUnique({
            where: { id: input.leaveId },
            include: {
                employee: { include: { user: { select: { id: true } } } },
                approver: {
                    include: { user: { select: ACTIVE_LEAVE_APPROVER_USER_SELECT } },
                },
                exceptionApprover: {
                    include: { user: { select: ACTIVE_LEAVE_APPROVER_USER_SELECT } },
                },
            },
        });

        if (
            !leaveRequest
            || leaveRequest.status !== "APPROVED"
            || !leaveRequest.notTakenRequestedAt
            || leaveRequest.notTakenConfirmedAt
        ) {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.confirmNotFound, 404);
        }

        const decisionAuthorization = getLeaveDecisionAuthorization(
            managerId,
            hasRecoveryAuthority,
            leaveRequest,
        );
        if (decisionAuthorization === "OWNER") {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.forbidden, 403);
        }
        if (hasRecoveryAuthority && decisionAuthorization === "FORBIDDEN") {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.forbidden, 403);
        }

        const recoveryOverride = decisionAuthorization === "RECOVERY_OVERRIDE";
        if (hasRecoveryAuthority && decisionAuthorization === "ASSIGNED_APPROVER") {
            assertLeaveCapabilityScope(
                await resolveLeaveCapabilityInTransaction(
                    tx,
                    input.actor.authorization,
                    "leave.request.not_taken",
                ),
                "ASSIGNED",
            );
        }
        if (!recoveryOverride) {
            const exceptionApprover = await resolveLeaveExceptionApprover(tx, {
                employeeId: leaveRequest.employeeId,
                originalApprover: leaveRequest.approver,
                existingApprover: leaveRequest.exceptionApprover,
                reuseExisting: true,
            });
            if (!exceptionApprover) {
                throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.forbidden, 403);
            }
            if (exceptionApprover.shouldPersist) {
                await persistLeaveExceptionApprover(tx, leaveRequest.id, exceptionApprover);
                const refreshedRequest = await tx.leaveRequest.findUnique({
                    where: { id: leaveRequest.id },
                    include: {
                        employee: { include: { user: { select: { id: true } } } },
                        approver: {
                            include: { user: { select: ACTIVE_LEAVE_APPROVER_USER_SELECT } },
                        },
                        exceptionApprover: {
                            include: { user: { select: ACTIVE_LEAVE_APPROVER_USER_SELECT } },
                        },
                    },
                });
                if (!refreshedRequest) {
                    throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.confirmNotFound, 404);
                }
                leaveRequest = refreshedRequest;
            }

            const currentApprover = getEffectiveLeaveApprover(leaveRequest);
            if (
                getEffectiveLeaveApproverId(leaveRequest) !== managerId
                || !isActiveLeaveApprover(currentApprover)
            ) {
                throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.forbidden, 403);
            }
        }

        const adminOverrideReason = recoveryOverride
            ? requireAdminOverrideReason(input.reason)
            : null;
        const claimedRequest = await tx.leaveRequest.updateMany({
            where: {
                id: leaveRequest.id,
                status: "APPROVED",
                employeeId: { not: managerId },
                ...(recoveryOverride
                    ? {}
                    : leaveRequest.exceptionApproverId !== null
                        ? { exceptionApproverId: managerId }
                        : { approverId: managerId }),
                notTakenRequestedAt: { not: null },
                notTakenConfirmedAt: null,
            },
            data: {
                status: "NOT_TAKEN",
                notTakenConfirmedAt: new Date(),
                notTakenConfirmedById: managerId,
            },
        });
        if (claimedRequest.count !== 1) {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.confirmNotFound, 409);
        }

        const quota = await tx.leaveQuota.findFirst({
            where: {
                employeeId: leaveRequest.employeeId,
                leaveType: leaveRequest.leaveType,
                year: getLeaveYearFromDateValue(leaveRequest.startDate),
            },
        });
        if (!quota) {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.quotaNotFound, 409);
        }

        const updatedQuota = await tx.leaveQuota.update({
            where: { id: quota.id },
            data: { usedHalfDays: { decrement: leaveRequest.durationHalfDays } },
        });
        if (updatedQuota.usedHalfDays < 0) {
            throw new LeaveNotTakenError(NOT_TAKEN_MESSAGES.quotaNotFound, 409);
        }
        await reconcileLeaveQuotaForward(tx, {
            ...quota,
            usedHalfDays: updatedQuota.usedHalfDays,
        }, leaveRequest.employee);
        const updatedRequest = await tx.leaveRequest.findUniqueOrThrow({
            where: { id: leaveRequest.id },
        });

        const currentApprover = getEffectiveLeaveApprover(leaveRequest);
        const effectiveApproverUserId = currentApprover?.user?.id;
        if (effectiveApproverUserId) {
            await markUnreadByReferenceForUser({
                userId: effectiveApproverUserId,
                type: "LEAVE_NOT_TAKEN_REQUESTED",
                referenceId: leaveRequest.id,
            }, tx);
        }

        const payload: LeaveNotTakenConfirmedPayload = {
            leaveId: leaveRequest.id,
            employee: buildLeaveRecipientSnapshot(leaveRequest.employee),
            decisionActorName: recoveryOverride
                ? input.actor.user.name
                : currentApprover
                    ? getEmployeeDisplayName(currentApprover)
                    : null,
            decisionActorRole: capabilityAuthorization.actor.systemRole,
            recoveryOverride,
            leaveType: leaveRequest.leaveType,
            startDate: leaveRequest.startDate.toISOString(),
            endDate: leaveRequest.endDate.toISOString(),
            period: leaveRequest.period,
            durationDays: halfDaysToDays(leaveRequest.durationHalfDays),
        };
        await tx.notificationOutbox.create({
            data: {
                type: "LEAVE_NOT_TAKEN_CONFIRMED",
                eventKey: `leave:${leaveRequest.id}:not-taken-confirmed`,
                payload: JSON.stringify(payload),
            },
        });
        await createLeaveAuditInTransaction(
            tx,
            "LEAVE_REQUEST_NOT_TAKEN_CONFIRM",
            leaveRequest.id,
            userId,
            input.actor.user.email,
            input.actor.requestMetadata,
            {
                before: { status: "APPROVED" },
                after: { status: "NOT_TAKEN" },
                metadata: {
                    ...buildLeaveAuditContext(leaveRequest),
                    // Historical audit key retained for compatibility. Its
                    // value now reflects the explicit recovery decision.
                    adminOverride: recoveryOverride,
                    decision: "CONFIRM_NOT_TAKEN",
                    originalApproverId: leaveRequest.approverId,
                    exceptionApproverId: leaveRequest.exceptionApproverId,
                    ...(adminOverrideReason ? { overrideReason: adminOverrideReason } : {}),
                },
            },
        );

        return { request: updatedRequest };
    });
}

function requireAdminOverrideReason(reason: string | null | undefined): string {
    const normalizedReason = normalizeLeaveRecoveryReason(reason);
    if (!normalizedReason) {
        throw new LeaveNotTakenError(
            NOT_TAKEN_MESSAGES.adminOverrideReasonRequired,
            400,
        );
    }
    return normalizedReason;
}
