/**
 * Report views the actor may open. `assigned` is the approver's own team
 * (ASSIGNED, or implied by ALL); `organization` requires a central ALL grant.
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
