# Runtime safety

The rules that keep sessions, abuse limits, LIFF access, audit, notifications and transactions correct when requests race, repeat or fail. The code wins over this document.

Related: [sessions and identity](auth-session.md), [authorization](authorization.md), [notifications](../integrations/notifications.md), [production deployment](../operations/production-deployment.md).

## Assumption: one process

Production runs exactly one Next.js process, bound to `127.0.0.1:3000`. PM2 cluster mode, several workers and several hosts are not supported. These parts depend on it:

- the rate limits below, which live in process memory;
- the merging of outbox wakeups for IT Tickets (`lib/server/it-ticket-outbox-wakeup.ts`);
- uploaded files on local disk.

Running more than one process needs a shared atomic limiter and shared file storage first. The request path and its trust boundary are in [Cloudflare Tunnel](../operations/cloudflare-tunnel.md).

## Refresh rotation and reuse detection

Code: `modules/auth/infrastructure/persistence/refresh-token-repository.ts`.

A refresh token is used once. Rotation locks the User row, reads the account and Employee again, revokes the old row and creates one successor. The unique `rotatedFromId` makes a second successor impossible.

What happens when a token arrives that was already rotated:

| Situation | Result |
| --- | --- |
| Within five seconds of the rotation, the successor is active and nobody used this allowance before | `401`, cookies kept, session kept. No token is issued |
| Any later or second use | `401`, the whole family is revoked, a security audit event is written |
| The token was revoked by sign-out and never rotated | `401`, no reuse event |
| Expired, or the account or Employee is no longer active | `401`, the whole family is revoked, a security audit event is written |

The five-second allowance exists because two browser tabs can refresh with the same cookie at once. Without it the slower request destroyed the session of the faster one. It uses server time only and the successor's `lastUsedAt` as a one-time marker.

Rejected alternatives: revoking the family on every repeat (breaks normal users), and accepting every repeat (lets a stolen token live on).

Sign-out, sign-out everywhere, revoking a device, password reset and Employee lifecycle changes all lock the same User row. Whichever commits first, no usable successor remains after the session was ended. New code that ends or creates sessions must take that lock.

## Rate limits

There are two limiters, both fixed-window counters in process memory. The limits are constants in the code.

| Limiter | Counts | Used by |
| --- | --- | --- |
| `lib/auth/rate-limit.ts` | per email and per IP | sign-in, sign-up, password-reset request |
| `lib/security/mutation-rate-limit.ts` | per IP before authentication, then per user | selected mutations, session refresh and LIFF session creation (per IP only) |

Rules:

- A restart clears all counters. This is accepted.
- Sign-in counts only failed attempts. It reserves a slot before the password check and releases it on success. A check followed by a later count let parallel requests exceed the limit.
- Two limits apply to password-reset requests. The in-memory limiter also covers emails without an account. `requestPasswordReset` counts the email's recent tokens in the database, so that limit survives a restart, but it covers only existing accounts. Every outcome of a valid request looks the same to the caller.
- The per-user limit uses the user ID from the session, never one sent by the client.
- The mutation limiter holds a bounded number of entries. When it is full of live entries, new keys are refused. Existing keys keep working.
- The client IP comes only from a valid `CF-Connecting-IP` header (`lib/network/trusted-client-ip.ts`). There is no fallback to `X-Forwarded-For` or `X-Real-IP`, because a client can set them. Requests without a valid value share one bucket.
- A client that retries with an idempotency key must not treat `429` as the result of an earlier uncertain attempt. The limiter refused only the retry; the earlier attempt may be saved, so the client keeps its key and payload.
- Not every mutation has a limit. A policy in the file does not prove that a route uses it.

Rejected for one process: Redis (another service to run and fail) and a database table (a write on every request). Edge limits at Cloudflare cannot replace per-user limits.

## LIFF link check on every request

Code: `requireLiffWorkforceSession` in `modules/line/application/liff.ts`.

The LIFF cookie names the LINE user it was issued for. Every protected request reads the current User, Employee and LINE link again:

| Result | Status |
| --- | --- |
| Cookie missing, invalid or expired | `401` |
| Account or Employee inactive, or the Employee changed | `403` |
| Link missing, or linked to another LINE account | `401` |
| Configuration error or the link cannot be read | `500`, never treated as allowed |

- Compare the LINE user ID, not only whether a link exists. Otherwise a cookie from an old LINE account works after a relink.
- Do not cache the link. A cache brings the stale window back.
- If the same link is deleted and created again, an old unexpired cookie works again. A future unlink feature that must prevent this needs a link version.
- Web sign-out and password reset do not end a LIFF session. The two are separate by design.

## Audit failures

Two commands in `modules/audit`:

- `appendAuditInTransaction`: the audit entry and the change commit together. If the audit write fails, the change is rolled back.
- `appendAuditBestEffort`: used for sign-in, refresh, sign-out and other events outside a transaction. A failure is logged as `audit_persistence_failed` and the request continues. It never weakens the decision: a reused token is still refused and its family still revoked.

There is no retry queue for best-effort entries. Operations must keep and alert on the `audit_persistence_failed` log line.

Audit entries carry a shortened session family value for correlation, not the full ID. Older entries may still hold the full ID, so readers must accept both.

## Notification history cursor

Code: `modules/notification/application/history-cursor.ts`.

History is ordered by `createdAt` and then `id`, both descending, and the cursor carries both. With the time alone, rows that share one timestamp at a page boundary were skipped. Any new paged list needs a unique last sort key for the same reason.

The cursor is opaque to the browser. A plain timestamp from an old client is still accepted.

## Outbox and provider delivery

Code: `lib/services/outbox`. Event types and limits are constants there.

- A mutation writes its outbox rows in its own transaction. No provider is called inside a transaction.
- A worker claims a row with a conditional update, so two workers cannot send the same row.
- A failed row is retried with a growing delay and becomes `DEAD` when the attempts are used up. A row left in `PROCESSING` by a crash is recovered after a timeout and counts as an attempt.
- Before sending, the owning module checks the current state. Work that no longer applies becomes `SUPERSEDED`. Work that is not due yet returns to `PENDING`.
- The external cron job is what guarantees delivery. The wakeup after a request (`after()`) only makes it faster.

Delivery is **at least once**. The provider can accept a message just before the process stops, and the row is sent again.

| Channel | Protection against duplicates | Limit |
| --- | --- | --- |
| LINE | `X-Line-Retry-Key`, derived from the event key. `409` with the key counts as accepted | LINE keeps the key for 24 hours. Accepted does not mean the person saw it |
| Email (Microsoft Graph or SMTP) | A stable `Message-ID` where the producer supplies an event key | Not deduplicated by the provider. A timeout after acceptance can send twice |
| Inbox | Unique dedupe key in the database | None |

Rules:

- Keep one event key for one logical message, and the same content and recipient for one retry key.
- The time to process one row must stay below the stale timeout, or a second worker can take a row that is still being sent. Provider timeouts are in `lib/network/outbound-http.ts`.
- Operational log events (`outbox_retry_scheduled`, `outbox_stale_recovered`, `outbox_dead_lettered`) are written only after the state change succeeded. They never contain message content, addresses or LINE user IDs. Alert on `outbox_dead_lettered`.

## Browser requests after a 401

The shared web client and the LIFF client restore the session once and then repeat only `GET` and `HEAD`. A mutation returns its original error. Commands that create something use an idempotency key so that a person can safely try again.

## Trusted mutations (CSRF)

This is defence in depth. Auth cookies are `__Host-` and `SameSite=Lax`, no `GET` handler changes state, and there are no Server Actions and no permissive CORS. The check keeps forged cross-origin mutations out even if cookie attributes change or a same-site subdomain appears later.

Server (`lib/auth/csrf.ts`). A mutation is accepted only when both are true:

1. `Origin` is present and equals the request's own origin or the origin of `PUBLIC_APPROVE_URL`. In production Next.js sees `http://127.0.0.1:3000` while the browser sends the public origin, so the public origin is trusted only through that setting, never through `Host` or `X-Forwarded-*`. A sibling subdomain is not trusted.
2. `X-Requested-With` is exactly `XMLHttpRequest`.

A failure returns `403`. Routes use `withTrustedMutation(handler)`, or call `assertTrustedMutationRequest` before the first `await`, so the check runs before authentication, body reading and side effects. It is not in `proxy.ts`, because its matcher excludes `/api`.

Every exported `POST`, `PUT`, `PATCH` and `DELETE` under `app/api` is guarded, with or without a session. The only exceptions are calls from machines that send no browser `Origin` and prove themselves with a shared secret or the LINE signature. They are listed with their reasons in `trustedMutationExemptions` in `scripts/check-architecture.mjs`. The architecture check fails on an unguarded handler and on an exemption that is no longer needed.

Browser (`lib/auth/mutation-headers.ts`). This is the only source of the header. The shared clients add it to every request except `GET` and `HEAD`. A direct `fetch` mutation must use `withAuthMutationHeaders`.

There is no switch to turn the check off.

## Deadlock retry (`lib/db/transaction.ts`)

`runSerializableTransaction` is the default. `runReadCommittedTransaction` is the
exception described below. They retry only a lost deadlock or a write conflict.
Prisma reports these in two forms:

| Where it happens | Prisma error |
| --- | --- |
| Model query | `P2034` |
| Raw query, including every `SELECT ... FOR UPDATE` row lock | `P2010` with `meta.code` `"1213"` |

MySQL rolls back the whole transaction on a deadlock, so running it again is
safe and is what MySQL expects of applications. A lock wait timeout (`1205`) is
not retried: MySQL rolls back only the waiting statement, and the user has
already waited. `__tests__/integration/transaction-retry.integration.test.ts`
pins the raw-query error shape against the real engine.

Both helpers share one retry budget, which serves every caller:

- At most eight attempts. Four ran out when several people submitted their first
  request at the same moment.
- Before the next attempt, a random delay between 0 and
  `min(400 ms, 50 ms * 2 ** attempt)`, where the first attempt is 0 ("full jitter").
  With nearly equal delays, the transactions that lost come back together and
  collide again.
- The delays add up to at most 1.95 s, about 1 s on average. They are spent outside
  the transaction, so no connection is held.

Rules for new code:

- A transaction that locks rows must use `runSerializableTransaction`, unless it
  meets the condition for READ COMMITTED below.
- Its callback may run more than once, so it must have no effect outside the
  database. Send external effects after commit or through the Outbox. The one
  exception is `createITTicket`: it writes image files inside the callback because
  their storage keys contain the Ticket ID. Each attempt first deletes the files of
  the previous one.

`runReadCommittedTransaction` is allowed only when an explicit row lock, taken
before the first read that matters, protects the invariant. `createRequest` in
Stock is the only user:

- Under SERIALIZABLE, every request takes shared locks on the pending reservations
  and then inserts one. Concurrent requests deadlock, even for different items.
- It locks the requested items with `lockStockInventoryRows` before it reads
  quantities and reservations. `issueRequest`, `adjustStock` and `updateItem` take
  the same lock.
- The lock and the isolation level belong together. With twelve people competing
  for 5 pieces, READ COMMITTED without the lock oversold in 25 of 25 rounds; with
  the lock, in none.
- REPEATABLE READ is not an alternative. Its snapshot is taken by the first plain
  read, before the lock is granted, so reservations could be stale.

Known limits:

Under SERIALIZABLE, reading a row that does not exist locks the gap in the index.
Neighbouring people without earlier rows share that gap, and each waits for the
other to insert. This affects every command that reads a missing row and then
inserts it: Leave, IT Tickets, IT comments and email requests. Leave quotas are
created per year, so every January all employees are first-time again.

These deadlocks still happen and cost time, but the retry absorbs them: no failure
was measured with up to 20 people at once for Leave and 16 for the others. Far more
people at the same instant could still exhaust the attempts.

Leave stays SERIALIZABLE. That isolation level is what stops overlapping leave and
wrong quota. READ COMMITTED removed the deadlocks in a trial, but nobody has proved
it correct for Leave.

These direct `prisma.$transaction` calls take raw row locks but do
not retry a deadlock in either form:

- `persistAnnouncement` in
  `modules/announcements/infrastructure/persistence/repository.ts`;
- `revokeRefreshFamily`, `revokeAllRefreshTokensForUser`,
  `rotateRefreshTokenAtomically` and `revokeCurrentRefreshToken` in
  `modules/auth/infrastructure/persistence/refresh-token-repository.ts`.
