import type { AuditAction } from "@prisma/client";

import type { AuditDetails } from "@/modules/audit";

export interface LeaveAuditContext extends Record<string, unknown> {
    leaveRequestId: string;
    employeeId?: number;
    employeeName?: string;
    leaveType: "SICK" | "PERSONAL" | "VACATION";
    startDate: string;
    endDate: string;
    period: "FULL_DAY" | "MORNING" | "AFTERNOON";
    durationDays: number;
    attachmentCount?: number;
    reason?: string | null;
}

export interface LeaveCreateAuditDetails extends AuditDetails {
    after: Record<string, unknown> & { status: string };
    metadata: LeaveAuditContext;
}

export interface LeaveMutationAuditDetails extends AuditDetails {
    before: Record<string, unknown> & { status: string };
    after: Record<string, unknown> & {
        status: string;
        reason?: string | null;
    };
    metadata: LeaveAuditContext & {
        decision?: string;
        adminOverride?: boolean;
        overrideReason?: string;
        originalApproverId?: number | null;
        exceptionApproverId?: number | null;
        exceptionApproverSource?: string;
    };
}

/**
 * Special-reason amendments are personal explanations visible only through
 * Leave ownership/approver boundaries. The generic audit trail records that a
 * change happened, never the explanation text itself.
 */
export type LeaveSpecialReasonChangeType = "ADDED" | "UPDATED";

export interface LeaveSpecialReasonAuditDetails extends AuditDetails {
    before: { status: "PENDING"; hasSpecialReason: boolean; specialReason?: never };
    after: { status: "PENDING"; hasSpecialReason: true; specialReason?: never };
    metadata: LeaveAuditContext & {
        changedField: "specialReason";
        changeType: LeaveSpecialReasonChangeType;
    };
}

export interface EmployeeApproverAuditDetails extends AuditDetails {
    before: {
        managerId: number | null;
        managerName: string | null;
    };
    after: {
        managerId: number | null;
        managerName: string | null;
    };
    metadata: {
        employeeId: number;
        employeeName: string;
        previousApproverId: number | null;
        previousApproverName: string | null;
        newApproverId: number | null;
        newApproverName: string | null;
    };
}

/**
 * Legacy carry credit audit records keep the HR verification trail (days,
 * reference number, reason and self-grant flag) because a correction
 * overwrites the stored record. Day values are signed where they describe an
 * effective entitlement, which may already be negative.
 */
export type LeaveCarryCreditLeaveType = "PERSONAL" | "VACATION";

export interface LeaveCarryCreditAuditContext extends Record<string, unknown> {
    carryCreditId: string;
    employeeId: number;
    employeeName: string;
    leaveType: LeaveCarryCreditLeaveType;
    year: number;
    isSelfGrant: boolean;
}

export interface LeaveCarryCreditGrantAuditDetails extends AuditDetails {
    before: { effectiveEntitlementDays: number };
    after: {
        effectiveEntitlementDays: number;
        creditDays: number;
        referenceNo: string;
        reason: string;
    };
    metadata: LeaveCarryCreditAuditContext;
}

export interface LeaveCarryCreditValueSnapshot extends Record<string, unknown> {
    effectiveEntitlementDays: number;
    creditDays: number;
    referenceNo: string;
    reason: string;
}

export interface LeaveCarryCreditUpdateAuditDetails extends AuditDetails {
    before: LeaveCarryCreditValueSnapshot;
    after: LeaveCarryCreditValueSnapshot;
    metadata: LeaveCarryCreditAuditContext & {
        correctionReason: string;
        isSelfCorrection: boolean;
    };
}

interface LeaveAuditDetailsByAction {
    LEAVE_REQUEST_CREATE: LeaveCreateAuditDetails;
    LEAVE_REQUEST_SPECIAL_REASON_UPDATE: LeaveSpecialReasonAuditDetails;
    LEAVE_REQUEST_APPROVE: LeaveMutationAuditDetails;
    LEAVE_REQUEST_REJECT: LeaveMutationAuditDetails;
    LEAVE_REQUEST_CANCEL: LeaveMutationAuditDetails;
    LEAVE_REQUEST_CANCELLATION_REQUEST: LeaveMutationAuditDetails;
    LEAVE_REQUEST_CANCELLATION_CONFIRM: LeaveMutationAuditDetails;
    LEAVE_REQUEST_NOT_TAKEN_REQUEST: LeaveMutationAuditDetails;
    LEAVE_REQUEST_NOT_TAKEN_CONFIRM: LeaveMutationAuditDetails;
    EMPLOYEE_UPDATE: EmployeeApproverAuditDetails;
    LEAVE_CARRY_CREDIT_GRANT: LeaveCarryCreditGrantAuditDetails;
    LEAVE_CARRY_CREDIT_UPDATE: LeaveCarryCreditUpdateAuditDetails;
}

export type LeaveContractedAuditAction = keyof LeaveAuditDetailsByAction & AuditAction;

export type LeaveAuditDetailsFor<Action extends LeaveContractedAuditAction> =
    LeaveAuditDetailsByAction[Action];

export function defineLeaveAuditDetails<Action extends LeaveContractedAuditAction>(
    _action: Action,
    details: LeaveAuditDetailsFor<Action>,
): LeaveAuditDetailsFor<Action> {
    return details;
}
