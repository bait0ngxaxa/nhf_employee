// Route-facing schemas and validation errors.
export {
    leaveActionSchema,
    leaveAttachmentIdParamSchema,
    leaveCancelSchema,
    leaveCancellationDecisionSchema,
    leaveRequestIdParamSchema,
} from "./schemas/leave";
export { leaveApproverAssignmentsSchema } from "./schemas/approvers";
export { LEAVE_APPROVER_ASSIGNMENTS_MAX } from "./domain/constants";
export {
    LEAVE_CARRY_CREDIT_LIMITS,
    leaveCarryCreditGrantSchema,
    leaveCarryCreditUpdateSchema,
} from "./schemas/carry-credit";

// Route-facing application use cases, queries, and errors.
export { assertLeaveRequestBodySize } from "./application/requests/request-input";
export {
    LeaveApprovalError,
    decideLeaveRequest,
} from "./application/approvals/decision";
export {
    getActionableLeaveApprovalWhere,
    getApproverHistoryReportWhere,
    getCurrentEmployeeLeaveProjection,
    getAssignedLeaveApproverWhere,
    getLiffLeaveRelationshipProjection,
    parseLeaveApprovalPage,
} from "./application/approvals/approval-queries";
export type {
    CurrentEmployeeLeaveProjection,
    LiffLeaveRelationshipProjection,
} from "./application/approvals/approval-queries";
export { getLeaveApprovalList } from "./application/approvals/approval-list";
export {
    ApproverAssignmentError,
    assignLeaveApprovers,
} from "./application/approvals/approver-assignment";
export { getLeaveApproverEmployees } from "./application/approvals/approver-queries";
export {
    getEmployeeLeaveOffboardingBlockers,
} from "./application/approvals/offboarding-responsibilities";
export {
    dispatchCurrentLeaveAction,
} from "./application/approvals/current-action-recipient";
export {
    LeaveCancellationError,
    cancelLeaveRequest,
    confirmLeaveCancellation,
    rejectLeaveCancellation,
} from "./application/cancellation/cancellation";
export {
    getAuthorizedLeaveAttachment,
    getAuthorizedLeaveAttachmentForViewer,
    getAuthorizedLeaveDetail,
    getEmployeeLeaveProfile,
} from "./application/queries";
export { getAdminLeaveRecoveryData } from "./application/recovery";
export {
    parseApproverLeaveHistoryFilters,
    parseEmployeeLeaveHistoryFilters,
} from "./application/queries/history-filters";

// Central authorization adapter for registered Leave capabilities.
export {
    assertLeaveCapability,
    assertLeaveCapabilityScope,
    buildLeaveAuthorizationActor,
    buildLeaveAuthorizationContext,
    canUseLeaveRecoveryOverride,
    canUseLeaveAdminRecoveryOverride,
    getLeavePresentationCapabilities,
    LEAVE_CAPABILITIES,
    defaultLeaveScopes,
    resolveLeaveCapability,
    resolveLeaveCapabilityInTransaction,
} from "./application/authorization";
export { inspectLeaveEffectiveAccess } from "./application/effective-access";
export {
    applyLeaveReportRelationship,
    canViewLeaveReports,
} from "./application/report-visibility";
export type {
    LeaveAuthorizationActor,
    LeaveAuthorizationChannel,
    LeaveAuthorizationContext,
    LeaveCapabilityAuthorization,
    LeaveCapability,
} from "./application/authorization";
export { LeaveCapabilityDeniedError } from "./application/authorization";
export type {
    LeavePresentationCapabilities,
    LeaveReportScopeAvailability,
} from "./application/types";

// Server-owned holiday reads.
export { holidayContent } from "./domain/holiday-snapshot";
export { activeHolidaySnapshot, historicalHolidaySnapshot, holidayStatus } from "./infrastructure/holidays/snapshots";

// HTTP adapters and response serializers used by the existing route families.
export { getHolidayReferenceResponse } from "./server/holiday-reference-api";
export {
    enforceLeaveJsonBodySize,
    readLeaveJsonBody,
} from "./server/http";
export {
    createLeaveRequestErrorResponse,
    handleLeaveRequestSubmission,
} from "./server/request-api";
export {
    handleLeaveCarryCreditGrant,
    handleLeaveCarryCreditOverview,
    handleLeaveCarryCreditPreview,
    handleLeaveCarryCreditUpdate,
} from "./server/carry-credit-api";
export {
    handleLeaveReportAnalytics,
    handleLeaveReportExport,
} from "./server/report-api";
export type { LeaveReportExportAuditEvent } from "./server/report-api";
export {
    handleLeaveNotTakenConfirmation,
    handleLeaveNotTakenRequest,
} from "./server/not-taken-api";
export {
    toLiffEmployeeLeaveRequest,
    toLiffLeaveApprovalItem,
    toLiffLeaveMutationResponse,
    toLiffLeaveQuota,
    toLiffLeaveRequestDetail,
} from "./server/liff-serialization";

// Report and attachment delivery contracts. Implementations remain private.
export { cleanupOrphanedLeaveAttachments } from "./infrastructure/attachments/cleanup-orphans";
export { leaveAttachmentHeaders } from "./infrastructure/attachments/headers";
export { readLeaveAttachment } from "./infrastructure/attachments/storage";

// Notification/outbox dispatch contracts consumed by platform delivery.
export {
    sendLeaveCancellationRequestedNotifications,
    sendLeaveCancelledAfterApprovalNotifications,
    sendLeaveCancelledNotifications,
    sendLeaveNotTakenConfirmedNotifications,
    sendLeaveNotTakenRequestedNotifications,
    sendLeaveResultNotifications,
} from "./application/notifications/notifications";
export {
    parseLeaveActionPayload,
    parseLeaveCancellationRequestedPayload,
    parseLeaveCancelledAfterApprovalPayload,
    parseLeaveCancelledPayload,
    parseLeaveNotTakenConfirmedPayload,
    parseLeaveNotTakenRequestedPayload,
    parseLeaveResultPayload,
} from "./application/notifications/notification-payloads";
export {
    dispatchLeaveLineOutbox,
    enqueueLeaveLineNotification,
} from "./infrastructure/notifications/line";

// Public Leave domain contracts required by server/platform consumers.
export { getCurrentLeaveYear } from "./domain/quota-year";
export {
    getApproverLeaveActions,
    getEmployeeLeaveActions,
} from "./domain/action-availability";
export { toLeaveRequestDays } from "./domain/half-days";

export { getEmployeeLeaveQuotaProjection } from "./application/queries/quota-projection";
export { parseLeaveQueryYear } from "./schemas/query-year";

export { handleLeaveSpecialReasonAmendment } from "./server/special-reason-api";
