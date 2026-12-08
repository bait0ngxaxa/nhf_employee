/**
 * Report views. From getLeavePresentationCapabilities: authorized scopes
 * (`assigned` = ASSIGNED, or implied by ALL; `organization` = ALL). The
 * Dashboard user projection narrows `assigned` to "usable" with the assigned
 * relationship (applyLeaveReportRelationship), so the UI never offers an
 * empty "ทีมที่ฉันอนุมัติ".
 */
export interface LeaveReportScopeAvailability {
    readonly assigned: boolean;
    readonly organization: boolean;
}

export interface LeavePresentationCapabilities {
    readonly canReadOwnRequests: boolean;
    readonly canReadAssignedApprovals: boolean;

    readonly canCreateOwnRequests: boolean;
    readonly canCancelOwnRequests: boolean;

    readonly canApproveAssignedRequests: boolean;
    readonly canDecideAssignedCancellations: boolean;

    readonly canRequestOwnNotTaken: boolean;
    readonly canConfirmAssignedNotTaken: boolean;

    readonly canManageApprovers: boolean;
    readonly canManageCarryCredits: boolean;
    readonly canReadLeaveReports: LeaveReportScopeAvailability;
    readonly canExportLeaveReports: LeaveReportScopeAvailability;
    readonly canManageRecovery: boolean;
}
