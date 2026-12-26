import type { AuditAction, Prisma } from "@prisma/client";
import type { ZodType } from "zod";

import { appendAuditInTransaction } from "@/modules/audit";
import type { AuditDetails } from "@/modules/audit";
import {
    hasPrismaErrorCode,
    runSerializableTransaction,
} from "@/lib/db/transaction";
import { lockEmployeeRows, lockUserRows } from "@/lib/db/row-locks";

import { AUTHORIZATION_SCOPES } from "../contracts";
import { CAPABILITY_KEYS } from "../registry";
import {
    assertAuthorizationAdministrationAccess,
} from "./administration";
import {
    buildCapabilityAdministrationCatalog,
} from "./administration-catalog";
import type {
    AuthorizationAdministrationGrantChanges,
    AuthorizationAdministrationMutationActor,
    AuthorizationAdministrationMutationActorState,
    AuthorizationAdministrationMutationContext,
    AuthorizationAdministrationMutationMembership,
    AuthorizationAdministrationMutationRepository,
    AuthorizationAdministrationMutationTeam,
    AuthorizationAdministrationMutationTeamGrant,
    AuthorizationAdministrationMutationTeamRole,
    AuthorizationAdministrationMutationTeamRoleGrant,
    AuthorizationAdministrationMutationTransactionRunner,
} from "./administration-mutation-types";
import {
    addAuthorizationTeamMemberSchema,
    authorizationCapabilityGrantChangesSchema,
    authorizationCapabilityGrantSchema,
    capabilityGrantIdentity,
    changeAuthorizationTeamMemberRoleSchema,
    createAuthorizationTeamRoleSchema,
    createAuthorizationTeamSchema,
    isSafeAdministrationIdentifier,
    updateAuthorizationTeamRoleSchema,
    updateAuthorizationTeamSchema,
    type AddAuthorizationTeamMemberInput,
    type AuthorizationCapabilityGrantChangesInput,
    type AuthorizationCapabilityGrantInput,
    type ChangeAuthorizationTeamMemberRoleInput,
    type CreateAuthorizationTeamInput,
    type CreateAuthorizationTeamRoleInput,
    type UpdateAuthorizationTeamInput,
    type UpdateAuthorizationTeamRoleInput,
} from "./administration-mutation-schemas";
import {
    AuthorizationAdministrationAccessError,
    AuthorizationAdministrationMutationError,
    type AuthorizationAdministrationMutationErrorDetails,
} from "./errors";
import {
    CapabilityGrantValidationError,
    validateCapabilityGrant,
    type ValidatedCapabilityGrant,
} from "./grant-validation";
import { authorizationAdministrationMutationRepository } from "../infrastructure/persistence/authorization-administration-mutation-repository";

export interface AuthorizationAdministrationMutationDependencies {
    readonly repository?: AuthorizationAdministrationMutationRepository;
    readonly transactionRunner?: AuthorizationAdministrationMutationTransactionRunner;
}

interface PersistedGrant {
    readonly capabilityKey: string;
    readonly scope: string;
}

/** The persistence and audit parts of a grant batch that differ per target. */
interface GrantChangeTarget<TGrant extends PersistedGrant> {
    readonly entityType: "Team" | "TeamRole" | "User";
    readonly entityId: number;
    readonly addAction: AuditAction;
    readonly removeAction: AuditAction;
    readonly auditMetadata: Readonly<Record<string, number>>;
    requireTarget(
        tx: Prisma.TransactionClient,
        repository: AuthorizationAdministrationMutationRepository,
    ): Promise<unknown>;
    list(
        tx: Prisma.TransactionClient,
        repository: AuthorizationAdministrationMutationRepository,
    ): Promise<readonly TGrant[]>;
    create(
        tx: Prisma.TransactionClient,
        repository: AuthorizationAdministrationMutationRepository,
        grant: ValidatedCapabilityGrant,
    ): Promise<TGrant>;
    delete(
        tx: Prisma.TransactionClient,
        repository: AuthorizationAdministrationMutationRepository,
        grant: TGrant,
    ): Promise<TGrant>;
}

type MutationCallback<T> = (
    tx: Prisma.TransactionClient,
    repository: AuthorizationAdministrationMutationRepository,
    actor: AuthorizationAdministrationMutationActor,
) => Promise<T>;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalContextString(value: unknown): string | null {
    return typeof value === "string" ? value : null;
}

function getMutationActor(
    context: AuthorizationAdministrationMutationContext,
): AuthorizationAdministrationMutationActor {
    const unknownContext: unknown = context;
    if (!isRecord(unknownContext) || !isRecord(unknownContext.principal)) {
        throw new AuthorizationAdministrationAccessError();
    }

    const principal = assertAuthorizationAdministrationAccess({
        userId: unknownContext.principal.userId,
        systemRole: unknownContext.principal.systemRole,
    });

    return Object.freeze({
        userId: principal.userId,
        userEmail: optionalContextString(unknownContext.userEmail),
        ipAddress: optionalContextString(unknownContext.ipAddress),
        userAgent: optionalContextString(unknownContext.userAgent),
    });
}

// Keep the control-plane predicate here: importing Auth's application helper
// would add Authorization -> Auth -> Employee -> Authorization to the module graph.
function assertCurrentMutationActorIsEligibleAdmin(
    actor: AuthorizationAdministrationMutationActorState | null,
): void {
    if (
        actor === null
        || actor.role !== "ADMIN"
        || !actor.isActive
        || actor.deletedAt !== null
        || actor.employee === null
        || actor.employee.status !== "ACTIVE"
        || actor.employee.deletedAt !== null
    ) {
        throw new AuthorizationAdministrationAccessError();
    }
}

function parseMutationInput<T>(schema: ZodType<T>, input: unknown): T {
    const result = schema.safeParse(input);
    if (!result.success) {
        throw new AuthorizationAdministrationMutationError(
            "INVALID_INPUT",
            "Invalid Authorization Administration mutation input",
        );
    }
    return result.data;
}

function assertTargetId(value: number, label: string): void {
    if (!isSafeAdministrationIdentifier(value)) {
        throw new AuthorizationAdministrationMutationError(
            "INVALID_INPUT",
            `Invalid Authorization Administration ${label}`,
        );
    }
}

function mutationError(
    code: ConstructorParameters<typeof AuthorizationAdministrationMutationError>[0],
    message: string,
    details: AuthorizationAdministrationMutationErrorDetails = {},
): never {
    throw new AuthorizationAdministrationMutationError(code, message, details);
}

async function runMutation<T>(
    context: AuthorizationAdministrationMutationContext,
    dependencies: AuthorizationAdministrationMutationDependencies,
    callback: MutationCallback<T>,
): Promise<T> {
    const actor = getMutationActor(context);
    const repository = dependencies.repository
        ?? authorizationAdministrationMutationRepository;
    const transactionRunner = dependencies.transactionRunner
        ?? ((operation) => runSerializableTransaction(operation));
    const actorEmployeeIdLockHint = await repository.findActorEmployeeIdLockHint(actor.userId);

    try {
        return await transactionRunner(async (tx) => {
            // Keep the same Employee -> User order as Employee lifecycle and
            // system-role mutations. The pre-transaction ID is only a lock
            // hint; verify the persisted link before reading Employee state.
            await lockEmployeeRows(
                tx,
                actorEmployeeIdLockHint === null ? [] : [actorEmployeeIdLockHint],
            );
            await lockUserRows(tx, [actor.userId]);
            const currentEmployeeId = await repository.findActorEmployeeId(tx, actor.userId);
            if (currentEmployeeId !== actorEmployeeIdLockHint || currentEmployeeId === null) {
                throw new AuthorizationAdministrationAccessError();
            }
            const currentActor = await repository.findActorStateById(tx, actor.userId);
            assertCurrentMutationActorIsEligibleAdmin(currentActor);
            return callback(tx, repository, actor);
        });
    } catch (error) {
        if (error instanceof AuthorizationAdministrationMutationError) {
            throw error;
        }
        if (hasPrismaErrorCode(error, "P2002")) {
            mutationError("CONFLICT", "Authorization Administration state conflicts with another change");
        }
        if (hasPrismaErrorCode(error, "P2025")) {
            mutationError("NOT_FOUND", "Authorization Administration target was not found");
        }
        if (hasPrismaErrorCode(error, "P2003")) {
            mutationError("CONFLICT", "Authorization Administration relationship is no longer valid");
        }
        throw error;
    }
}

async function appendAuthorizationAudit(
    tx: Prisma.TransactionClient,
    actor: AuthorizationAdministrationMutationActor,
    action: AuditAction,
    entityType: string,
    entityId: number,
    details: AuditDetails,
): Promise<void> {
    await appendAuditInTransaction(tx, {
        action,
        entityType,
        entityId,
        userId: actor.userId,
        userEmail: actor.userEmail,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        details,
    });
}

function mutationDetails(
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
    metadata: Record<string, unknown>,
): AuditDetails {
    return {
        before: before ?? undefined,
        after: after ?? undefined,
        metadata,
    };
}

function notFound(label: string, details: AuthorizationAdministrationMutationErrorDetails = {}): never {
    return mutationError("NOT_FOUND", `${label} was not found`, details);
}

function conflict(label: string, details: AuthorizationAdministrationMutationErrorDetails = {}): never {
    return mutationError("CONFLICT", `${label} conflicts with existing configuration`, details);
}

async function requireTeam(
    tx: Prisma.TransactionClient,
    repository: AuthorizationAdministrationMutationRepository,
    teamId: number,
): Promise<AuthorizationAdministrationMutationTeam> {
    const team = await repository.findTeamById(tx, teamId);
    return team ?? notFound("Team", { teamId });
}

async function requireTeamRoleInTeam(
    tx: Prisma.TransactionClient,
    repository: AuthorizationAdministrationMutationRepository,
    teamId: number,
    teamRoleId: number,
): Promise<AuthorizationAdministrationMutationTeamRole> {
    const role = await repository.findTeamRoleById(tx, teamRoleId);
    if (role === null) return notFound("TeamRole", { teamRoleId, teamId });
    if (role.teamId !== teamId) {
        return mutationError(
            "TEAM_ROLE_TEAM_MISMATCH",
            "TeamRole does not belong to the requested Team",
            { teamId, teamRoleId },
        );
    }
    return role;
}

async function requireUser(
    tx: Prisma.TransactionClient,
    repository: AuthorizationAdministrationMutationRepository,
    userId: number,
): Promise<void> {
    const user = await repository.findUserById(tx, userId);
    if (user === null) notFound("User", { userId });
}

function catalogByKey(): ReadonlyMap<string, ReturnType<typeof buildCapabilityAdministrationCatalog>[number]> {
    return new Map(
        buildCapabilityAdministrationCatalog().map((capability) => [
            capability.key,
            capability,
        ] as const),
    );
}

function validateOrdinaryGrant(
    input: AuthorizationCapabilityGrantInput,
    source: "TEAM" | "TEAM_ROLE" | "USER",
): ValidatedCapabilityGrant {
    let validated: ValidatedCapabilityGrant;
    try {
        validated = validateCapabilityGrant(input);
    } catch (error) {
        if (!(error instanceof CapabilityGrantValidationError)) throw error;
        return mutationError(
            error.code,
            error.message,
            { capabilityKey: input.capabilityKey, scope: input.scope },
        );
    }

    if (source === "USER" && validated.scope === "TEAM") {
        return mutationError(
            "DIRECT_TEAM_SCOPE_REQUIRES_ORIGIN",
            "A direct User grant cannot carry TEAM scope without an originating Team",
            { capabilityKey: validated.capabilityKey, scope: validated.scope },
        );
    }

    const capability = catalogByKey().get(validated.capabilityKey);
    if (capability === undefined) {
        return mutationError(
            "INVALID_AUTHORIZATION_CONFIGURATION",
            "Capability administration readiness is not defined",
            { capabilityKey: validated.capabilityKey, scope: validated.scope },
        );
    }
    if (
        capability.administrativelyGrantable !== true
        || capability.administrativeStatus !== "GRANTABLE"
    ) {
        if (capability.administrativeStatus === "POLICY_ACTIVATION_REQUIRED") {
            return mutationError(
                "CAPABILITY_POLICY_ACTIVATION_REQUIRED",
                "Capability requires explicit policy activation before ordinary mutation",
                { capabilityKey: validated.capabilityKey, scope: validated.scope },
            );
        }
        if (capability.administrativeStatus === "DEFERRED") {
            return mutationError(
                "CAPABILITY_DEFERRED",
                "Capability administration is deferred",
                { capabilityKey: validated.capabilityKey, scope: validated.scope },
            );
        }
        return mutationError(
            "INVALID_AUTHORIZATION_CONFIGURATION",
            "Capability is not administratively grantable",
            { capabilityKey: validated.capabilityKey, scope: validated.scope },
        );
    }

    return validated;
}

function validatePersistedGrantForImpact(
    grant: {
        readonly capabilityKey: string;
        readonly scope: string;
    },
    source: "TEAM" | "TEAM_ROLE" | "USER",
    details: AuthorizationAdministrationMutationErrorDetails,
): void {
    let validated: ValidatedCapabilityGrant;
    try {
        validated = validateCapabilityGrant(grant);
    } catch (error) {
        if (!(error instanceof CapabilityGrantValidationError)) throw error;
        mutationError(
            "INVALID_AUTHORIZATION_CONFIGURATION",
            "Affected persisted authorization configuration is invalid",
            { ...details, capabilityKey: grant.capabilityKey, scope: grant.scope },
        );
    }

    if (source === "USER" && validated.scope === "TEAM") {
        mutationError(
            "INVALID_AUTHORIZATION_CONFIGURATION",
            "Affected direct User configuration has no valid Team origin",
            { ...details, capabilityKey: grant.capabilityKey, scope: grant.scope },
        );
    }

    const capability = catalogByKey().get(validated.capabilityKey);
    if (capability === undefined) {
        mutationError(
            "INVALID_AUTHORIZATION_CONFIGURATION",
            "Affected capability administration readiness is not defined",
            { ...details, capabilityKey: grant.capabilityKey, scope: grant.scope },
        );
    }
    if (
        capability.administrativelyGrantable !== true
        || capability.administrativeStatus !== "GRANTABLE"
    ) {
        if (capability.administrativeStatus === "POLICY_ACTIVATION_REQUIRED") {
            mutationError(
                "CAPABILITY_POLICY_ACTIVATION_REQUIRED",
                "Affected capability requires explicit policy activation",
                { ...details, capabilityKey: grant.capabilityKey, scope: grant.scope },
            );
        }
        if (capability.administrativeStatus === "DEFERRED") {
            mutationError(
                "CAPABILITY_DEFERRED",
                "Affected capability administration is deferred",
                { ...details, capabilityKey: grant.capabilityKey, scope: grant.scope },
            );
        }
        mutationError(
            "INVALID_AUTHORIZATION_CONFIGURATION",
            "Affected capability is not administratively grantable",
            { ...details, capabilityKey: grant.capabilityKey, scope: grant.scope },
        );
    }
}

function assertTeamGrantOrigin(
    grant: AuthorizationAdministrationMutationTeamGrant,
    teamId: number,
): void {
    if (grant.teamId !== teamId) {
        mutationError(
            "INVALID_AUTHORIZATION_CONFIGURATION",
            "Affected Team grant has an invalid origin",
            { teamId, capabilityKey: grant.capabilityKey, scope: grant.scope },
        );
    }
}

function assertTeamRoleGrantOrigin(
    grant: AuthorizationAdministrationMutationTeamRoleGrant,
    teamId: number,
    teamRoleId?: number,
): void {
    if (grant.teamId !== teamId || (teamRoleId !== undefined && grant.teamRoleId !== teamRoleId)) {
        mutationError(
            "INVALID_AUTHORIZATION_CONFIGURATION",
            "Affected TeamRole grant has an invalid origin",
            {
                teamId,
                teamRoleId: teamRoleId ?? grant.teamRoleId,
                capabilityKey: grant.capabilityKey,
                scope: grant.scope,
            },
        );
    }
}

async function assertTeamApplicabilitySafe(
    tx: Prisma.TransactionClient,
    repository: AuthorizationAdministrationMutationRepository,
    teamId: number,
): Promise<void> {
    const memberships = await repository.listMembershipsForTeam(tx, teamId);
    for (const membership of memberships) {
        assertMembershipIntegrity(membership, teamId);
    }
    if (memberships.length === 0) return;

    const [teamGrants, roleGrants] = await Promise.all([
        repository.listTeamGrants(tx, teamId),
        repository.listTeamRoleGrantsForTeam(tx, teamId),
    ]);
    for (const grant of teamGrants) {
        assertTeamGrantOrigin(grant, teamId);
        validatePersistedGrantForImpact(grant, "TEAM", { teamId });
    }

    const activeRoleIds = new Set<number>();
    for (const membership of memberships) {
        if (membership.role?.isActive === true) {
            activeRoleIds.add(membership.role.id);
        }
    }
    for (const grant of roleGrants) {
        if (!activeRoleIds.has(grant.teamRoleId)) continue;
        assertTeamRoleGrantOrigin(grant, teamId);
        validatePersistedGrantForImpact(grant, "TEAM_ROLE", {
            teamId,
            teamRoleId: grant.teamRoleId,
        });
    }
}

async function assertTeamRoleGrantsSafe(
    tx: Prisma.TransactionClient,
    repository: AuthorizationAdministrationMutationRepository,
    teamId: number,
    teamRoleId: number,
): Promise<void> {
    const grants = await repository.listTeamRoleGrants(tx, teamRoleId);
    for (const grant of grants) {
        assertTeamRoleGrantOrigin(grant, teamId, teamRoleId);
        validatePersistedGrantForImpact(grant, "TEAM_ROLE", {
            teamId,
            teamRoleId,
        });
    }
}

async function assertTeamRoleApplicabilitySafe(
    tx: Prisma.TransactionClient,
    repository: AuthorizationAdministrationMutationRepository,
    teamId: number,
    teamRoleId: number,
): Promise<void> {
    const memberships = await repository.listMembershipsForTeam(tx, teamId);
    let hasAffectedMembership = false;
    for (const membership of memberships) {
        if (
            membership.teamRoleId === teamRoleId
            || membership.role?.id === teamRoleId
        ) {
            assertMembershipIntegrity(membership, teamId);
            hasAffectedMembership = true;
        }
    }
    if (!hasAffectedMembership) return;

    await assertTeamRoleGrantsSafe(tx, repository, teamId, teamRoleId);
}

async function assertMembershipApplicabilitySafe(
    tx: Prisma.TransactionClient,
    repository: AuthorizationAdministrationMutationRepository,
    team: AuthorizationAdministrationMutationTeam,
    roles: readonly (AuthorizationAdministrationMutationTeamRole | null)[],
    includeTeamGrants: boolean,
): Promise<void> {
    if (!team.isActive) return;

    if (includeTeamGrants) {
        const teamGrants = await repository.listTeamGrants(tx, team.id);
        for (const grant of teamGrants) {
            assertTeamGrantOrigin(grant, team.id);
            validatePersistedGrantForImpact(grant, "TEAM", { teamId: team.id });
        }
    }

    const uniqueRoleIds = new Set<number>();
    for (const role of roles) {
        if (role === null || !role.isActive || uniqueRoleIds.has(role.id)) continue;
        uniqueRoleIds.add(role.id);
        await assertTeamRoleGrantsSafe(tx, repository, team.id, role.id);
    }
}

function assertMembershipIntegrity(
    membership: AuthorizationAdministrationMutationMembership,
    teamId: number,
): void {
    const roleMatches = membership.role === null
        ? membership.teamRoleId === null
        : membership.teamRoleId === membership.role.id
            && membership.role.teamId === teamId;
    if (membership.teamId !== teamId || !roleMatches) {
        mutationError(
            "INVALID_AUTHORIZATION_CONFIGURATION",
            "Persisted TeamMembership has an invalid TeamRole relationship",
            {
                teamId,
                teamRoleId: membership.teamRoleId ?? membership.role?.id,
                userId: membership.userId,
            },
        );
    }
}

function teamSnapshot(team: AuthorizationAdministrationMutationTeam): Record<string, unknown> {
    return {
        name: team.name,
        description: team.description,
        isActive: team.isActive,
    };
}

function roleSnapshot(role: AuthorizationAdministrationMutationTeamRole): Record<string, unknown> {
    return {
        teamId: role.teamId,
        key: role.key,
        name: role.name,
        isActive: role.isActive,
    };
}

function membershipSnapshot(
    membership: Pick<AuthorizationAdministrationMutationMembership, "teamId" | "userId" | "teamRoleId">,
): Record<string, unknown> {
    return {
        teamId: membership.teamId,
        userId: membership.userId,
        teamRoleId: membership.teamRoleId,
    };
}

function grantSnapshot(
    grant: { readonly capabilityKey: string; readonly scope: string } | null,
): Record<string, unknown> {
    return grant === null
        ? { present: false }
        : {
            present: true,
            capabilityKey: grant.capabilityKey,
            scope: grant.scope,
        };
}

const CAPABILITY_ORDER: ReadonlyMap<string, number> = new Map(
    CAPABILITY_KEYS.map((key, index) => [key, index] as const),
);

function compareInRegistryOrder(
    left: ValidatedCapabilityGrant,
    right: ValidatedCapabilityGrant,
): number {
    return (CAPABILITY_ORDER.get(left.capabilityKey) ?? 0)
        - (CAPABILITY_ORDER.get(right.capabilityKey) ?? 0)
        || AUTHORIZATION_SCOPES.indexOf(left.scope)
        - AUTHORIZATION_SCOPES.indexOf(right.scope);
}

function toGrantInput(grant: PersistedGrant): AuthorizationCapabilityGrantInput {
    return { capabilityKey: grant.capabilityKey, scope: grant.scope };
}

/**
 * Applies additions and removals to one target in one transaction.
 *
 * Ensure semantics: adding a grant that exists, or removing one that does not,
 * is reported as `unchanged`, with no write, no audit entry and no error. A
 * request that is repeated after a lost response therefore succeeds with
 * everything in `unchanged`.
 */
async function changeCapabilityGrants<TGrant extends PersistedGrant>(
    context: AuthorizationAdministrationMutationContext,
    input: unknown,
    source: "TEAM" | "TEAM_ROLE" | "USER",
    target: GrantChangeTarget<TGrant>,
    dependencies: AuthorizationAdministrationMutationDependencies,
): Promise<AuthorizationAdministrationGrantChanges> {
    const data: AuthorizationCapabilityGrantChangesInput = parseMutationInput(
        authorizationCapabilityGrantChangesSchema,
        input,
    );
    const additions = data.add
        .map((grant) => validateOrdinaryGrant(grant, source))
        .sort(compareInRegistryOrder);
    const removals = data.remove
        .map((grant) => validateOrdinaryGrant(grant, source))
        .sort(compareInRegistryOrder);

    // The callback can run again after a retry, so it owns all of its state.
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        await target.requireTarget(tx, repository);
        const existing = new Map(
            (await target.list(tx, repository)).map((grant) => [
                capabilityGrantIdentity(grant),
                grant,
            ] as const),
        );
        const added: AuthorizationCapabilityGrantInput[] = [];
        const removed: AuthorizationCapabilityGrantInput[] = [];
        const unchanged: AuthorizationCapabilityGrantInput[] = [];
        const appendGrantAudit = (
            action: AuditAction,
            before: PersistedGrant | null,
            after: PersistedGrant | null,
            grant: PersistedGrant,
        ): Promise<void> => appendAuthorizationAudit(
            tx,
            actor,
            action,
            target.entityType,
            target.entityId,
            mutationDetails(
                grantSnapshot(before),
                grantSnapshot(after),
                { ...target.auditMetadata, ...toGrantInput(grant) },
            ),
        );

        for (const removal of removals) {
            const current = existing.get(capabilityGrantIdentity(removal));
            if (current === undefined) {
                unchanged.push(toGrantInput(removal));
                continue;
            }
            const grant = await target.delete(tx, repository, current);
            await appendGrantAudit(target.removeAction, grant, null, grant);
            removed.push(toGrantInput(grant));
        }
        for (const addition of additions) {
            if (existing.has(capabilityGrantIdentity(addition))) {
                unchanged.push(toGrantInput(addition));
                continue;
            }
            const grant = await target.create(tx, repository, addition);
            await appendGrantAudit(target.addAction, null, grant, grant);
            added.push(toGrantInput(grant));
        }

        return { added, removed, unchanged };
    });
}

export async function createAuthorizationAdministrationTeam(
    context: AuthorizationAdministrationMutationContext,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationMutationTeam> {
    const data: CreateAuthorizationTeamInput = parseMutationInput(
        createAuthorizationTeamSchema,
        input,
    );
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        if (await repository.findTeamByKey(tx, data.key) !== null) {
            return conflict("Team");
        }
        const team = await repository.createTeam(tx, {
            key: data.key,
            name: data.name,
            description: data.description ?? null,
        });
        await appendAuthorizationAudit(
            tx,
            actor,
            "TEAM_CREATE",
            "Team",
            team.id,
            mutationDetails(
                null,
                { key: team.key, ...teamSnapshot(team) },
                { teamKey: team.key },
            ),
        );
        return team;
    });
}

export async function updateAuthorizationAdministrationTeam(
    context: AuthorizationAdministrationMutationContext,
    teamId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationMutationTeam> {
    assertTargetId(teamId, "Team identifier");
    const data: UpdateAuthorizationTeamInput = parseMutationInput(
        updateAuthorizationTeamSchema,
        input,
    );
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        const current = await requireTeam(tx, repository, teamId);
        const next = {
            name: data.name ?? current.name,
            description: data.description === undefined
                ? current.description
                : data.description,
            isActive: data.isActive ?? current.isActive,
        };
        if (
            current.name === next.name
            && current.description === next.description
            && current.isActive === next.isActive
        ) {
            return mutationError("NO_STATE_CHANGE", "Team update does not change state", { teamId });
        }
        if (current.isActive !== next.isActive) {
            await assertTeamApplicabilitySafe(tx, repository, teamId);
        }
        const updated = await repository.updateTeam(tx, teamId, next);
        await appendAuthorizationAudit(
            tx,
            actor,
            current.isActive && !updated.isActive ? "TEAM_DISABLE" : "TEAM_UPDATE",
            "Team",
            updated.id,
            mutationDetails(
                teamSnapshot(current),
                teamSnapshot(updated),
                { teamKey: updated.key },
            ),
        );
        return updated;
    });
}

export async function createAuthorizationAdministrationTeamRole(
    context: AuthorizationAdministrationMutationContext,
    teamId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationMutationTeamRole> {
    assertTargetId(teamId, "Team identifier");
    const data: CreateAuthorizationTeamRoleInput = parseMutationInput(
        createAuthorizationTeamRoleSchema,
        input,
    );
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        await requireTeam(tx, repository, teamId);
        if (await repository.findTeamRoleByTeamAndKey(tx, teamId, data.key) !== null) {
            return conflict("TeamRole", { teamId });
        }
        const role = await repository.createTeamRole(tx, {
            teamId,
            key: data.key,
            name: data.name,
        });
        await appendAuthorizationAudit(
            tx,
            actor,
            "TEAM_ROLE_CREATE",
            "TeamRole",
            role.id,
            mutationDetails(
                null,
                roleSnapshot(role),
                { teamId, roleKey: role.key },
            ),
        );
        return role;
    });
}

export async function updateAuthorizationAdministrationTeamRole(
    context: AuthorizationAdministrationMutationContext,
    teamId: number,
    teamRoleId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationMutationTeamRole> {
    assertTargetId(teamId, "Team identifier");
    assertTargetId(teamRoleId, "TeamRole identifier");
    const data: UpdateAuthorizationTeamRoleInput = parseMutationInput(
        updateAuthorizationTeamRoleSchema,
        input,
    );
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        await requireTeam(tx, repository, teamId);
        const current = await requireTeamRoleInTeam(tx, repository, teamId, teamRoleId);
        const next = {
            name: data.name ?? current.name,
            isActive: data.isActive ?? current.isActive,
        };
        if (current.name === next.name && current.isActive === next.isActive) {
            return mutationError("NO_STATE_CHANGE", "TeamRole update does not change state", { teamId, teamRoleId });
        }
        if (current.isActive !== next.isActive) {
            const team = await requireTeam(tx, repository, teamId);
            if (team.isActive) {
                await assertTeamRoleApplicabilitySafe(tx, repository, teamId, teamRoleId);
            }
        }
        const updated = await repository.updateTeamRole(tx, teamRoleId, next);
        await appendAuthorizationAudit(
            tx,
            actor,
            current.isActive && !updated.isActive ? "TEAM_ROLE_DISABLE" : "TEAM_ROLE_UPDATE",
            "TeamRole",
            updated.id,
            mutationDetails(
                roleSnapshot(current),
                roleSnapshot(updated),
                { teamId, roleKey: updated.key },
            ),
        );
        return updated;
    });
}

export async function addAuthorizationAdministrationTeamMember(
    context: AuthorizationAdministrationMutationContext,
    teamId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationMutationMembership> {
    assertTargetId(teamId, "Team identifier");
    const data: AddAuthorizationTeamMemberInput = parseMutationInput(
        addAuthorizationTeamMemberSchema,
        input,
    );
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        const team = await requireTeam(tx, repository, teamId);
        await requireUser(tx, repository, data.userId);
        const existing = await repository.findMembership(tx, teamId, data.userId);
        if (existing !== null) {
            return mutationError("DUPLICATE_MEMBERSHIP", "TeamMembership already exists", { teamId, userId: data.userId });
        }
        const role = data.teamRoleId === undefined || data.teamRoleId === null
            ? null
            : await requireTeamRoleInTeam(tx, repository, teamId, data.teamRoleId);
        await assertMembershipApplicabilitySafe(tx, repository, team, [role], true);
        const membership = await repository.createMembership(tx, {
            teamId,
            userId: data.userId,
            teamRoleId: role?.id ?? null,
        });
        await appendAuthorizationAudit(
            tx,
            actor,
            "TEAM_MEMBER_ADD",
            "Team",
            teamId,
            mutationDetails(
                null,
                membershipSnapshot(membership),
                { teamId, targetUserId: data.userId },
            ),
        );
        return membership;
    });
}

export async function removeAuthorizationAdministrationTeamMember(
    context: AuthorizationAdministrationMutationContext,
    teamId: number,
    userId: number,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationMutationMembership> {
    assertTargetId(teamId, "Team identifier");
    assertTargetId(userId, "User identifier");
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        const team = await requireTeam(tx, repository, teamId);
        const membership = await repository.findMembership(tx, teamId, userId);
        if (membership === null) return notFound("TeamMembership", { teamId, userId });
        assertMembershipIntegrity(membership, teamId);
        await assertMembershipApplicabilitySafe(tx, repository, team, [membership.role], true);
        const removed = await repository.deleteMembership(tx, teamId, userId);
        await appendAuthorizationAudit(
            tx,
            actor,
            "TEAM_MEMBER_REMOVE",
            "Team",
            teamId,
            mutationDetails(
                membershipSnapshot(membership),
                null,
                { teamId, targetUserId: userId },
            ),
        );
        return removed;
    });
}

export async function changeAuthorizationAdministrationTeamMemberRole(
    context: AuthorizationAdministrationMutationContext,
    teamId: number,
    userId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationMutationMembership> {
    assertTargetId(teamId, "Team identifier");
    assertTargetId(userId, "User identifier");
    const data: ChangeAuthorizationTeamMemberRoleInput = parseMutationInput(
        changeAuthorizationTeamMemberRoleSchema,
        input,
    );
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        const team = await requireTeam(tx, repository, teamId);
        const membership = await repository.findMembership(tx, teamId, userId);
        if (membership === null) return notFound("TeamMembership", { teamId, userId });
        assertMembershipIntegrity(membership, teamId);
        if (membership.teamRoleId === data.teamRoleId) {
            return mutationError("NO_STATE_CHANGE", "TeamMembership role does not change", { teamId, userId });
        }
        const newRole = data.teamRoleId === null
            ? null
            : await requireTeamRoleInTeam(tx, repository, teamId, data.teamRoleId);
        await assertMembershipApplicabilitySafe(tx, repository, team, [membership.role, newRole], false);
        const updated = await repository.updateMembershipRole(
            tx,
            teamId,
            userId,
            newRole?.id ?? null,
        );
        await appendAuthorizationAudit(
            tx,
            actor,
            "TEAM_MEMBER_ROLE_CHANGE",
            "Team",
            teamId,
            mutationDetails(
                { teamRoleId: membership.teamRoleId },
                { teamRoleId: updated.teamRoleId },
                { teamId, targetUserId: userId },
            ),
        );
        return updated;
    });
}

export async function addAuthorizationAdministrationTeamGrant(
    context: AuthorizationAdministrationMutationContext,
    teamId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationMutationTeamGrant> {
    assertTargetId(teamId, "Team identifier");
    const data: AuthorizationCapabilityGrantInput = parseMutationInput(
        authorizationCapabilityGrantSchema,
        input,
    );
    const validated = validateOrdinaryGrant(data, "TEAM");
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        await requireTeam(tx, repository, teamId);
        if (await repository.findTeamGrant(tx, teamId, validated.capabilityKey, validated.scope) !== null) {
            return mutationError("DUPLICATE_GRANT", "Team capability grant already exists", { teamId, capabilityKey: validated.capabilityKey, scope: validated.scope });
        }
        const grant = await repository.createTeamGrant(tx, {
            teamId,
            capabilityKey: validated.capabilityKey,
            scope: validated.scope,
        });
        await appendAuthorizationAudit(
            tx,
            actor,
            "TEAM_CAPABILITY_GRANT_UPDATE",
            "Team",
            teamId,
            mutationDetails(
                grantSnapshot(null),
                grantSnapshot(grant),
                { teamId, capabilityKey: grant.capabilityKey, scope: grant.scope },
            ),
        );
        return grant;
    });
}

export async function removeAuthorizationAdministrationTeamGrant(
    context: AuthorizationAdministrationMutationContext,
    teamId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationMutationTeamGrant> {
    assertTargetId(teamId, "Team identifier");
    const data: AuthorizationCapabilityGrantInput = parseMutationInput(
        authorizationCapabilityGrantSchema,
        input,
    );
    const validated = validateOrdinaryGrant(data, "TEAM");
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        await requireTeam(tx, repository, teamId);
        const existing = await repository.findTeamGrant(tx, teamId, validated.capabilityKey, validated.scope);
        if (existing === null) {
            return notFound("Team capability grant", { teamId, capabilityKey: validated.capabilityKey, scope: validated.scope });
        }
        const removed = await repository.deleteTeamGrant(tx, existing);
        await appendAuthorizationAudit(
            tx,
            actor,
            "TEAM_CAPABILITY_GRANT_UPDATE",
            "Team",
            teamId,
            mutationDetails(
                grantSnapshot(removed),
                grantSnapshot(null),
                { teamId, capabilityKey: removed.capabilityKey, scope: removed.scope },
            ),
        );
        return removed;
    });
}

export async function addAuthorizationAdministrationTeamRoleGrant(
    context: AuthorizationAdministrationMutationContext,
    teamId: number,
    teamRoleId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationMutationTeamRoleGrant> {
    assertTargetId(teamId, "Team identifier");
    assertTargetId(teamRoleId, "TeamRole identifier");
    const data: AuthorizationCapabilityGrantInput = parseMutationInput(
        authorizationCapabilityGrantSchema,
        input,
    );
    const validated = validateOrdinaryGrant(data, "TEAM_ROLE");
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        await requireTeamRoleInTeam(tx, repository, teamId, teamRoleId);
        if (await repository.findTeamRoleGrant(tx, teamRoleId, validated.capabilityKey, validated.scope) !== null) {
            return mutationError("DUPLICATE_GRANT", "TeamRole capability grant already exists", { teamId, teamRoleId, capabilityKey: validated.capabilityKey, scope: validated.scope });
        }
        const grant = await repository.createTeamRoleGrant(tx, {
            teamRoleId,
            teamId,
            capabilityKey: validated.capabilityKey,
            scope: validated.scope,
        });
        assertTeamRoleGrantOrigin(grant, teamId, teamRoleId);
        await appendAuthorizationAudit(
            tx,
            actor,
            "TEAM_ROLE_CAPABILITY_GRANT_UPDATE",
            "TeamRole",
            teamRoleId,
            mutationDetails(
                grantSnapshot(null),
                grantSnapshot(grant),
                { teamId, teamRoleId, capabilityKey: grant.capabilityKey, scope: grant.scope },
            ),
        );
        return grant;
    });
}

export async function removeAuthorizationAdministrationTeamRoleGrant(
    context: AuthorizationAdministrationMutationContext,
    teamId: number,
    teamRoleId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationMutationTeamRoleGrant> {
    assertTargetId(teamId, "Team identifier");
    assertTargetId(teamRoleId, "TeamRole identifier");
    const data: AuthorizationCapabilityGrantInput = parseMutationInput(
        authorizationCapabilityGrantSchema,
        input,
    );
    const validated = validateOrdinaryGrant(data, "TEAM_ROLE");
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        await requireTeamRoleInTeam(tx, repository, teamId, teamRoleId);
        const existing = await repository.findTeamRoleGrant(tx, teamRoleId, validated.capabilityKey, validated.scope);
        if (existing === null) {
            return notFound("TeamRole capability grant", { teamId, teamRoleId, capabilityKey: validated.capabilityKey, scope: validated.scope });
        }
        assertTeamRoleGrantOrigin(existing, teamId, teamRoleId);
        const removed = await repository.deleteTeamRoleGrant(tx, existing);
        await appendAuthorizationAudit(
            tx,
            actor,
            "TEAM_ROLE_CAPABILITY_GRANT_UPDATE",
            "TeamRole",
            teamRoleId,
            mutationDetails(
                grantSnapshot(removed),
                grantSnapshot(null),
                { teamId, teamRoleId, capabilityKey: removed.capabilityKey, scope: removed.scope },
            ),
        );
        return removed;
    });
}

export async function addAuthorizationAdministrationUserGrant(
    context: AuthorizationAdministrationMutationContext,
    userId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<{ readonly userId: number; readonly capabilityKey: string; readonly scope: string }> {
    assertTargetId(userId, "User identifier");
    const data: AuthorizationCapabilityGrantInput = parseMutationInput(
        authorizationCapabilityGrantSchema,
        input,
    );
    const validated = validateOrdinaryGrant(data, "USER");
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        await requireUser(tx, repository, userId);
        if (await repository.findUserGrant(tx, userId, validated.capabilityKey, validated.scope) !== null) {
            return mutationError("DUPLICATE_GRANT", "User capability grant already exists", { userId, capabilityKey: validated.capabilityKey, scope: validated.scope });
        }
        const grant = await repository.createUserGrant(tx, {
            userId,
            capabilityKey: validated.capabilityKey,
            scope: validated.scope,
        });
        await appendAuthorizationAudit(
            tx,
            actor,
            "USER_CAPABILITY_GRANT_ADD",
            "User",
            userId,
            mutationDetails(
                grantSnapshot(null),
                grantSnapshot(grant),
                { userId, capabilityKey: grant.capabilityKey, scope: grant.scope },
            ),
        );
        return grant;
    });
}

export async function removeAuthorizationAdministrationUserGrant(
    context: AuthorizationAdministrationMutationContext,
    userId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<{ readonly userId: number; readonly capabilityKey: string; readonly scope: string }> {
    assertTargetId(userId, "User identifier");
    const data: AuthorizationCapabilityGrantInput = parseMutationInput(
        authorizationCapabilityGrantSchema,
        input,
    );
    const validated = validateOrdinaryGrant(data, "USER");
    return runMutation(context, dependencies, async (tx, repository, actor) => {
        await requireUser(tx, repository, userId);
        const existing = await repository.findUserGrant(tx, userId, validated.capabilityKey, validated.scope);
        if (existing === null) {
            return notFound("User capability grant", { userId, capabilityKey: validated.capabilityKey, scope: validated.scope });
        }
        const removed = await repository.deleteUserGrant(tx, existing);
        await appendAuthorizationAudit(
            tx,
            actor,
            "USER_CAPABILITY_GRANT_REMOVE",
            "User",
            userId,
            mutationDetails(
                grantSnapshot(removed),
                grantSnapshot(null),
                { userId, capabilityKey: removed.capabilityKey, scope: removed.scope },
            ),
        );
        return removed;
    });
}

/** Changes the grants of one Team atomically; see `changeCapabilityGrants` for its ensure semantics. */
export async function changeAuthorizationAdministrationTeamGrants(
    context: AuthorizationAdministrationMutationContext,
    teamId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationGrantChanges> {
    assertTargetId(teamId, "Team identifier");
    return changeCapabilityGrants(context, input, "TEAM", {
        entityType: "Team",
        entityId: teamId,
        addAction: "TEAM_CAPABILITY_GRANT_UPDATE",
        removeAction: "TEAM_CAPABILITY_GRANT_UPDATE",
        auditMetadata: { teamId },
        requireTarget: (tx, repository) => requireTeam(tx, repository, teamId),
        list: (tx, repository) => repository.listTeamGrants(tx, teamId),
        create: (tx, repository, grant) => repository.createTeamGrant(tx, { teamId, ...grant }),
        delete: (tx, repository, grant) => repository.deleteTeamGrant(tx, grant),
    }, dependencies);
}

/** Changes the grants of one TeamRole atomically; see `changeCapabilityGrants` for its ensure semantics. */
export async function changeAuthorizationAdministrationTeamRoleGrants(
    context: AuthorizationAdministrationMutationContext,
    teamId: number,
    teamRoleId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationGrantChanges> {
    assertTargetId(teamId, "Team identifier");
    assertTargetId(teamRoleId, "TeamRole identifier");
    return changeCapabilityGrants(context, input, "TEAM_ROLE", {
        entityType: "TeamRole",
        entityId: teamRoleId,
        addAction: "TEAM_ROLE_CAPABILITY_GRANT_UPDATE",
        removeAction: "TEAM_ROLE_CAPABILITY_GRANT_UPDATE",
        auditMetadata: { teamId, teamRoleId },
        requireTarget: (tx, repository) => requireTeamRoleInTeam(tx, repository, teamId, teamRoleId),
        list: (tx, repository) => repository.listTeamRoleGrants(tx, teamRoleId),
        create: async (tx, repository, grant) => {
            const created = await repository.createTeamRoleGrant(tx, { teamRoleId, teamId, ...grant });
            assertTeamRoleGrantOrigin(created, teamId, teamRoleId);
            return created;
        },
        delete: (tx, repository, grant) => {
            assertTeamRoleGrantOrigin(grant, teamId, teamRoleId);
            return repository.deleteTeamRoleGrant(tx, grant);
        },
    }, dependencies);
}

/** Changes the direct grants of one User atomically; see `changeCapabilityGrants` for its ensure semantics. */
export async function changeAuthorizationAdministrationUserGrants(
    context: AuthorizationAdministrationMutationContext,
    userId: number,
    input: unknown,
    dependencies: AuthorizationAdministrationMutationDependencies = {},
): Promise<AuthorizationAdministrationGrantChanges> {
    assertTargetId(userId, "User identifier");
    return changeCapabilityGrants(context, input, "USER", {
        entityType: "User",
        entityId: userId,
        addAction: "USER_CAPABILITY_GRANT_ADD",
        removeAction: "USER_CAPABILITY_GRANT_REMOVE",
        auditMetadata: { userId },
        requireTarget: (tx, repository) => requireUser(tx, repository, userId),
        list: (tx, repository) => repository.listUserGrants(tx, userId),
        create: (tx, repository, grant) => repository.createUserGrant(tx, { userId, ...grant }),
        delete: (tx, repository, grant) => repository.deleteUserGrant(tx, grant),
    }, dependencies);
}
