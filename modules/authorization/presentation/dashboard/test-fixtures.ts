import type { AuthorizationScope } from "../../contracts";
import type { RegisteredCapabilityKey } from "../../registry";
import type {
    AuthorizationAdministrationGrantProjectionData,
    AuthorizationAdministrationOverviewData,
} from "./types";

/** Fixtures shared by the presentation tests. */

type OverviewCapability = AuthorizationAdministrationOverviewData["capabilities"][number];

export function capabilityFixture(
    key: RegisteredCapabilityKey,
    supportedScopes: readonly AuthorizationScope[] = ["ALL"],
    defaultScopes: readonly AuthorizationScope[] = [],
): OverviewCapability {
    return {
        key,
        registered: true,
        domain: key.split(".")[0] as OverviewCapability["domain"],
        description: "คำอธิบายจาก registry",
        supportedScopes,
        defaultScopes,
        supportedChannels: ["DASHBOARD"],
        runtimeAuthorizationMode: defaultScopes.length > 0 ? "CENTRAL_WITH_DEFAULT_POLICY" : "CENTRAL_ONLY",
        administrativeStatus: "GRANTABLE",
        administrativelyGrantable: true,
    };
}

export const capabilityFixtures = [
    capabilityFixture("employee.read", ["ALL"], ["ALL"]),
    capabilityFixture("employee.create"),
    capabilityFixture("stock.request.read", ["OWN", "ALL"], ["OWN"]),
    capabilityFixture("stock.request.process"),
    capabilityFixture("stock.inventory.manage"),
    capabilityFixture("email.request.read", ["OWN", "ALL"]),
    capabilityFixture("it.ticket.read", ["OWN", "ALL"], ["OWN"]),
    capabilityFixture("it.ticket.comment", ["OWN", "ALL"], ["OWN"]),
    capabilityFixture("it.ticket.manage"),
] as const;

export function grantFixture(
    capabilityKey: string,
    scope = "ALL",
): AuthorizationAdministrationGrantProjectionData {
    return {
        capabilityKey,
        scope,
        capability: capabilityFixtures.find((capability) => capability.key === capabilityKey) ?? null,
        validation: { status: "VALID" },
    };
}

export const invalidGrantFixture = {
    capabilityKey: "old.capability",
    scope: "LEGACY",
    capability: null,
    validation: {
        status: "INVALID",
        code: "UNKNOWN_PERSISTED_CAPABILITY",
        reason: "raw resolver details must stay out of the administration UI",
    },
} as const satisfies AuthorizationAdministrationGrantProjectionData;

export function overviewFixture(
    teams: AuthorizationAdministrationOverviewData["teams"] = [],
): AuthorizationAdministrationOverviewData {
    return {
        capabilities: capabilityFixtures,
        teams,
        summary: {
            registeredCapabilityCount: capabilityFixtures.length,
            administrativelyGrantableCapabilityCount: capabilityFixtures.length,
            policyActivationRequiredCapabilityCount: 0,
            deferredCapabilityCount: 0,
            teamCount: teams.length,
            activeTeamCount: teams.filter((team) => team.isActive).length,
        },
    };
}
