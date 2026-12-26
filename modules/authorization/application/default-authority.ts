import type { AuthorizationActor, AuthorizationScope } from "../contracts";
import { CAPABILITY_KEYS, type RegisteredCapabilityKey } from "../registry";
import type { AuthorizationAdministrationEffectiveAccessProvider } from "./administration-types";
import { normalizeAuthorizationScopes } from "./evaluator";
import { createAuthorizationResolver } from "./resolver";
import type { AuthorizationResolutionData } from "./types";

const NO_CONFIGURED_AUTHORITY: AuthorizationResolutionData = Object.freeze({
    userGrants: Object.freeze([]),
    memberships: Object.freeze([]),
    teamRoleGrants: Object.freeze([]),
});

const UNCONFIGURED_RESOLVER = createAuthorizationResolver({
    repository: {
        load: async () => NO_CONFIGURED_AUTHORITY,
        loadMany: async () => NO_CONFIGURED_AUTHORITY,
    },
});

/** The IDs identify nobody: nothing in this derivation reads the database. */
const BASELINE_ACTOR: AuthorizationActor = Object.freeze({
    userId: 1,
    employeeId: 1,
    systemRole: "USER",
    channel: "DASHBOARD",
});

/**
 * Derives what every eligible person has on the Dashboard with no grant, by
 * asking the domain inspectors about an actor without configured authority.
 * A registered capability without a Dashboard row is an error, because a
 * missing inspector must not look like "no default".
 */
export async function deriveDefaultDashboardScopes(
    provider: AuthorizationAdministrationEffectiveAccessProvider,
): Promise<ReadonlyMap<RegisteredCapabilityKey, readonly AuthorizationScope[]>> {
    const rows = await provider.inspect({
        actor: BASELINE_ACTOR,
        dashboardDecisions: await UNCONFIGURED_RESOLVER.resolveMany(
            BASELINE_ACTOR,
            CAPABILITY_KEYS,
        ),
        resolver: UNCONFIGURED_RESOLVER,
    });

    const scopesByCapability = new Map<RegisteredCapabilityKey, AuthorizationScope[]>();
    for (const row of rows) {
        if (row.context.channel !== "DASHBOARD") continue;
        const scopes = scopesByCapability.get(row.capability) ?? [];
        scopes.push(...row.defaultScopes);
        scopesByCapability.set(row.capability, scopes);
    }

    return new Map(CAPABILITY_KEYS.map((key) => {
        const scopes = scopesByCapability.get(key);
        if (scopes === undefined) {
            throw new Error(`Effective-access provider omitted capability on the Dashboard: ${key}`);
        }
        return [key, normalizeAuthorizationScopes(scopes)] as const;
    }));
}
