import type { LeavePresentationCapabilities } from "./types";

type LeaveReportCapabilities = Pick<
    LeavePresentationCapabilities,
    "canReadLeaveReports" | "canExportLeaveReports"
>;

/**
 * Report tab visibility (ADR 0005). Organization authority (ALL) always shows
 * the tab. ASSIGNED authority, which every approver holds by domain default,
 * shows it only when an assigned relationship exists, so employees who never
 * approved anyone do not see an empty report.
 */
export function canViewLeaveReports(
    capabilities: LeaveReportCapabilities,
    hasAssignedReportRelationship: boolean,
): boolean {
    const { canReadLeaveReports: read, canExportLeaveReports: exportable } = capabilities;
    if (read.organization || exportable.organization) {
        return true;
    }
    return (read.assigned || exportable.assigned) && hasAssignedReportRelationship;
}
