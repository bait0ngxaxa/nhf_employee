import type {
    AuthorizationAdministrationGrantProjectionData,
    AuthorizationAdministrationOverviewData,
    AuthorizationAdministrationTeamDetailData,
    AuthorizationAdministrationUserDetailData,
    AuthorizationCapabilityGrantInput,
} from "./types";

/**
 * Pure rules of the permission checklist. They decide what to offer and what
 * to send; the server still decides whether a change is allowed.
 */

export type PermissionAudience = "TEAM" | "TEAM_ROLE" | "USER";

export type PermissionCapability = Pick<
    AuthorizationAdministrationOverviewData["capabilities"][number],
    "key" | "domain" | "supportedScopes" | "defaultScopes" | "administrativelyGrantable"
>;

export interface OwnGrant extends AuthorizationCapabilityGrantInput {
    /** False when the default policy already covers the grant, so it changes nothing. */
    readonly hasEffect: boolean;
}

export interface InheritedGrant extends AuthorizationCapabilityGrantInput {
    readonly source: string;
}

export interface PermissionDraft {
    /** Desired scope of each capability the user touched; null removes the grant. */
    readonly scopes: ReadonlyMap<string, string | null>;
    /** Identities of grants without effect that the user unticked. */
    readonly removedWithoutEffect: ReadonlySet<string>;
}

export interface PermissionChange {
    readonly kind: "ADD" | "CHANGE" | "REMOVE";
    readonly capabilityKey: string;
    readonly from: string | null;
    readonly to: string | null;
    readonly hasEffect: boolean;
}

export interface GrantChangePlan {
    readonly add: readonly AuthorizationCapabilityGrantInput[];
    readonly remove: readonly AuthorizationCapabilityGrantInput[];
    /** What the user reads: a scope change is one item, not an add and a remove. */
    readonly changes: readonly PermissionChange[];
}

export interface PermissionRow {
    readonly capabilityKey: string;
    readonly domain: string;
    readonly locked: boolean;
    /** Scope after the draft; null when the target has no grant of its own. */
    readonly scope: string | null;
    readonly choices: readonly string[];
    readonly change: PermissionChange | null;
    readonly persisted: boolean;
    readonly inherited: readonly InheritedGrant[];
}

export const EMPTY_PERMISSION_DRAFT: PermissionDraft = Object.freeze({
    scopes: new Map<string, string | null>(),
    removedWithoutEffect: new Set<string>(),
});

export const TEAM_INHERITED_SOURCE = "ทุกคนในทีมได้อยู่แล้ว";

const IT_MANAGE_CAPABILITY = "it.ticket.manage";
const IT_OPERATOR_COMPANIONS = ["it.ticket.read", "it.ticket.comment"] as const;

export function grantIdentity(grant: AuthorizationCapabilityGrantInput): string {
    return JSON.stringify([grant.capabilityKey, grant.scope]);
}

/** Widest scope first, so it is also the default choice. */
function widestFirst(scopes: readonly string[]): readonly string[] {
    return scopes.includes("ALL")
        ? ["ALL", ...scopes.filter((scope) => scope !== "ALL")]
        : scopes;
}

export function getGrantableScopes(
    capability: PermissionCapability,
    audience: PermissionAudience,
): readonly string[] {
    const defaults: readonly string[] = capability.defaultScopes;
    if (!capability.administrativelyGrantable || defaults.includes("ALL")) return [];
    return widestFirst(capability.supportedScopes.filter((scope) =>
        !defaults.includes(scope) && !(audience === "USER" && scope === "TEAM")));
}

export function isBaseCapability(
    capability: PermissionCapability,
    audience: PermissionAudience,
): boolean {
    return capability.defaultScopes.length > 0
        && getGrantableScopes(capability, audience).length === 0;
}

export function getOwnGrants(
    grants: readonly AuthorizationAdministrationGrantProjectionData[],
    capabilities: readonly PermissionCapability[],
    audience: PermissionAudience,
): readonly OwnGrant[] {
    const grantable = new Map(capabilities.map((capability) =>
        [capability.key as string, getGrantableScopes(capability, audience)]));
    return grants
        .filter((grant) => grant.validation.status === "VALID")
        .map(({ capabilityKey, scope }) => ({
            capabilityKey,
            scope,
            hasEffect: grantable.get(capabilityKey)?.includes(scope) ?? false,
        }));
}

export function getTeamRoleInheritedGrants(
    team: Pick<AuthorizationAdministrationTeamDetailData, "teamGrants">,
): readonly InheritedGrant[] {
    return team.teamGrants
        .filter((grant) => grant.validation.status === "VALID")
        .map(({ capabilityKey, scope }) => ({
            capabilityKey,
            scope,
            source: TEAM_INHERITED_SOURCE,
        }));
}

export function getUserInheritedGrants(
    user: Pick<AuthorizationAdministrationUserDetailData, "resolverEffectivePermissions">,
): readonly InheritedGrant[] {
    return user.resolverEffectivePermissions.flatMap((permission) =>
        permission.grants.flatMap((grant) => {
            const { origin } = grant;
            if (origin.type === "USER") return [];
            const team = `ทีม${origin.team?.name ?? "ที่ต้องตรวจสอบ"}`;
            const source = origin.type === "TEAM"
                ? `ได้จาก${team}`
                : `ได้จากหน้าที่ ${origin.teamRole?.name ?? "ที่ต้องตรวจสอบ"} ใน${team}`;
            return [{ capabilityKey: grant.capability, scope: grant.scope, source }];
        }));
}

export function describeSources(grants: readonly InheritedGrant[]): string {
    return [...new Set(grants.map((grant) => grant.source))].join(" · ");
}

export function coversScope(
    inherited: readonly InheritedGrant[],
    scope: string,
): boolean {
    return inherited.some((grant) => grant.scope === "ALL" || grant.scope === scope);
}

function groupByCapability<T extends AuthorizationCapabilityGrantInput>(
    grants: readonly T[],
): ReadonlyMap<string, readonly T[]> {
    const groups = new Map<string, T[]>();
    for (const grant of grants) {
        const group = groups.get(grant.capabilityKey);
        if (group) group.push(grant);
        else groups.set(grant.capabilityKey, [grant]);
    }
    return groups;
}

function widestScope(grants: readonly OwnGrant[]): string | null {
    const scopes = grants.map((grant) => grant.scope);
    return widestFirst(scopes)[0] ?? null;
}

/** Computed against the current grants, so an item satisfied elsewhere disappears. */
export function planGrantChanges(
    ownGrants: readonly OwnGrant[],
    draft: PermissionDraft,
): GrantChangePlan {
    const add: AuthorizationCapabilityGrantInput[] = [];
    const remove: AuthorizationCapabilityGrantInput[] = [];
    const changes: PermissionChange[] = [];
    const effective = groupByCapability(ownGrants.filter((grant) => grant.hasEffect));

    for (const [capabilityKey, scope] of draft.scopes) {
        const current = effective.get(capabilityKey) ?? [];
        const removed = current.filter((grant) => grant.scope !== scope);
        const missing = scope !== null && !current.some((grant) => grant.scope === scope);
        if (missing) add.push({ capabilityKey, scope });
        remove.push(...removed.map((grant) => ({ capabilityKey, scope: grant.scope })));
        if (!missing && removed.length === 0) continue;
        changes.push({
            kind: scope === null ? "REMOVE" : current.length === 0 ? "ADD" : "CHANGE",
            capabilityKey,
            from: widestScope(current),
            to: scope,
            hasEffect: true,
        });
    }

    for (const grant of ownGrants) {
        if (grant.hasEffect || !draft.removedWithoutEffect.has(grantIdentity(grant))) continue;
        const { capabilityKey, scope } = grant;
        remove.push({ capabilityKey, scope });
        changes.push({ kind: "REMOVE", capabilityKey, from: scope, to: null, hasEffect: false });
    }

    return { add, remove, changes };
}

/** Returning to the persisted scope forgets the touch, so the draft becomes clean. */
export function setDraftScope(
    draft: PermissionDraft,
    ownGrants: readonly OwnGrant[],
    capabilityKey: string,
    scope: string | null,
): PermissionDraft {
    const persisted = widestScope(ownGrants.filter((grant) =>
        grant.hasEffect && grant.capabilityKey === capabilityKey));
    const scopes = new Map(draft.scopes);
    if (scope === persisted) scopes.delete(capabilityKey);
    else scopes.set(capabilityKey, scope);
    return { ...draft, scopes };
}

export function toggleGrantWithoutEffect(
    draft: PermissionDraft,
    grant: AuthorizationCapabilityGrantInput,
): PermissionDraft {
    const identity = grantIdentity(grant);
    const removedWithoutEffect = new Set(draft.removedWithoutEffect);
    if (!removedWithoutEffect.delete(identity)) removedWithoutEffect.add(identity);
    return { ...draft, removedWithoutEffect };
}

export function buildPermissionRows({
    capabilities,
    audience,
    ownGrants,
    inheritedGrants,
    draft,
    plan,
}: {
    readonly capabilities: readonly PermissionCapability[];
    readonly audience: PermissionAudience;
    readonly ownGrants: readonly OwnGrant[];
    readonly inheritedGrants: readonly InheritedGrant[];
    readonly draft: PermissionDraft;
    readonly plan: GrantChangePlan;
}): readonly PermissionRow[] {
    const ownByCapability = groupByCapability(ownGrants.filter((grant) => grant.hasEffect));
    const inheritedByCapability = groupByCapability(inheritedGrants);
    const changeByCapability = new Map(plan.changes
        .filter((change) => change.hasEffect)
        .map((change) => [change.capabilityKey, change]));

    return capabilities.flatMap((capability) => {
        const grantable = getGrantableScopes(capability, audience);
        if (grantable.length === 0) return [];
        const own = ownByCapability.get(capability.key) ?? [];
        const inherited = (inheritedByCapability.get(capability.key) ?? [])
            .filter((grant) => grantable.includes(grant.scope));
        const change = changeByCapability.get(capability.key) ?? null;
        // A pending item stays editable even if a refresh shows a new source for
        // it; otherwise it would be saved with no way to undo it here.
        const locked = own.length === 0
            && change === null
            && grantable.every((scope) => coversScope(inherited, scope));
        const desired = draft.scopes.get(capability.key);
        const scope = desired === undefined ? widestScope(own) : desired;
        return [{
            capabilityKey: capability.key,
            domain: capability.domain,
            locked,
            scope,
            choices: locked ? [] : grantable.filter((candidate) =>
                candidate === scope
                || own.some((grant) => grant.scope === candidate)
                || !coversScope(inherited, candidate)),
            change,
            persisted: own.length > 0,
            inherited,
        }];
    });
}

export function getNextScopeOnToggle(
    row: PermissionRow,
    ownGrants: readonly OwnGrant[],
): string | null {
    if (row.scope !== null) return null;
    return widestScope(ownGrants.filter((grant) =>
        grant.hasEffect && grant.capabilityKey === row.capabilityKey)) ?? row.choices[0] ?? null;
}

/** Receiving Tickets needs reading, replying and managing all of them together. */
export function isIncompleteITOperator(
    rows: readonly Pick<PermissionRow, "capabilityKey" | "scope" | "inherited">[],
): boolean {
    const hasAll = (capabilityKey: string): boolean => {
        const row = rows.find((item) => item.capabilityKey === capabilityKey);
        return row !== undefined
            && (row.scope === "ALL" || row.inherited.some((grant) => grant.scope === "ALL"));
    };
    return hasAll(IT_MANAGE_CAPABILITY) && !IT_OPERATOR_COMPANIONS.every(hasAll);
}

export function summarizeChanges(changes: readonly PermissionChange[]): string {
    const count = (kind: PermissionChange["kind"]): number =>
        changes.filter((change) => change.kind === kind).length;
    const parts = [
        ["เพิ่ม", count("ADD")],
        ["เปลี่ยน", count("CHANGE")],
        ["นำออก", count("REMOVE")],
    ] as const;
    return `${parts
        .filter(([, total]) => total > 0)
        .map(([label, total]) => `${label} ${total}`)
        .join(" · ")} รายการ`;
}
