import { z } from "zod";

const positiveIdentifier = z
    .number()
    .int()
    .refine(Number.isSafeInteger)
    .positive();

const stableKey = z
    .string()
    .min(1)
    .max(191)
    .refine((value) => value === value.trim());

const displayName = z.string().trim().min(1).max(191);
const description = z.string().trim().max(191).nullable().optional();

export const createAuthorizationTeamSchema = z.object({
    key: stableKey,
    name: displayName,
    description,
}).strict();

export const updateAuthorizationTeamSchema = z.object({
    name: displayName.optional(),
    description,
    isActive: z.boolean().optional(),
}).strict().refine(
    (value) => Object.keys(value).length > 0,
    { message: "At least one Team field is required" },
);

export const createAuthorizationTeamRoleSchema = z.object({
    key: stableKey,
    name: displayName,
}).strict();

export const updateAuthorizationTeamRoleSchema = z.object({
    name: displayName.optional(),
    isActive: z.boolean().optional(),
}).strict().refine(
    (value) => Object.keys(value).length > 0,
    { message: "At least one TeamRole field is required" },
);

export const addAuthorizationTeamMemberSchema = z.object({
    userId: positiveIdentifier,
    teamRoleId: positiveIdentifier.nullable().optional(),
}).strict();

export const changeAuthorizationTeamMemberRoleSchema = z.object({
    teamRoleId: positiveIdentifier.nullable(),
}).strict();

export const authorizationCapabilityGrantSchema = z.object({
    capabilityKey: z.string().min(1).max(191),
    scope: z.string().min(1).max(191),
}).strict();

/** Upper bound of additions and removals together in one grant batch. */
export const AUTHORIZATION_GRANT_CHANGES_MAX = 100;

/** Identity of a grant within one target, safe for unvalidated text. */
export function capabilityGrantIdentity(
    grant: { readonly capabilityKey: string; readonly scope: string },
): string {
    return JSON.stringify([grant.capabilityKey, grant.scope]);
}

export const authorizationCapabilityGrantChangesSchema = z.object({
    add: z.array(authorizationCapabilityGrantSchema),
    remove: z.array(authorizationCapabilityGrantSchema),
}).strict().refine(
    ({ add, remove }) => {
        const count = add.length + remove.length;
        return count >= 1 && count <= AUTHORIZATION_GRANT_CHANGES_MAX;
    },
    { message: `Between 1 and ${AUTHORIZATION_GRANT_CHANGES_MAX} grant changes are required` },
).refine(
    ({ add, remove }) => {
        const changes = [...add, ...remove];
        return new Set(changes.map(capabilityGrantIdentity)).size === changes.length;
    },
    { message: "A grant may appear only once in a batch" },
);

export type CreateAuthorizationTeamInput = z.infer<
    typeof createAuthorizationTeamSchema
>;
export type UpdateAuthorizationTeamInput = z.infer<
    typeof updateAuthorizationTeamSchema
>;
export type CreateAuthorizationTeamRoleInput = z.infer<
    typeof createAuthorizationTeamRoleSchema
>;
export type UpdateAuthorizationTeamRoleInput = z.infer<
    typeof updateAuthorizationTeamRoleSchema
>;
export type AddAuthorizationTeamMemberInput = z.infer<
    typeof addAuthorizationTeamMemberSchema
>;
export type ChangeAuthorizationTeamMemberRoleInput = z.infer<
    typeof changeAuthorizationTeamMemberRoleSchema
>;
export type AuthorizationCapabilityGrantInput = z.infer<
    typeof authorizationCapabilityGrantSchema
>;
export type AuthorizationCapabilityGrantChangesInput = z.infer<
    typeof authorizationCapabilityGrantChangesSchema
>;

export function isSafeAdministrationIdentifier(value: unknown): value is number {
    return positiveIdentifier.safeParse(value).success;
}

