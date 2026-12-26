# Authorization

How the system decides whether a signed-in person may do something, and what to change when a rule is added. The code wins over this document. The capability list, supported scopes and channels are in [`modules/authorization/registry.ts`](../../modules/authorization/registry.ts); this document does not repeat them.

Related: [session and identity](auth-session.md), [module boundaries](module-boundaries.md), [IT module](it-module-design.md), [runtime hardening](runtime-hardening.md).

## Decision path

```text
authenticated account and active Employee      (lib/auth, modules/line)
  -> registered capability and supported channel
  -> default policy of the domain
     + configured Team, TeamRole and User grants
  -> channel policy of the domain
  -> resource and relationship predicate       (owner, creator, assignee, approver)
  -> workflow, validation, locking, version
  -> allow or deny
```

A capability is only one step. `ALL` removes the relationship restriction of its own capability. It does not skip authentication, account state, workflow state, stock or quota rules, version checks, idempotency or audit.

## System role is not business authority

`User.role` (`ADMIN` or `USER`) controls the control plane only:

- Authorization Administration (pages, API and application service);
- changing a system role, with self-demotion and last-administrator protection;
- first-account bootstrap;
- announcement management.

The resolver and the composition function never read the role to decide a business capability. An `ADMIN` and a `USER` with the same Employee, channel, relationships and grants get the same answer. An `ADMIN` who must manage stock, read audit logs or recover a leave request needs a configured grant like everyone else.

Do not add an `if (role === "ADMIN")` branch to a business route, query, notification audience or menu. An earlier design gave `ADMIN` every capability implicitly. It was removed because nobody could see or revoke that authority, and because account-only administrators passed checks that require an active Employee.

A user with `ALL` is not an administrator. Do not use `scopes.includes("ALL")` to detect one.

## Sources of authority

| Source | Meaning | Where |
|---|---|---|
| Default policy | What every eligible person has with no configuration | `default<Domain>Scopes` in the adapter of each domain |
| Team grant | Shared by all members of an active Team | `TeamCapabilityGrant` |
| TeamRole grant | Members holding that active role in an active Team | `TeamRoleCapabilityGrant` |
| User grant | An exception for one person | `UserCapabilityGrant` |

Rules:

- Authority is additive. The effective scopes are the union of the default policy and all applicable grants.
- A narrower grant never reduces the default. Removing one grant removes only what that grant added, so access can remain through another source. Check effective access after a removal, not only that the row is gone.
- There is no deny grant, wildcard, priority, role inheritance, nested Team or policy language. Do not add one to solve a single case; narrow the default policy instead.
- Default policy is code. It is never written to the database as a grant and is never shown as one.
- A Team is not a Department. Never infer a Team, or any authority, from Department, manager, position, job title, Team name or role name.
- Prefer Team or TeamRole grants for shared duties. Use a User grant for a real exception.
- `modules/authorization/application/seed.ts` seeds nothing on purpose. Do not back-fill grants from old administrator accounts.

## Scopes

The vocabulary is `OWN`, `CREATED`, `ASSIGNED`, `TEAM`, `ALL`. A scope is not a query. The owning domain turns it into a predicate:

- `OWN`: `StockRequest.requestedBy`, the Leave request's Employee, the Ticket requester User, or the notification's User.
- `CREATED`: the Routine task creator.
- `ASSIGNED`: Routine task assignees and occurrence assignees are two separate relations. In Leave it is the effective approver, `exceptionApproverId` first and then `approverId`, never the request owner.
- `TEAM`: only valid on a Team or TeamRole grant, and it carries `constraint.teamId`. No registered capability supports it today. A predicate builder that meets a scope it does not implement must return an impossible predicate, never an unrestricted one.
- `ALL`: covers every narrower scope when scopes are normalized. The individual grants stay in the decision so their origin can be shown.

The owner always comes from the trusted actor. An owner, requester, employee, role, capability or channel sent by a client is never authority.

`scope=all` or a similar parameter is the view that the user asked for. It never creates `ALL`. Without effective `ALL` the server answers with the narrower relationship view or denies.

## Channels

`DASHBOARD` and `LIFF_SELF_SERVICE` are chosen by the route, never by the request. `/api/**` is transport, not a channel. `SYSTEM` exists in the contract, but no capability registers it.

LIFF differs by domain, on purpose:

| Domain | LIFF behaviour |
|---|---|
| Routine | Clamped to self-service scopes after composition, even with a configured `ALL`. Occurrence administration and export are denied. The reference response leaves out the employee list. |
| IT | Clamped to `OWN`. Queue management and analytics are denied. |
| Stock | Not clamped. A configured `stock.request.process` grant works in LIFF because issuing from the phone is a supported job. Inventory and reports are not registered for LIFF. |
| Leave | Self-service and assigned approval. `leave.cancellation.decide` is Dashboard only; the LIFF cancellation decision is authorized by the Leave approver relationship, with administrative recovery switched off. |

Adding a channel to a registry entry does not remove the clamp in the domain.

## Resolver

`modules/authorization/application/resolver.ts` exports the `authorization` singleton:

- `resolve`, `can`, `require`, `getScopes` for one capability;
- `resolveMany` for several capabilities from one batched load; use it for projections;
- `resolveInTransaction` for a mutation, reading grants through the caller's transaction.

It checks the registry and the channel before it reads the database. It evaluates only grants from active Teams, active roles and current memberships.

It fails closed. The denial reasons are:

| Reason | Meaning |
|---|---|
| `UNKNOWN_CAPABILITY` | The key is not registered |
| `CHANNEL_NOT_SUPPORTED` | The capability does not exist on this channel |
| `NO_APPLICABLE_GRANT` | Nothing configured applies |

Only `NO_APPLICABLE_GRANT` may continue to the default policy. The other two stay denied.

Bad stored data throws `AuthorizationConfigurationError`: an unknown stored key, an unsupported scope, a direct User `TEAM` grant, or a Team and role that do not match. A route answers with a generic server error and logs only the error type and code. Never catch it and continue as "no grant".

`composeAuthorizationAuthority` in `application/composition.ts` does the union. It rejects a default scope that the capability does not support, and any default `TEAM` scope.

A domain never calls the resolver from a route or component. Each domain has one adapter, `modules/<module>/application/authorization.ts`; Email Request has its own under `modules/it/application/email-request/`. The adapter holds the capability list, the default scopes, the channel policy and the presentation projection.

## Checking again inside the transaction

A route-time decision can be stale. A mutation that depends on authority must do the following in its own transaction, in this order:

1. Lock the Employee row, then the User row, using `lib/db/row-locks.ts`. All paths use the same order, and IDs are locked in ascending order, so they do not deadlock on each other.
2. Read the User and Employee again. Both must be active and still linked. The Employee ID read before the transaction is only a hint for which row to lock.
3. Build the actor from the current row, not from the session.
4. Call `resolveInTransaction` and compose the default policy.
5. Lock and check the resource, then write.

When a person is written as an assignee or approver, that Employee row is also locked and re-read before the write. Without this, an offboarding running at the same time could leave work assigned to a person who has left.

Limits that are accepted today:

- The resolver does not lock grant or membership rows. A grant removed after the read takes effect on the next request.
- Employee creation and CSV import check authority at the route only. Import can partly succeed.
- Image upload checks the capability before reading the body and again just before the file is written. The file write cannot be rolled back with the database.

## Persistence rules

Models are in `prisma/schema.prisma`: `Team`, `TeamRole`, `TeamMembership`, and the three grant tables.

- The database stores capability keys and scopes as strings. It never defines a capability; the registry does.
- `TeamRole` has a unique `(teamId, id)` so that the composite foreign key on membership can only point to a role of the same Team. Keep both together.
- A grant is present or absent; it has no active flag. Teams and roles have `isActive`.
- Relations use `onDelete: Restrict`. Disable a Team or role; do not delete it. Keys do not change after creation.
- Change configuration only through Authorization Administration. SQL, scripts and seeders skip validation and audit.

## Authorization Administration

Commands are in `application/administration-mutations.ts`. Each one runs in a serializable transaction, checks again that the actor is an active `ADMIN` with an active Employee, validates the grant against the registry, and writes the audit entry in the same transaction. If the audit write fails, the change is rolled back. Every mutating route uses the trusted-mutation guard.

The batch command (`PATCH` on the three grant paths) is the only way to change grants through the API. It adds and removes grants of one Team, TeamRole or User in one transaction, so a permission set is never left partly changed. It has ensure semantics: a grant that is already present, or already absent, is returned as `unchanged` with no write and no audit entry, and a repeated request is safe. Every real change gets its own audit entry. One invalid item rejects the whole batch. The administration screen saves through this command; [its design](../engineering/permission-administration.md) is in Thai.

Activating a Team or role, or changing a membership, validates the stored grants it would switch on before it takes effect.

Effective access for a person is shown as three separate parts: default, additional (configured) and effective. Each domain supplies its own rows through `application/effective-access.ts`, or from the adapter itself for Routine and Email Request, and `app/_lib/authorization/effective-access.ts` combines them. It is an explanation for operators, not a simulation: ownership, workflow and account state are still checked at run time.

The overview gives each capability its `defaultScopes`: what every eligible person has on the Dashboard with no grant. `application/default-authority.ts` derives them by running the same inspectors for an actor without configured authority. It does not read the database, and there is no second table to maintain.

Labels shown to administrators are in `presentation/dashboard/permission-presentation.ts`. That file holds wording only, not policy.

## Presentation is not enforcement

`getCurrentUserProjection()` in `app/_lib/auth/current-user.ts` and `getLiffCapabilities()` in `modules/line/application/liff.ts` build boolean flags from the same resolver and composition as the server checks. Menus, tabs and buttons use them.

- A hidden button protects nothing. The route or the mutation must check independently.
- Project each operation from its own capability. Reading does not imply updating, processing does not imply reading all requests, and managing approvers does not imply approving.
- A global flag such as `canUpdateTasks` is not permission for one record. Combine it with the per-record result from the server.
- An expected denial becomes `false`. A configuration or database error must propagate, not look like a missing permission.
- After an unclear LIFF session recovery, load the projection again and do not retry the mutation automatically.

## Notification recipients

Broad notification audiences come from capability, not from role or an email list in the environment. `findActiveUsersWithConfiguredCapabilityScope` in `application/recipient-lookup.ts` returns active users who have an explicit grant with the requested scope.

- It does not apply the default policy. Otherwise a person who may read only their own tasks could receive organization-wide notices.
- A person with broken grant data is left out and logged; the others still receive the message.
- It answers "who should be told". Do not use it to decide whether someone may act.

| Audience | Capability with `ALL` |
|---|---|
| New or cancelled stock request | `stock.request.process` |
| Low stock | `stock.inventory.manage` |
| Routine readers in the broad reminder scopes | `routine.task.read` |
| New Email Request | `email.request.read` |
| IT operators | `it.ticket.read`, `it.ticket.comment` and `it.ticket.manage` together |

Audiences that depend on a relationship, such as a task assignee, a leave approver or a Ticket requester, stay in the owning domain. `scripts/check-architecture.mjs` rejects an `ADMIN` role check in the Routine, Stock and Email Request recipient files.

## Rules that are easy to break

- **Leave recovery** needs `leave.recovery.manage` and also the Leave conditions: no available approver, not the owner, a reason, and a valid state. The capability opens the recovery path; it is not a general approval right.
- **Exception approver**: when no valid approver exists, the request waits for recovery. Never pick an administrator as a substitute approver.
- **Leave attachments** can be read only by the requester and the approvers of that request. No system role or grant opens them.
- **Stock cancellation wording** depends on whose request it is, not on the role of the person who cancels.
- **Notification inbox** requires `OWN` exactly. A wider scope does not open another person's inbox.
- **Audit export**: there is no capability for exporting audit logs. `audit.read` covers reading only, and log cleanup is a system job with its own secret.

## Adding a capability

1. `modules/authorization/registry.ts`: add the key (`domain.resource.action`), description, scopes and channels. Register only what the feature needs now.
2. `modules/authorization/application/administration-catalog.ts`: classify it. The map is exhaustive, so type-checking fails until you do. Use `CENTRAL_ONLY` when the default is empty and `CENTRAL_WITH_DEFAULT_POLICY` otherwise.
3. `modules/authorization/presentation/dashboard/permission-presentation.ts`: add the Thai label and description. A capability with grantable scopes, meaning scopes that its default does not already cover, also needs a `grantLabel` that says what the grant adds. A test fails without it. Its place in the file is its place in the checklist.
4. The domain adapter: capability list, default scopes, LIFF policy, presentation field and its type.
5. The domain's effective-access inspector. For a domain that has none, also add it to `app/_lib/authorization/effective-access.ts`. Without a row for every registered channel the administrator does not see the grant, and the completeness test in `__tests__/api/authorization-administration-effective-access.test.ts` fails.
6. The route, and the transaction of every mutation.
7. Tests: registry, catalog, adapter defaults for `USER` and `ADMIN`, denial without a grant, LIFF behaviour, and the route itself.

Decide the default first. An empty default means that nobody can use the feature until an administrator adds a grant, so plan the grants together with the release.

Renaming or removing a key makes stored grants invalid, and invalid grants fail closed for the people who hold them. Migrate the stored rows in the same release.

## Checking production data

`npm run authorization:production:preflight` reads the target database and reports invalid grants, inactive sources, redundant authority and missing authorization migrations. It never writes. It needs `DATABASE_URL`, `NODE_ENV` and `AUTHORIZATION_PREFLIGHT_ENVIRONMENT`, and it ends with an error when it finds a blocker. Read every warning; a warning is not a pass.
