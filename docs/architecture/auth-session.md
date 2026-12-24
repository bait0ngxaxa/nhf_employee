# Sessions and identity

How a person signs in, how a session stays valid, and how a User account, an Employee and a LINE identity relate. The code wins over this document.

Related: [authorization](authorization.md) for what a signed-in person may do, and [runtime hardening](runtime-hardening.md) for refresh rotation, rate limits, CSRF and the LIFF link check.

## Who owns what

| Concern | Owner |
|---|---|
| Credentials, `User` account fields, refresh tokens, password reset, system role | `modules/auth` |
| Employee record, employment status, display name, hierarchy | `modules/employee` |
| LINE ID token, LINE account link, LIFF session | `modules/line` |
| Cookies, request guards and thin session adapters | `lib/auth` |
| The combined current-user projection for pages and `/api/auth/me` | `app/_lib/auth/current-user.ts` |

`AuthRefreshToken` and `PasswordResetToken` are read and written only in `modules/auth/infrastructure/persistence`. `LineAccountLink` is read and written only in `modules/line/infrastructure/persistence`. The architecture check enforces both.

Many tables point to `User`. That does not make their data part of Auth.

## Account and Employee

A `User` is a login account. An `Employee` is a person in the workforce. They are linked one to one through `User.employeeId`, and each has its own state:

- `User.isActive` and `User.deletedAt`: may this account sign in.
- `Employee.status` and `Employee.deletedAt`: is this person working here.

Keep the checks separate. An account is usable for work only when both sides are active.

The strictness differs by layer:

| Layer | Account without an Employee |
|---|---|
| `resolveAuthenticatedAccount` and hybrid login | Accepted. The account is a valid identity |
| `requireApiSession`, `requireAdminSession` | Rejected |
| `requireActiveWorkforceSession` and all LIFF routes | Rejected |
| Current-user projection, so every Dashboard page | Rejected |

So an account with no Employee can sign in and then see no page. Accounts are created from an Employee record, so this should not happen in normal use. Do not relax the later checks to make it work.

Suspending or offboarding an Employee updates the account in the same transaction: it deactivates the account, increases `User.tokenVersion` and revokes every refresh token. The Employee module calls a provider interface that Auth implements, and the route binds the two, so the modules do not import each other in a circle. Nobody can deactivate their own account or the last usable administrator.

## Web session

A session has two cookies, both `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax`, path `/`:

- **Access token** (`__Host-nhf_at`): a short HS256 JWT with the user, role, session family (`sid`) and token version (`ver`). The secret is `AUTH_ACCESS_TOKEN_SECRET`; a secret that is too short is refused.
- **Refresh token** (`__Host-nhf_rt`): an opaque random value. The database keeps only its SHA-256 hash.

Lifetimes and their environment variables are in `lib/auth/hybrid/tokens.ts`.

A valid signature is not enough. For every API request the server also checks:

1. the session family still has an active refresh token;
2. the account is active and not deleted;
3. `ver` equals `User.tokenVersion`;
4. the Employee, when linked, is active.

The role in the token is not used for decisions. The current role comes from the database. This is why a revoked session or a changed role takes effect on the next request and not when the access token expires.

`proxy.ts` checks only the signature. It exists to send people to the right page and protects nothing by itself.

### Ending a session

| Action | Effect |
|---|---|
| Sign out | Revokes the whole family of the current refresh token |
| Sign out everywhere | Revokes every refresh token of the user |
| Revoke one device | Revokes the whole family of the chosen row |
| Password reset | Increases `tokenVersion` and revokes every refresh token |
| Suspend, offboard or reactivate an Employee | Increases `tokenVersion` and revokes every refresh token |

A system-role change does not end sessions, because the role is read from the database.

Revoked and expired refresh rows are deleted by `POST /api/auth/cleanup`, which needs a shared secret and an external cron job. See the [deployment runbook](../operations/production-deployment.md).

### Browser side

`modules/auth/client.ts` holds the provider and the forms. It refreshes on a timer, when a tab becomes visible after a while, and after a `401`.

- Refresh is single-flight within one tab. Tabs do not coordinate, so the server tolerates a near-simultaneous refresh.
- After a `401` and a successful refresh, only `GET` and `HEAD` are sent again. A mutation is never replayed automatically: the first attempt may already have been committed.
- A return path must be a safe internal path. Use `lib/auth/return-path.ts` for new code.
- Client code must not import the server entry, Prisma, password hashing or token signing.

## Current-user projection

`getCurrentUserProjection()` combines the account, the Employee, Team names and the capability flags of each domain. It is wrapped in `React.cache`, so a layout and a page in the same render share one result.

Do not replace this with a module-level cache or a time-based one. A new request must read the session and the grants again. `/api/auth/me` runs the projection separately for the same reason.

Auth does not know about leave approval, departments or other features. Those fields are added here from the owning module.

## Sign-up

Sign-up is open only to people who already have an Employee record with the same organization email.

1. Look up the email as an account and as an Employee, and hash the password before the transaction.
2. In a serializable transaction, lock the Employee row and check the email, status and existing link again.
3. Create the account with the Employee's name and email. The role is `USER`, or `ADMIN` when the email is in the bootstrap list (`lib/ssot/admin-bootstrap.ts`).

The database unique constraints are the last protection against a double submit. Sign-up does not create a session; the browser signs in afterwards.

## Password reset

- The request always gives the same answer, whether the account exists, is inactive, or the limit is reached. The email is sent after the response, so timing does not reveal it either.
- The reset link uses only the configured public origin, never the request's `Host` header. Without that setting no token is created, so a working earlier link is not destroyed.
- The token is random, stored as a hash, valid for one hour, and usable once. A new request expires the earlier unused links for that email, so only one link is valid at a time. A request refused by the limit leaves the latest link valid.
- Resetting claims the token, changes the password, increases `tokenVersion` and revokes every session in one serializable transaction. If two requests use the same token, only one succeeds.

The password rules for sign-up and for reset differ today. Both are in `lib/validations/auth.ts`.

## System role

`changeSystemRole` in `modules/auth/application/system-role.ts` is the only way to change a role after sign-up. In one serializable transaction it locks the Employee rows and then the User rows, checks that the actor is still a usable administrator, and writes the audit entry.

- Promotion requires an active account with an active Employee.
- Nobody can demote themselves.
- The last usable administrator cannot be demoted or offboarded. "Usable" means an active account linked to an active Employee. The set of administrators is locked and counted again, so two demotions at the same time cannot both succeed.

A role change creates no business grants and removes none.

## LINE identity

One User has at most one LINE account, and one LINE account belongs to at most one User. Linking the same pair again is accepted. Linking either side to someone else is a conflict. There is no unlink or reassign flow.

Linking needs a signed-in web session with an active Employee, plus a verified LINE ID token. The token is checked with LINE for issuer, audience and expiry, and is never stored.

The LIFF session is separate from the web session. It is a cookie (`nhf_liff_session`) with its own purpose, issuer and audience, and it carries the User, the Employee and the LINE user. It is not a refresh token: when it expires, the LIFF app gets a new ID token from LINE and starts a new session.

Every LIFF request checks again that the account and Employee are active, that the Employee still matches, and that the LINE link is still the same.

In the LIFF client, session recovery is also single-flight and replays only `GET` and `HEAD`.

## Audit

Sign-in success and failure, refresh security failures, sign-out, password reset and account creation are written as best effort: a failed audit write does not block the person. A role change is different, because its audit entry is in the same transaction.

Never write a password, a token or a raw session family ID to an audit entry or a log. Use `getAuditFamilyCorrelation` when events must be connected.
