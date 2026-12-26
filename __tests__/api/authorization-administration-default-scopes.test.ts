import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/prisma", () => ({
    prisma: new Proxy({}, {
        get(_target, property): never {
            throw new Error(`Unexpected database access: ${String(property)}`);
        },
    }),
}));

import {
    authorizationAdministrationEffectiveAccessProvider,
} from "@/app/_lib/authorization/effective-access";
import {
    getAuthorizationAdministrationOverview,
    type AuthorizationAdministrationOverviewCapability,
    type AuthorizationAdministrationRepository,
    type RegisteredCapabilityKey,
} from "@/modules/authorization";

const REPOSITORY: AuthorizationAdministrationRepository = {
    listTeams: async () => [],
    findTeamById: async () => null,
    findUserById: async () => null,
    searchUsers: async () => [],
};

let capabilities: readonly AuthorizationAdministrationOverviewCapability[];

beforeAll(async () => {
    const overview = await getAuthorizationAdministrationOverview(
        { userId: 41, systemRole: "ADMIN" },
        {
            repository: REPOSITORY,
            effectiveAccessProvider: authorizationAdministrationEffectiveAccessProvider,
        },
    );
    capabilities = overview.capabilities;
});

describe("Authorization Administration default scopes", () => {
    it.each<[RegisteredCapabilityKey, readonly string[]]>([
        ["employee.read", ["ALL"]],
        ["routine.task.read", ["CREATED", "ASSIGNED"]],
        ["stock.request.read", ["OWN"]],
        ["leave.report.read", ["ASSIGNED"]],
        ["it.ticket.read", ["OWN"]],
        ["stock.request.process", []],
    ])("derives the default of %s from its domain inspector without the database", (key, expected) => {
        expect(capabilities.find((capability) => capability.key === key)?.defaultScopes)
            .toEqual(expected);
    });

    it("keeps the grantable scopes of every capability in a shape that the UI supports", () => {
        // The administration UI shows nothing, one switch, or an OWN/ALL choice.
        // A new shape needs a UI decision before it is allowed here.
        const allowedShape = /^(?:|[A-Z]+|OWN,ALL)$/;
        const unsupported = capabilities.flatMap(({ key, supportedScopes, defaultScopes }) => {
            const grantable = defaultScopes.includes("ALL")
                ? []
                : supportedScopes.filter((scope) => !defaultScopes.includes(scope));
            const shape = grantable.join(",");
            return allowedShape.test(shape) ? [] : [`${key}: ${shape}`];
        });

        expect(capabilities.length).toBeGreaterThan(0);
        expect(unsupported).toEqual([]);
    });
});
