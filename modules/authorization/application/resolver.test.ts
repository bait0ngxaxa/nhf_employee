import { describe, expect, it, vi } from "vitest";

import {
    AuthorizationConfigurationError,
    AuthorizationDeniedError,
    createAuthorizationResolver,
    createCapabilityRegistry,
} from "@/modules/authorization";
import {
    evaluateConfiguredAuthorization,
    normalizeAuthorizationScopes,
} from "./evaluator";
import type {
    AuthorizationActor,
    AuthorizationPersistenceContext,
    AuthorizationMembershipResolution,
    AuthorizationPersistedTeamGrant,
    AuthorizationPersistedTeamRoleGrant,
    AuthorizationPersistedUserGrant,
    AuthorizationResolutionData,
    AuthorizationResolutionRepository,
    CapabilityDefinition,
} from "@/modules/authorization";

const evaluateAuthorization = evaluateConfiguredAuthorization;

const CAPABILITY = "routine.task.read";
const USER_ID = 7;

type ActiveTeamRole = NonNullable<AuthorizationMembershipResolution["teamRole"]>;

function actor(
    overrides: Partial<AuthorizationActor> = {},
): AuthorizationActor {
    return {
        userId: USER_ID,
        employeeId: null,
        systemRole: "USER",
        channel: "DASHBOARD",
        ...overrides,
    };
}

function userGrant(
    scope: string,
    capabilityKey: string = CAPABILITY,
    userId: number = USER_ID,
): AuthorizationPersistedUserGrant {
    return { userId, capabilityKey, scope };
}

function teamGrant(
    teamId: number,
    scope: string,
    capabilityKey: string = CAPABILITY,
): AuthorizationPersistedTeamGrant {
    return { teamId, capabilityKey, scope };
}

function teamRoleGrant(
    teamId: number,
    teamRoleId: number,
    scope: string,
    capabilityKey: string = CAPABILITY,
): AuthorizationPersistedTeamRoleGrant {
    return { teamId, teamRoleId, capabilityKey, scope };
}

function membership(
    teamId: number,
    options: {
        userId?: number;
        isTeamActive?: boolean;
        teamRole?: ActiveTeamRole | null;
        teamGrants?: readonly AuthorizationPersistedTeamGrant[];
    } = {},
): AuthorizationMembershipResolution {
    return {
        userId: options.userId ?? USER_ID,
        teamId,
        isTeamActive: options.isTeamActive ?? true,
        teamRoleId: options.teamRole?.id ?? null,
        teamRole: options.teamRole ?? null,
        teamGrants: options.teamGrants ?? [],
    };
}

function resolution(
    options: {
        userGrants?: readonly AuthorizationPersistedUserGrant[];
        memberships?: readonly AuthorizationMembershipResolution[];
        teamRoleGrants?: readonly AuthorizationPersistedTeamRoleGrant[];
    } = {},
): AuthorizationResolutionData {
    return {
        userGrants: options.userGrants ?? [],
        memberships: options.memberships ?? [],
        teamRoleGrants: options.teamRoleGrants ?? [],
    };
}

function teamRegistry(
    scopes: CapabilityDefinition["scopes"] = ["TEAM", "CREATED"],
): ReturnType<typeof createCapabilityRegistry> {
    const definition: CapabilityDefinition = {
        key: CAPABILITY,
        domain: "routine",
        description: "Synthetic Team-capable Routine task capability.",
        scopes,
        channels: ["DASHBOARD"],
    };
    return createCapabilityRegistry([definition]);
}

describe("authorization evaluator", () => {
    it("denies an unknown capability without loading persistence", () => {
        const decision = evaluateAuthorization(
            actor(),
            "routine.task.unknown",
        );

        expect(decision).toEqual({
            capability: "routine.task.unknown",
            allowed: false,
            scopes: [],
            grants: [],
            reason: "UNKNOWN_CAPABILITY",
        });
    });

    it("denies a capability that does not support the actor channel", () => {
        const decision = evaluateAuthorization(
            actor({ systemRole: "ADMIN", channel: "LIFF_SELF_SERVICE" }),
            "employee.read",
        );

        expect(decision).toMatchObject({
            capability: "employee.read",
            allowed: false,
            scopes: [],
            grants: [],
            reason: "CHANNEL_NOT_SUPPORTED",
        });
    });

    it("denies a USER with no applicable grants", () => {
        const decision = evaluateAuthorization(actor(), CAPABILITY);

        expect(decision).toMatchObject({
            capability: CAPABILITY,
            allowed: false,
            scopes: [],
            grants: [],
            reason: "NO_APPLICABLE_GRANT",
        });
    });

    it("allows a direct User grant without requiring membership", () => {
        const decision = evaluateAuthorization(
            actor(),
            "stock.request.create",
            resolution({
                userGrants: [userGrant("OWN", "stock.request.create")],
            }),
        );

        expect(decision).toMatchObject({
            capability: "stock.request.create",
            allowed: true,
            scopes: ["OWN"],
            grants: [{
                capability: "stock.request.create",
                scope: "OWN",
                source: { type: "USER", userId: USER_ID },
            }],
        });
    });

    it("allows a Team grant through an active membership", () => {
        const decision = evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                memberships: [
                    membership(10, { teamGrants: [teamGrant(10, "CREATED")] }),
                ],
            }),
        );

        expect(decision).toMatchObject({
            allowed: true,
            scopes: ["CREATED"],
            grants: [{
                source: { type: "TEAM", teamId: 10 },
            }],
        });
    });

    it("allows a registered Routine capability through LIFF when granted", () => {
        const decision = evaluateAuthorization(
            actor({ channel: "LIFF_SELF_SERVICE" }),
            CAPABILITY,
            resolution({
                userGrants: [userGrant("ASSIGNED")],
            }),
        );

        expect(decision).toMatchObject({
            allowed: true,
            scopes: ["ASSIGNED"],
        });
    });

    it("allows a TeamRole grant through an active membership and role", () => {
        const decision = evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                memberships: [
                    membership(10, {
                        teamRole: { id: 20, isActive: true },
                    }),
                ],
                teamRoleGrants: [teamRoleGrant(10, 20, "ASSIGNED")],
            }),
        );

        expect(decision).toMatchObject({
            allowed: true,
            scopes: ["ASSIGNED"],
            grants: [{
                source: { type: "TEAM_ROLE", teamId: 10, teamRoleId: 20 },
            }],
        });
    });

    it("unions Team, TeamRole, and direct User grants", () => {
        const decision = evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                userGrants: [userGrant("ALL")],
                memberships: [
                    membership(10, {
                        teamRole: { id: 20, isActive: true },
                        teamGrants: [teamGrant(10, "CREATED")],
                    }),
                ],
                teamRoleGrants: [teamRoleGrant(10, 20, "ASSIGNED")],
            }),
        );

        expect(decision.allowed).toBe(true);
        expect(decision.scopes).toEqual(["ALL"]);
        expect(decision.grants).toEqual([
            {
                capability: CAPABILITY,
                scope: "CREATED",
                source: { type: "TEAM", teamId: 10 },
            },
            {
                capability: CAPABILITY,
                scope: "ASSIGNED",
                source: { type: "TEAM_ROLE", teamId: 10, teamRoleId: 20 },
            },
            {
                capability: CAPABILITY,
                scope: "ALL",
                source: { type: "USER", userId: USER_ID },
            },
        ]);
    });

    it("unions grants across multiple active Team memberships", () => {
        const decision = evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                memberships: [
                    membership(20, {
                        teamGrants: [teamGrant(20, "ASSIGNED")],
                    }),
                    membership(10, {
                        teamGrants: [teamGrant(10, "CREATED")],
                    }),
                ],
            }),
        );

        expect(decision.scopes).toEqual(["CREATED", "ASSIGNED"]);
        expect(decision.grants.map((grant) => grant.source)).toEqual([
            { type: "TEAM", teamId: 10 },
            { type: "TEAM", teamId: 20 },
        ]);
    });

    it("does not use a membership belonging to another User", () => {
        const decision = evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                memberships: [
                    membership(10, {
                        userId: USER_ID + 1,
                        teamGrants: [teamGrant(10, "ALL")],
                    }),
                ],
            }),
        );

        expect(decision.allowed).toBe(false);
        expect(decision.grants).toEqual([]);
    });

    it("does not use grants from an inactive Team", () => {
        const decision = evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                memberships: [
                    membership(10, {
                        isTeamActive: false,
                        teamGrants: [teamGrant(10, "ALL")],
                        teamRole: { id: 20, isActive: true },
                    }),
                ],
                teamRoleGrants: [teamRoleGrant(10, 20, "ALL")],
            }),
        );

        expect(decision.allowed).toBe(false);
        expect(decision.grants).toEqual([]);
    });

    it("does not use TeamRole grants from an inactive role", () => {
        const decision = evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                memberships: [
                    membership(10, {
                        teamRole: { id: 20, isActive: false },
                        teamGrants: [teamGrant(10, "CREATED")],
                    }),
                ],
                teamRoleGrants: [teamRoleGrant(10, 20, "ASSIGNED")],
            }),
        );

        expect(decision.allowed).toBe(true);
        expect(decision.scopes).toEqual(["CREATED"]);
        expect(decision.grants).toHaveLength(1);
        expect(decision.grants[0]?.source).toEqual({
            type: "TEAM",
            teamId: 10,
        });
    });

    it("normalizes duplicate scopes in deterministic contract order", () => {
        const decision = evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                userGrants: [userGrant("ASSIGNED")],
                memberships: [
                    membership(10, {
                        teamGrants: [teamGrant(10, "CREATED")],
                    }),
                    membership(20, {
                        teamGrants: [teamGrant(20, "CREATED")],
                    }),
                ],
            }),
        );

        expect(decision.scopes).toEqual(["CREATED", "ASSIGNED"]);
        expect(decision.grants).toHaveLength(3);
        expect(normalizeAuthorizationScopes([
            "ASSIGNED",
            "CREATED",
            "ASSIGNED",
        ])).toEqual(["CREATED", "ASSIGNED"]);
    });

    it("lets ALL subsume narrower normalized scopes without losing grants", () => {
        const decision = evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                userGrants: [userGrant("CREATED")],
                memberships: [
                    membership(10, {
                        teamGrants: [teamGrant(10, "ALL")],
                    }),
                ],
            }),
        );

        expect(decision.scopes).toEqual(["ALL"]);
        expect(decision.grants).toHaveLength(2);
        expect(decision.grants.map((grant) => grant.source)).toEqual([
            { type: "TEAM", teamId: 10 },
            { type: "USER", userId: USER_ID },
        ]);
    });

    it("does not give a role authority without a persisted role grant", () => {
        const decision = evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                memberships: [
                    membership(10, { teamRole: { id: 20, isActive: true } }),
                ],
            }),
        );

        expect(decision.allowed).toBe(false);
    });

    it("rejects an invalid persisted scope instead of authorizing", () => {
        expect(() => evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                memberships: [
                    membership(10, {
                        teamGrants: [teamGrant(10, "OWN")],
                    }),
                ],
            }),
        )).toThrowError(
            expect.objectContaining({
                name: "AuthorizationConfigurationError",
                code: "UNSUPPORTED_PERSISTED_SCOPE",
            }),
        );
    });

    it("rejects an unknown persisted capability instead of authorizing", () => {
        expect(() => evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                userGrants: [userGrant("ALL", "routine.task.unknown")],
            }),
        )).toThrowError(
            expect.objectContaining({
                name: "AuthorizationConfigurationError",
                code: "UNKNOWN_PERSISTED_CAPABILITY",
            }),
        );
    });

    it("rejects a direct User TEAM grant because it has no origin", () => {
        expect(() => evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                userGrants: [userGrant("TEAM")],
            }),
            teamRegistry(),
        )).toThrowError(
            expect.objectContaining({
                name: "AuthorizationConfigurationError",
                code: "DIRECT_TEAM_SCOPE_REQUIRES_ORIGIN",
            }),
        );
    });

    it("preserves each TEAM origin for Team and TeamRole grants", () => {
        const decision = evaluateAuthorization(
            actor(),
            CAPABILITY,
            resolution({
                memberships: [
                    membership(10, {
                        teamRole: { id: 20, isActive: true },
                        teamGrants: [teamGrant(10, "TEAM")],
                    }),
                    membership(30, {
                        teamGrants: [teamGrant(30, "TEAM")],
                    }),
                ],
                teamRoleGrants: [teamRoleGrant(10, 20, "TEAM")],
            }),
            teamRegistry(),
        );

        expect(decision.scopes).toEqual(["TEAM"]);
        expect(decision.grants).toEqual([
            {
                capability: CAPABILITY,
                scope: "TEAM",
                source: { type: "TEAM", teamId: 10 },
                constraint: { teamId: 10 },
            },
            {
                capability: CAPABILITY,
                scope: "TEAM",
                source: { type: "TEAM", teamId: 30 },
                constraint: { teamId: 30 },
            },
            {
                capability: CAPABILITY,
                scope: "TEAM",
                source: { type: "TEAM_ROLE", teamId: 10, teamRoleId: 20 },
                constraint: { teamId: 10 },
            },
        ]);
    });
});

describe("role-neutral configured authorization evaluator", () => {
    it.each([
        ["direct User", resolution({ userGrants: [userGrant("CREATED")] })],
        [
            "Team",
            resolution({
                memberships: [
                    membership(10, {
                        teamGrants: [teamGrant(10, "CREATED")],
                    }),
                ],
            }),
        ],
        [
            "TeamRole",
            resolution({
                memberships: [
                    membership(10, {
                        teamRole: { id: 20, isActive: true },
                    }),
                ],
                teamRoleGrants: [teamRoleGrant(10, 20, "ASSIGNED")],
            }),
        ],
    ])("resolves %s identically for USER and ADMIN", (_source, data) => {
        const userDecision = evaluateConfiguredAuthorization(
            actor({ systemRole: "USER" }),
            CAPABILITY,
            data,
        );
        const adminDecision = evaluateConfiguredAuthorization(
            actor({ systemRole: "ADMIN" }),
            CAPABILITY,
            data,
        );

        expect(adminDecision).toEqual(userDecision);
    });

    it("returns NO_APPLICABLE_GRANT for both system roles without configured grants", () => {
        const userDecision = evaluateConfiguredAuthorization(
            actor({ systemRole: "USER" }),
            CAPABILITY,
        );
        const adminDecision = evaluateConfiguredAuthorization(
            actor({ systemRole: "ADMIN" }),
            CAPABILITY,
        );

        expect(userDecision).toEqual(adminDecision);
        expect(adminDecision).toMatchObject({
            allowed: false,
            scopes: [],
            grants: [],
            reason: "NO_APPLICABLE_GRANT",
        });
    });

    it("unions all configured sources identically for ADMIN", () => {
        const data = resolution({
            userGrants: [userGrant("ALL")],
            memberships: [
                membership(10, {
                    teamRole: { id: 20, isActive: true },
                    teamGrants: [teamGrant(10, "CREATED")],
                }),
            ],
            teamRoleGrants: [teamRoleGrant(10, 20, "ASSIGNED")],
        });

        const userDecision = evaluateConfiguredAuthorization(
            actor({ systemRole: "USER" }),
            CAPABILITY,
            data,
        );
        const adminDecision = evaluateConfiguredAuthorization(
            actor({ systemRole: "ADMIN" }),
            CAPABILITY,
            data,
        );

        expect(adminDecision).toEqual(userDecision);
        expect(adminDecision.scopes).toEqual(["ALL"]);
    });

    it("keeps inactive Team and TeamRole behavior identical for ADMIN", () => {
        const data = resolution({
            memberships: [
                membership(10, {
                    isTeamActive: false,
                    teamRole: { id: 20, isActive: true },
                    teamGrants: [teamGrant(10, "ALL")],
                }),
                membership(30, {
                    teamRole: { id: 40, isActive: false },
                    teamGrants: [teamGrant(30, "CREATED")],
                }),
            ],
            teamRoleGrants: [
                teamRoleGrant(10, 20, "ALL"),
                teamRoleGrant(30, 40, "ASSIGNED"),
            ],
        });

        expect(evaluateConfiguredAuthorization(
            actor({ systemRole: "ADMIN" }),
            CAPABILITY,
            data,
        )).toEqual(evaluateConfiguredAuthorization(
            actor({ systemRole: "USER" }),
            CAPABILITY,
            data,
        ));
        expect(evaluateConfiguredAuthorization(
            actor({ systemRole: "ADMIN" }),
            CAPABILITY,
            data,
        )).toMatchObject({
            allowed: true,
            scopes: ["CREATED"],
        });
    });

    it("retains configured structural failures for ADMIN", () => {
        expect(() => evaluateConfiguredAuthorization(
            actor({ systemRole: "ADMIN" }),
            CAPABILITY,
            resolution({
                userGrants: [userGrant("TEAM")],
            }),
            teamRegistry(),
        )).toThrowError(
            expect.objectContaining({
                code: "DIRECT_TEAM_SCOPE_REQUIRES_ORIGIN",
            }),
        );

        expect(() => evaluateConfiguredAuthorization(
            actor({ systemRole: "ADMIN" }),
            CAPABILITY,
            resolution({
                memberships: [
                    membership(10, {
                        teamGrants: [teamGrant(10, "OWN")],
                    }),
                ],
            }),
        )).toThrowError(
            expect.objectContaining({
                code: "UNSUPPORTED_PERSISTED_SCOPE",
            }),
        );
    });
});

describe("leave.carry_credit.manage registered authority", () => {
    const CARRY_CREDIT = "leave.carry_credit.manage";
    const grant = resolution({ userGrants: [userGrant("ALL", CARRY_CREDIT)] });

    it("denies ADMIN and USER without a configured grant", () => {
        for (const systemRole of ["ADMIN", "USER"] as const) {
            expect(evaluateConfiguredAuthorization(
                actor({ systemRole }),
                CARRY_CREDIT,
            )).toMatchObject({
                allowed: false,
                scopes: [],
                reason: "NO_APPLICABLE_GRANT",
            });
        }
    });

    it("allows a USER with a direct ALL grant on the Dashboard", () => {
        expect(evaluateConfiguredAuthorization(
            actor({ systemRole: "USER" }),
            CARRY_CREDIT,
            grant,
        )).toMatchObject({ allowed: true, scopes: ["ALL"] });
    });

    it("denies the LIFF channel even when a grant exists", () => {
        expect(evaluateConfiguredAuthorization(
            actor({ systemRole: "ADMIN", channel: "LIFF_SELF_SERVICE" }),
            CARRY_CREDIT,
            grant,
        )).toMatchObject({
            allowed: false,
            scopes: [],
            reason: "CHANNEL_NOT_SUPPORTED",
        });
    });
});

describe.each(["leave.report.read", "leave.report.export"])(
    "%s registered authority",
    (capability) => {
        it("has no configured authority for ADMIN or USER without a grant (the ASSIGNED default is Leave-owned)", () => {
            for (const systemRole of ["ADMIN", "USER"] as const) {
                expect(evaluateConfiguredAuthorization(
                    actor({ systemRole }),
                    capability,
                )).toMatchObject({
                    allowed: false,
                    scopes: [],
                    reason: "NO_APPLICABLE_GRANT",
                });
            }
        });

        it("allows a USER with a direct ALL grant on the Dashboard", () => {
            expect(evaluateConfiguredAuthorization(
                actor({ systemRole: "USER" }),
                capability,
                resolution({ userGrants: [userGrant("ALL", capability)] }),
            )).toMatchObject({ allowed: true, scopes: ["ALL"] });
        });

        it("denies the LIFF channel even when a grant exists", () => {
            expect(evaluateConfiguredAuthorization(
                actor({ systemRole: "ADMIN", channel: "LIFF_SELF_SERVICE" }),
                capability,
                resolution({ userGrants: [userGrant("ALL", capability)] }),
            )).toMatchObject({
                allowed: false,
                scopes: [],
                reason: "CHANNEL_NOT_SUPPORTED",
            });
        });
    },
);

describe("authorization public resolver API", () => {
    it("backs can, require, and getScopes with the same detailed resolver", async () => {
        const load = vi.fn<AuthorizationResolutionRepository["load"]>(
            async () => resolution({
                userGrants: [userGrant("OWN", "stock.request.create")],
            }),
        );
        const loadMany = vi.fn<AuthorizationResolutionRepository["loadMany"]>(
            async () => resolution({
                userGrants: [userGrant("OWN", "stock.request.create")],
            }),
        );
        const resolver = createAuthorizationResolver({
            repository: { load, loadMany },
        });
        const currentActor = actor();

        await expect(
            resolver.can(currentActor, "stock.request.create"),
        ).resolves.toBe(true);
        await expect(
            resolver.getScopes(currentActor, "stock.request.create"),
        ).resolves.toEqual(["OWN"]);
        await expect(
            resolver.require(currentActor, "stock.request.create"),
        ).resolves.toMatchObject({
            allowed: true,
            scopes: ["OWN"],
        });
        expect(load).toHaveBeenCalledTimes(3);
    });

    it("loads USER resolution data once for multiple capability decisions", async () => {
        const load = vi.fn<AuthorizationResolutionRepository["load"]>(
            async () => resolution(),
        );
        const loadMany = vi.fn<AuthorizationResolutionRepository["loadMany"]>(
            async () => resolution({
                userGrants: [
                    userGrant("CREATED", "routine.task.read"),
                    userGrant("OWN", "routine.task.create"),
                ],
            }),
        );
        const resolver = createAuthorizationResolver({
            repository: { load, loadMany },
        });

        const decisions = await resolver.resolveMany(
            actor(),
            ["routine.task.read", "routine.task.create"],
        );

        expect(decisions.get("routine.task.read")).toMatchObject({
            allowed: true,
            scopes: ["CREATED"],
        });
        expect(decisions.get("routine.task.create")).toMatchObject({
            allowed: true,
            scopes: ["OWN"],
        });
        expect(loadMany).toHaveBeenCalledTimes(1);
        expect(loadMany).toHaveBeenCalledWith({
            userId: USER_ID,
            capabilityKeys: ["routine.task.read", "routine.task.create"],
        });
        expect(load).not.toHaveBeenCalled();
    });

    it("loads persistence for ADMIN and skips rejected batch capabilities", async () => {
        const loadMany = vi.fn<AuthorizationResolutionRepository["loadMany"]>(
            async () => resolution(),
        );
        const resolver = createAuthorizationResolver({
            repository: {
                load: async () => resolution(),
                loadMany,
            },
        });

        const adminDecisions = await resolver.resolveMany(
            actor({ systemRole: "ADMIN" }),
            ["routine.task.read", "routine.occurrence.override"],
        );
        expect(adminDecisions.get("routine.task.read")?.allowed).toBe(false);
        expect(adminDecisions.get("routine.occurrence.override")?.allowed)
            .toBe(false);
        expect(loadMany).toHaveBeenCalledWith({
            userId: USER_ID,
            capabilityKeys: [
                "routine.task.read",
                "routine.occurrence.override",
            ],
        });

        const rejectedDecisions = await resolver.resolveMany(
            actor({ channel: "LIFF_SELF_SERVICE" }),
            ["routine.task.unknown", "employee.read"],
        );
        expect(rejectedDecisions.get("routine.task.unknown")?.reason)
            .toBe("UNKNOWN_CAPABILITY");
        expect(rejectedDecisions.get("employee.read")?.reason)
            .toBe("CHANNEL_NOT_SUPPORTED");
        expect(loadMany).toHaveBeenCalledTimes(1);
    });

    it("isolates evaluator validation to each requested capability", async () => {
        const loadMany = vi.fn<AuthorizationResolutionRepository["loadMany"]>(
            async () => resolution({
                userGrants: [
                    userGrant("CREATED", "routine.task.read"),
                    userGrant("CREATED", "routine.task.create"),
                ],
            }),
        );
        const resolver = createAuthorizationResolver({
            repository: {
                load: async () => resolution(),
                loadMany,
            },
        });

        const decisions = await resolver.resolveMany(
            actor(),
            ["routine.task.read"],
        );

        expect(decisions.get("routine.task.read")).toMatchObject({
            allowed: true,
            scopes: ["CREATED"],
        });
    });

    it("throws a framework-neutral denial error from require", async () => {
        const resolver = createAuthorizationResolver({
            repository: {
                load: async () => resolution(),
                loadMany: async () => resolution(),
            },
        });

        await expect(
            resolver.require(actor(), CAPABILITY),
        ).rejects.toBeInstanceOf(AuthorizationDeniedError);
        await expect(
            resolver.require(actor(), CAPABILITY),
        ).rejects.toMatchObject({
            capability: CAPABILITY,
            reason: "NO_APPLICABLE_GRANT",
            decision: { allowed: false },
        });
    });

    it("loads persistence for ADMIN but not rejected requests", async () => {
        const load = vi.fn<AuthorizationResolutionRepository["load"]>(
            async () => resolution(),
        );
        const loadMany = vi.fn<AuthorizationResolutionRepository["loadMany"]>(
            async () => resolution(),
        );
        const resolver = createAuthorizationResolver({
            repository: { load, loadMany },
        });

        await expect(
            resolver.can(actor({ systemRole: "ADMIN" }), CAPABILITY),
        ).resolves.toBe(false);
        await expect(
            resolver.can(actor(), "routine.task.unknown"),
        ).resolves.toBe(false);
        await expect(
            resolver.can(
                actor({ channel: "LIFF_SELF_SERVICE" }),
                "employee.read",
            ),
        ).resolves.toBe(false);
        expect(load).toHaveBeenCalledWith({
            userId: USER_ID,
            capabilityKey: CAPABILITY,
        });
        expect(load).toHaveBeenCalledTimes(1);
    });

    it("resolves USER grants through the supplied transaction context", async () => {
        const userGrantFindMany = vi.fn().mockResolvedValue([
            userGrant("CREATED"),
        ]);
        const teamMembershipFindMany = vi.fn().mockResolvedValue([]);
        const persistenceContext = {
            userCapabilityGrant: { findMany: userGrantFindMany },
            teamMembership: { findMany: teamMembershipFindMany },
        } as unknown as AuthorizationPersistenceContext;
        const resolver = createAuthorizationResolver();

        await expect(
            resolver.resolveInTransaction(actor(), CAPABILITY, persistenceContext),
        ).resolves.toMatchObject({
            allowed: true,
            scopes: ["CREATED"],
        });
        expect(userGrantFindMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { userId: USER_ID, capabilityKey: CAPABILITY },
        }));
        expect(teamMembershipFindMany).toHaveBeenCalled();
    });
});

describe("production resolver target path", () => {
    it.each([
        [
            "direct User",
            resolution({
                userGrants: [userGrant("CREATED")],
            }),
            { type: "USER", userId: USER_ID },
        ],
        [
            "Team",
            resolution({
                memberships: [
                    membership(10, {
                        teamGrants: [teamGrant(10, "CREATED")],
                    }),
                ],
            }),
            { type: "TEAM", teamId: 10 },
        ],
        [
            "TeamRole",
            resolution({
                memberships: [
                    membership(10, {
                        teamRole: { id: 20, isActive: true },
                    }),
                ],
                teamRoleGrants: [teamRoleGrant(10, 20, "ASSIGNED")],
            }),
            { type: "TEAM_ROLE", teamId: 10, teamRoleId: 20 },
        ],
    ])("loads USER and ADMIN %s authority from persistence", async (_source, data, source) => {
        const load = vi.fn<AuthorizationResolutionRepository["load"]>(
            async () => data,
        );
        const resolver = createAuthorizationResolver({
            repository: {
                load,
                loadMany: async () => data,
            },
        });

        for (const systemRole of ["USER", "ADMIN"] as const) {
            const decision = await resolver.resolve(
                actor({ systemRole }),
                CAPABILITY,
            );

            expect(decision.allowed).toBe(true);
            expect(decision.grants).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ source }),
                ]),
            );
        }
        expect(load).toHaveBeenCalledTimes(2);
        expect(load).toHaveBeenNthCalledWith(1, {
            userId: USER_ID,
            capabilityKey: CAPABILITY,
        });
        expect(load).toHaveBeenNthCalledWith(2, {
            userId: USER_ID,
            capabilityKey: CAPABILITY,
        });
    });

    it("returns NO_APPLICABLE_GRANT for ADMIN when the target path loads no grants", async () => {
        const load = vi.fn<AuthorizationResolutionRepository["load"]>(
            async () => resolution(),
        );
        const resolver = createAuthorizationResolver({
            repository: {
                load,
                loadMany: async () => resolution(),
            },
        });

        await expect(
            resolver.resolve(actor({ systemRole: "ADMIN" }), CAPABILITY),
        ).resolves.toMatchObject({
            allowed: false,
            scopes: [],
            grants: [],
            reason: "NO_APPLICABLE_GRANT",
        });
        expect(load).toHaveBeenCalledTimes(1);
    });

    it("batches ADMIN configured resolution and slices data per capability", async () => {
        const loadMany = vi.fn<AuthorizationResolutionRepository["loadMany"]>(
            async () => resolution({
                userGrants: [
                    userGrant("CREATED", "routine.task.read"),
                    userGrant("OWN", "routine.task.create"),
                ],
            }),
        );
        const resolver = createAuthorizationResolver({
            repository: {
                load: async () => resolution(),
                loadMany,
            },
        });

        const decisions = await resolver.resolveMany(
            actor({ systemRole: "ADMIN" }),
            ["routine.task.read", "routine.task.create"],
        );

        expect(decisions.get("routine.task.read")).toMatchObject({
            allowed: true,
            scopes: ["CREATED"],
            grants: [{ source: { type: "USER", userId: USER_ID } }],
        });
        expect(decisions.get("routine.task.create")).toMatchObject({
            allowed: true,
            scopes: ["OWN"],
            grants: [{ source: { type: "USER", userId: USER_ID } }],
        });
        expect(loadMany).toHaveBeenCalledTimes(1);
        expect(loadMany).toHaveBeenCalledWith({
            userId: USER_ID,
            capabilityKeys: ["routine.task.read", "routine.task.create"],
        });
    });

    it("uses transaction persistence for role-neutral ADMIN resolution", async () => {
        const userGrantFindMany = vi.fn().mockResolvedValue([
            userGrant("CREATED"),
        ]);
        const teamMembershipFindMany = vi.fn().mockResolvedValue([]);
        const persistenceContext = {
            userCapabilityGrant: { findMany: userGrantFindMany },
            teamMembership: { findMany: teamMembershipFindMany },
        } as unknown as AuthorizationPersistenceContext;
        const resolver = createAuthorizationResolver();

        await expect(
            resolver.resolveInTransaction(
                actor({ systemRole: "ADMIN" }),
                CAPABILITY,
                persistenceContext,
            ),
        ).resolves.toMatchObject({
            allowed: true,
            scopes: ["CREATED"],
            grants: [{ source: { type: "USER", userId: USER_ID } }],
        });
        expect(userGrantFindMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { userId: USER_ID, capabilityKey: CAPABILITY },
        }));
        expect(teamMembershipFindMany).toHaveBeenCalled();
    });

    it("derives can, require, and getScopes from target configured decisions", async () => {
        const load = vi.fn<AuthorizationResolutionRepository["load"]>(
            async () => resolution({
                userGrants: [userGrant("OWN", "stock.request.create")],
            }),
        );
        const resolver = createAuthorizationResolver({
            repository: {
                load,
                loadMany: async () => resolution(),
            },
        });
        const adminActor = actor({ systemRole: "ADMIN" });

        await expect(
            resolver.can(adminActor, "stock.request.create"),
        ).resolves.toBe(true);
        await expect(
            resolver.require(adminActor, "stock.request.create"),
        ).resolves.toMatchObject({ allowed: true, scopes: ["OWN"] });
        await expect(
            resolver.getScopes(adminActor, "stock.request.create"),
        ).resolves.toEqual(["OWN"]);
    });

    it("does not load persistence for unknown or unsupported target requests", async () => {
        const load = vi.fn<AuthorizationResolutionRepository["load"]>(
            async () => resolution(),
        );
        const loadMany = vi.fn<AuthorizationResolutionRepository["loadMany"]>(
            async () => resolution(),
        );
        const resolver = createAuthorizationResolver({
            repository: { load, loadMany },
        });
        const adminActor = actor({
            systemRole: "ADMIN",
            channel: "LIFF_SELF_SERVICE",
        });

        await expect(
            resolver.resolve(adminActor, "routine.task.unknown"),
        ).resolves.toMatchObject({
            allowed: false,
            reason: "UNKNOWN_CAPABILITY",
        });
        await expect(
            resolver.resolve(adminActor, "employee.read"),
        ).resolves.toMatchObject({
            allowed: false,
            reason: "CHANNEL_NOT_SUPPORTED",
        });
        expect(load).not.toHaveBeenCalled();
        expect(loadMany).toHaveBeenCalledTimes(0);
    });

    it("supports only requester IT capabilities through LIFF before persistence", async () => {
        const load = vi.fn<AuthorizationResolutionRepository["load"]>(
            async () => resolution(),
        );
        const loadMany = vi.fn<AuthorizationResolutionRepository["loadMany"]>(
            async () => resolution(),
        );
        const resolver = createAuthorizationResolver({
            repository: { load, loadMany },
        });
        const liffActor = actor({ channel: "LIFF_SELF_SERVICE" });

        for (const capability of [
            "it.ticket.read",
            "it.ticket.create",
            "it.ticket.comment",
        ]) {
            await expect(
                resolver.resolve(liffActor, capability),
            ).resolves.toMatchObject({
                capability,
                allowed: false,
                scopes: [],
                reason: "NO_APPLICABLE_GRANT",
            });
        }
        for (const capability of ["it.ticket.manage", "it.analytics.read"]) {
            await expect(
                resolver.resolve(liffActor, capability),
            ).resolves.toMatchObject({
                capability,
                allowed: false,
                scopes: [],
                reason: "CHANNEL_NOT_SUPPORTED",
            });
        }
        expect(load).toHaveBeenCalledTimes(3);
        expect(loadMany).not.toHaveBeenCalled();
    });

    it("rejects every IT capability through SYSTEM before persistence", async () => {
        const load = vi.fn<AuthorizationResolutionRepository["load"]>(
            async () => resolution(),
        );
        const loadMany = vi.fn<AuthorizationResolutionRepository["loadMany"]>(
            async () => resolution(),
        );
        const resolver = createAuthorizationResolver({
            repository: { load, loadMany },
        });
        const actorWithUnsupportedChannel = actor({ channel: "SYSTEM" });

        for (const capability of [
            "it.ticket.read",
            "it.ticket.create",
            "it.ticket.comment",
            "it.ticket.manage",
            "it.analytics.read",
        ]) {
            await expect(
                resolver.resolve(actorWithUnsupportedChannel, capability),
            ).resolves.toMatchObject({
                capability,
                allowed: false,
                scopes: [],
                reason: "CHANNEL_NOT_SUPPORTED",
            });
        }

        expect(load).not.toHaveBeenCalled();
        expect(loadMany).not.toHaveBeenCalled();
    });

    it("fails closed on malformed ADMIN target persistence", async () => {
        const resolver = createAuthorizationResolver({
            repository: {
                load: async () => resolution({
                    userGrants: [userGrant("OWN")],
                }),
                loadMany: async () => resolution(),
            },
        });

        await expect(
            resolver.resolve(actor({ systemRole: "ADMIN" }), CAPABILITY),
        ).rejects.toMatchObject({
            name: "AuthorizationConfigurationError",
            code: "UNSUPPORTED_PERSISTED_SCOPE",
        });
    });
});

describe("authorization error contracts", () => {
    it("exposes typed configuration errors without HTTP transport fields", () => {
        const error = new AuthorizationConfigurationError(
            "UNSUPPORTED_PERSISTED_SCOPE",
            "invalid test configuration",
            { capabilityKey: CAPABILITY, scope: "OWN" },
        );

        expect(error).toMatchObject({
            name: "AuthorizationConfigurationError",
            code: "UNSUPPORTED_PERSISTED_SCOPE",
            details: { capabilityKey: CAPABILITY, scope: "OWN" },
        });
        expect("status" in error).toBe(false);
    });
});
