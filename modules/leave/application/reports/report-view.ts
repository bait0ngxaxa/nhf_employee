import type { LeaveReportView } from "../../domain/analytics-response";
import {
    assertLeaveCapability,
    LeaveCapabilityDeniedError,
    type LeaveAuthorizationContext,
    type LeaveCapabilityAuthorization,
} from "../authorization";

export type LeaveReportCapability = "leave.report.read" | "leave.report.export";

export interface ResolvedLeaveReportView {
    readonly view: LeaveReportView;
    readonly actorEmployeeId: number;
    readonly authorization: LeaveCapabilityAuthorization;
}

/**
 * Maps the effective scopes to a view (ADR 0005). ALL covers both views and
 * defaults to the organization; ASSIGNED covers only the actor's own team.
 * A requested view the scopes do not cover is a 403, never a downgrade.
 */
export function selectLeaveReportView(
    authorization: LeaveCapabilityAuthorization,
    requested: LeaveReportView | undefined,
): LeaveReportView {
    const organization = authorization.scopes.includes("ALL");
    const assigned = organization || authorization.scopes.includes("ASSIGNED");
    const view = requested ?? (organization ? "organization" : "assigned");
    if ((view === "organization" && organization) || (view === "assigned" && assigned)) {
        return view;
    }
    throw new LeaveCapabilityDeniedError(
        authorization.capability,
        authorization.decision.reason ?? "NO_APPLICABLE_GRANT",
    );
}

export async function resolveLeaveReportView(
    context: LeaveAuthorizationContext,
    capability: LeaveReportCapability,
    requested: LeaveReportView | undefined,
): Promise<ResolvedLeaveReportView> {
    const authorization = await assertLeaveCapability(context, capability);
    const actorEmployeeId = authorization.actor.employeeId;
    if (actorEmployeeId === null) {
        throw new LeaveCapabilityDeniedError(capability, "NO_APPLICABLE_GRANT");
    }
    return {
        view: selectLeaveReportView(authorization, requested),
        actorEmployeeId,
        authorization,
    };
}
