import type { AuthorizationScope } from "../../contracts";
import type { RegisteredCapabilityKey } from "../../registry";
import type {
    AuthorizationAdministrationGrantProjectionData,
    AuthorizationAdministrationOverviewData,
    AuthorizationAdministrationTeamDetailData,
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

const timestamps = {
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
} as const;

function memberFixture(
    userId: number,
    name: string,
    teamRoleId: number | null,
): AuthorizationAdministrationTeamDetailData["memberships"][number] {
    return {
        teamId: 11,
        userId,
        teamRoleId,
        teamRole: null,
        user: {
            id: userId,
            name,
            email: `user${userId}@example.com`,
            role: "USER",
            isActive: true,
            deletedAt: null,
            employee: { id: userId, displayName: name, status: "ACTIVE", deletedAt: null },
        },
    };
}

/** A Team with one active role held by the first of its two members. */
export const teamFixture: AuthorizationAdministrationTeamDetailData = {
    id: 11,
    key: "operations",
    name: "ปฏิบัติการ",
    description: "ทีมปฏิบัติการ",
    isActive: true,
    ...timestamps,
    roleCount: 2,
    membershipCount: 2,
    teamGrantCount: 1,
    roles: [
        { id: 21, teamId: 11, key: "operator", name: "ผู้ดูแลคลัง", isActive: true, ...timestamps, membershipCount: 1, grantCount: 0 },
        { id: 22, teamId: 11, key: "former", name: "หน้าที่เดิม", isActive: false, ...timestamps, membershipCount: 0, grantCount: 0 },
    ],
    memberships: [memberFixture(7, "สมชาย ใจดี", 21), memberFixture(9, "วราภรณ์ แสงทอง", null)],
    teamGrants: [{ ...grantFixture("stock.request.process"), teamId: 11 }],
    teamRoleGrants: [],
    configurationIssues: [],
};
