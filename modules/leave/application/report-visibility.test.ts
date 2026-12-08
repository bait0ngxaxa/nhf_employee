import { describe, expect, it } from "vitest";

import { applyLeaveReportRelationship, canViewLeaveReports } from "./report-visibility";
import type { LeavePresentationCapabilities } from "./types";

const NONE = { assigned: false, organization: false } as const;
const ASSIGNED = { assigned: true, organization: false } as const;
// ALL implies the ASSIGNED scope in the authorized projection.
const ALL = { assigned: true, organization: true } as const;

function capabilities(
    read: LeavePresentationCapabilities["canReadLeaveReports"],
    exportable: LeavePresentationCapabilities["canExportLeaveReports"],
): LeavePresentationCapabilities {
    return {
        canReadOwnRequests: true,
        canReadAssignedApprovals: true,
        canCreateOwnRequests: true,
        canCancelOwnRequests: true,
        canApproveAssignedRequests: true,
        canDecideAssignedCancellations: true,
        canRequestOwnNotTaken: true,
        canConfirmAssignedNotTaken: true,
        canManageApprovers: false,
        canManageCarryCredits: false,
        canReadLeaveReports: read,
        canExportLeaveReports: exportable,
        canManageRecovery: false,
    };
}

describe("applyLeaveReportRelationship", () => {
    it("keeps the ASSIGNED view for an approver with a relationship", () => {
        const usable = applyLeaveReportRelationship(capabilities(ASSIGNED, ASSIGNED), true);
        expect(usable.canReadLeaveReports).toEqual(ASSIGNED);
        expect(usable.canExportLeaveReports).toEqual(ASSIGNED);
        expect(canViewLeaveReports(usable)).toBe(true);
    });

    it("removes the default ASSIGNED view from an employee without a relationship", () => {
        const usable = applyLeaveReportRelationship(capabilities(ASSIGNED, ASSIGNED), false);
        expect(usable.canReadLeaveReports).toEqual(NONE);
        expect(usable.canExportLeaveReports).toEqual(NONE);
        expect(canViewLeaveReports(usable)).toBe(false);
    });

    it("leaves an ALL read-only holder without a relationship with the organization overview only", () => {
        const usable = applyLeaveReportRelationship(capabilities(ALL, ASSIGNED), false);
        expect(usable.canReadLeaveReports).toEqual({ assigned: false, organization: true });
        expect(usable.canExportLeaveReports).toEqual(NONE);
        expect(canViewLeaveReports(usable)).toBe(true);
    });

    it("keeps both views for an ALL holder who is also an approver", () => {
        const usable = applyLeaveReportRelationship(capabilities(ALL, ALL), true);
        expect(usable.canReadLeaveReports).toEqual(ALL);
        expect(usable.canExportLeaveReports).toEqual(ALL);
    });

    it("does not touch other capabilities and returns a frozen projection", () => {
        const input = capabilities(ASSIGNED, ASSIGNED);
        const usable = applyLeaveReportRelationship(input, false);
        expect({ ...usable, canReadLeaveReports: ASSIGNED, canExportLeaveReports: ASSIGNED }).toEqual(input);
        expect(Object.isFrozen(usable)).toBe(true);
        expect(input.canReadLeaveReports).toEqual(ASSIGNED);
    });

    it("keeps LIFF-style empty capabilities all false", () => {
        const usable = applyLeaveReportRelationship(capabilities(NONE, NONE), true);
        expect(usable.canReadLeaveReports).toEqual(NONE);
        expect(canViewLeaveReports(usable)).toBe(false);
    });
});
