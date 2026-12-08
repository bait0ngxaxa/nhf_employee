import type {
    LeavePresentationCapabilities,
    LeaveReportScopeAvailability,
} from "./types";

type LeaveReportCapabilities = Pick<
    LeavePresentationCapabilities,
    "canReadLeaveReports" | "canExportLeaveReports"
>;

function withRelationship(
    availability: LeaveReportScopeAvailability,
    hasAssignedReportRelationship: boolean,
): LeaveReportScopeAvailability {
    return Object.freeze({
        assigned: availability.assigned && hasAssignedReportRelationship,
        organization: availability.organization,
    });
}

/**
 * Turns the authorized report scopes into usable report views (ADR 0005).
 * Every employee holds ASSIGNED by domain default, so the ASSIGNED view is
 * offered only with an assigned relationship (a request submitted to the
 * employee as approver, or a subordinate); otherwise it would always be an
 * empty team. ALL stays as authorized. Presentation only: the report routes
 * still resolve and enforce the capability for every request.
 */
export function applyLeaveReportRelationship(
    capabilities: LeavePresentationCapabilities,
    hasAssignedReportRelationship: boolean,
): LeavePresentationCapabilities {
    return Object.freeze({
        ...capabilities,
        canReadLeaveReports: withRelationship(capabilities.canReadLeaveReports, hasAssignedReportRelationship),
        canExportLeaveReports: withRelationship(capabilities.canExportLeaveReports, hasAssignedReportRelationship),
    });
}

/** Report tab visibility: any usable read or export view. */
export function canViewLeaveReports(capabilities: LeaveReportCapabilities): boolean {
    const { canReadLeaveReports: read, canExportLeaveReports: exportable } = capabilities;
    return read.assigned || read.organization || exportable.assigned || exportable.organization;
}
