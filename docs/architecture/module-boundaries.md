# Module boundaries

NHF Employee is one modular monolith: one Next.js application, one deployment,
one Prisma schema and one MySQL database. A module is a boundary of source-code
ownership, not a process or network boundary.

This document says what each module owns and the rules that are not obvious from
its code. [Dependency rules](dependency-rules.md) says what may import what and
what the checker enforces.

## What a module is

A module holds the rules, use cases, technical adapters and screens of one
capability, so that code which changes together stays together. A page, a route
folder or a database table is not a module by itself.

The test is ownership, not reuse:

> If the code changes because the rules of one business feature change, it
> belongs to that feature, even when several screens or modules use it.

Why a modular monolith and not services: the product is one system with one
team, and features change in the same transaction (an approval updates a quota,
an audit row and an outbox row together). Separate services, brokers or
databases would add failure modes without a boundary that needs them.

## Public entries

| Entry | For | Contains |
| --- | --- | --- |
| `@/modules/<name>` | Server code: routes, pages, scripts, other modules | Use cases, queries, schemas, authorization helpers, outbox dispatchers |
| `@/modules/<name>/client` | Browser code | Screens and pure display helpers that are safe in the browser |

- Everything else in a module is private, even when TypeScript can resolve it.
- Inside a module, import local files. Do not import the module's own entries.
- Export only what a real production consumer needs. A test is not a reason to
  export something.
- A module with no browser code has no `client.ts`.

## Shape of a module

Large modules use these layers. Use a layer only when it has a real
responsibility; a small module may have fewer.

| Layer | Holds |
| --- | --- |
| `domain/` | Pure rules, calculations and states. No database client and no framework. Prisma types and enums are allowed. |
| `application/` | Use cases, transactions, authorization, event meaning |
| `infrastructure/` | Prisma repositories, storage, workbooks, channel payloads |
| `presentation/` | Screens, browser API adapters, HTTP helpers |
| `schemas/`, `server/` | Input schemas; HTTP parsing and response mapping shared by several routes |

## What `app/` owns

`app/` owns URLs, page composition, session checks, request limits, cookies,
status codes and response composition. Business rules stay in modules. Three
things live in `app/` on purpose because they need several modules at once:

- `app/_lib/auth/current-user.ts` builds the `/api/auth/me` projection from
  Auth, Employee and the feature modules.
- `app/_lib/authorization/effective-access.ts` binds each
  module's access inspector to the Authorization administration screen.
- Employee routes bind the Leave and Auth implementations into Employee
  (see [Cross-module exceptions](#cross-module-exceptions)).

## Modules

### Announcements

Owns the single organization-wide ticker message on the Dashboard. See
[Announcement ticker](announcement-ticker.md).

### Audit

Owns the `AuditLog` table, the append commands, the Dashboard viewer and the
cleanup. The module that causes an event owns its action, entity, snapshots and
the choice between the two append commands:

- `appendAuditInTransaction` writes inside the caller's transaction. A failure
  rolls back the business change. Use it for business mutations.
- `appendAuditBestEffort` logs a failure and continues. It is for events that
  must not block the user, such as sign-in results and exports. The choice is
  explained in [Audit failures](runtime-hardening.md#audit-failures).

Rules:

- Do not turn a strict append into a best-effort one, or the reverse, as a
  refactor. That changes behaviour.
- The route reads the client IP and user agent from its own request and passes
  them to the command. New code uses `getRequestClientMetadata` in
  `lib/network/request-client-metadata.ts`. The application and infrastructure
  layers do not read request headers. The values go only to the two audit
  columns.
- `ipAddress` and `userAgent` are required keys of `AuditAppendCommand`. An
  action without a client request, such as the automatic closing of a Ticket,
  passes `null`. Leave, Employee lifecycle, announcement and email-request access
  rows written before this rule have empty columns and stay that way.
- `AuditLog.entityId` is an integer. A Leave request id is a string, so Leave
  leaves `entityId` empty and writes the id in `details.metadata.leaveRequestId`.
  Filtering by entity id cannot find a Leave request.
- Old action values without a producer, such as the `ROUTINE_IMPORT_*` ones,
  stay in the enum and in the display registry so that old rows can be read.
- Retention is a scheduled cleanup, not an in-app timer. See
  [ADR 0003](../adr/0003-audit-log-retention-cleanup.md).
- `lib/server/audit.ts` only adds the trusted IP and user agent for routes that
  use the best-effort append. It is not a second Audit implementation.

### Auth

Owns credentials, account state, web sessions, sign-up, password recovery and
the system role. See [Auth and sessions](auth-session.md).

### Authorization

Owns the capability registry, grants, the resolver and the administration
screen. It must not import a business module: each module owns its own default
scopes and inspector. See [Authorization](authorization.md).

### Department

Owns the Department reference data. It is server-only. Browser code reads
Departments through `GET /api/departments`.

- NHF Employee is permanently a single-organization system. There is no
  Organization or tenant model, no `organizationId` and no switching. Department
  names and codes are unique for the whole system on purpose.
- There is no create, edit, archive, hierarchy or head of Department.
- `Employee.departmentId` is the association and belongs to Employee.
  `Employee.managerId` is the reporting line and says nothing about a
  Department. `Employee.affiliation` and the สังกัด field of an Email Request
  are free text. Do not convert them to a Department.
- A Department grants no permission.

### Employee

Owns the employee profile, the reporting line, the employment status, import and
export.

- Offboarding is a soft delete. Offboard, suspend and reactivate change the
  Employee, the linked account, its sessions and the audit row in one
  serializable transaction.
- Offboard and suspend are refused while the employee still has active
  subordinates or open Leave responsibilities, and when the account rules in
  [Auth and sessions](auth-session.md) forbid it.
- Creating or importing an employee does not create an account. The person
  signs up later with the same organization email.
- An employee without an email gets a generated `@temp.local` address. It is
  shown as `-`, never receives mail and cannot be an approver. An employee with
  an account cannot lose the organization email.
- Import takes rows, not a file. Each row commits on its own, so a partly
  successful import is normal. Import accepts only the two Department codes in
  `modules/employee/domain/import-values.ts`.
- `managerId` has no edit field in Employee. Only the Leave approver screen
  changes it, through `applyEmployeeManagerChangesInTransaction`.
- The list and the export leave out deleted employees and bootstrap
  administrators. The statistics count every row, so the numbers can differ.

### IT

Owns IT Tickets, their analytics, and Email Requests. See
[IT module design](it-module-design.md).

### Leave

Owns requests, approvals, quota, carry-forward, holidays, attachments and
reports. Feature behaviour is described in `docs/features/`; the decisions are in
ADR [0001](../adr/0001-leave-exception-flows.md),
[0002](../adr/0002-leave-notification-delivery.md),
[0004](../adr/0004-leave-legacy-carry-credit.md) and
[0005](../adr/0005-leave-report-scopes.md).

- Quota is stored as whole half days. Convert to days only at the edge.
- Dates are calendar dates in `Asia/Bangkok`. The Leave year is the year of the
  start date there. Use `modules/leave/domain/business-date.ts`.
- `Employee.managerId` answers who a person reports to.
  `LeaveRequest.approverId` is the approver copied from it when the request was
  created. `exceptionApproverId` replaces the approver in the exception flows.
  The three are not interchangeable.
- An approver must be an active employee with an active account and a real
  email, and nobody can approve their own request.
- Leave must check quota, overlap and carry-forward together, so its commands
  stay serializable. The reason is in the
  [Deadlock retry contract](runtime-hardening.md#deadlock-retry-libdbtransactionts).
- A request over quota cannot be approved without a special reason. The owner of
  the request can add or change the reason while the request is `PENDING`
  (`modules/leave/application/requests/amend-special-reason.ts`). The change
  sends no notification, and its audit record says only that a reason exists,
  never its text.
- The approval sends the special reason that the approver saw. If the owner has
  changed it since then, the approval is refused with `409`. The check is
  skipped when the client does not send the value.

Holiday snapshots:

- Creating a request needs a verified holiday snapshot for its year. Without one
  the request is refused; there is no fallback to weekends only.
- A request keeps the id of the snapshot it was calculated with, and an overlap
  check reads that same snapshot. Never edit or delete a published snapshot or
  recalculate old requests with a newer one.
- The browser sends the snapshot id it used. If the active one has changed, the
  user must review the dates again.
- A publication is valid only while its attempt id still owns the year row. A
  newer attempt therefore wins, and a crashed one blocks nothing. An invalid
  snapshot is replaced by a new version, never repaired in place.
- The holiday command (`modules/leave/cli/holidays.ts`) runs outside Next.js. It
  must import application code directly and not `@/modules/leave`, because the
  server entry starts Next.js caching.

### LINE

Owns the link between an account and a LINE user, LINE sign-in verification, the
LIFF session and the LIFF home projection. The identity rules are in
[Auth and sessions](auth-session.md#line-identity).

- LINE does not own the meaning of any message. Each feature composes its own
  text and Flex message; `lib/line/` only sends.
- The home projection decides which cards to show. It grants nothing. Every
  feature API checks again.
- Other modules read the link through `findLineUserIdByUserId` and
  `findLinkedUserIdsByUserIds` and pass their transaction when they are in one.

### Notification

Owns the in-app inbox only: rows for one user, the history, and the read state.
It does not own email, LINE or the outbox.

- The caller gives explicit users and finished text. Notification must not gain
  an "all approvers" or "all stock staff" function, because audience rules
  belong to the feature.
- `createForUser` and `createForUsers` fail on a duplicate `dedupeKey`.
  `createForUserOnce` treats a duplicate as success. Use it wherever an outbox
  row can run again.
- `dedupeKey` is unique across all users, so it must contain the user id.
- `markUnreadByReferenceForUser` closes an outdated entry. The feature decides
  when it is outdated.

How a message travels from a feature to the channels is in
[Notifications](../integrations/notifications.md).

### Routine

Owns recurring tasks, their occurrences and their reminders.

- A task is the definition. An occurrence is one due date of it, with its own
  copy of the assignees. Changing the assignees of a task updates future
  occurrences only if they still have the previous assignees, so a manual
  reassignment is kept.
- A due date that someone changed by hand is kept when the schedule is
  generated again.
- An occurrence has no completion state. Overdue, due today and due soon are
  calculated from the due date and today in `Asia/Bangkok`, and are not stored.
- A task with any assignees has exactly one `OWNER`.
- The scheduler creates occurrences and outbox rows. The outbox processor sends
  them. Each dispatch reads the task, rule and recipients again, and drops or
  delays a row that no longer fits.
- A change of the due date raises `reminderVersion`. The version is part of the
  outbox event key, so old reminders become invalid and new ones can be sent.
- A reminder must fall inside the generation window. The limits are in
  `modules/routine/domain/schedule.ts`.
- `RoutineUnit` (หน่วยงาน) is a Routine list and not a Department.
- Import from Excel was removed permanently. Export remains.

### Stock

Owns items, variants, quantities, requests, stock reports and stock messages.

- Quantity and minimum stock live on the variant. The total of an item is the sum
  of its variants (`modules/stock/domain/inventory-quantity-read.ts`). Do not
  read `StockItem.quantity` or `StockItem.minStock` for a decision.
- Every request line stores its variant. A request line without a variant is an
  error, not something to guess.
- `StockItem.defaultVariantId` is the only default variant. If an item has
  active variants, it must point to an active variant of the same item. It is
  empty only when no variant is active. Reads fail on a broken default instead
  of choosing another one. `npm run stock:audit` checks the stored data and
  `npm run stock:audit:strict` also fails on an error.
- A pending request reserves stock. Available is quantity minus pending. Issuing
  the request lowers the quantity.
- An item or a variant with a pending request cannot be disabled.
- Lock order is items by id, then their variants by id, with
  `lockStockInventoryRows`. Any new command that lowers stock, disables a
  variant or adds a reservation must take this lock before it reads quantities.
- Creating a request runs at `READ COMMITTED` with that lock. The other commands
  are serializable. The two belong together; see the
  [Deadlock retry contract](runtime-hardening.md#deadlock-retry-libdbtransactionts).
- New-request and low-stock LINE messages are a broadcast on the Stock channel.
  The result of a request goes to the requester's own linked LINE account
  through the NHF app channel.
- `STOCK_REQUEST_ISSUE`, `ISSUED` and similar names map to older database values
  such as `STOCK_REQUEST_APPROVE` and `APPROVED`. The mapping is in
  `prisma/schema.prisma`. Do not rename the stored values.

## Cross-module exceptions

Modules normally call each other's server entry directly. These cases are
different on purpose.

**Employee does not know Leave or Auth.** Leave depends on Employee, and Auth
depends on Employee, so the reverse would be a cycle. Employee defines two small
interfaces, `EmployeeOffboardingDependencyProvider` and
`EmployeeAccountLifecycleProvider`. The Employee route passes in the Leave and
Auth implementations. Both must use the transaction client that Employee gives
them. A separate read would allow a new Leave request between the check and the
offboarding.

**Leave writes the manager through Employee.** Leave owns the approver rules and
the transaction. Employee owns the column and exposes one command for it.

**Authorization does not know the features.** Each feature exports an inspector,
and the route composes them. This prevents a second copy of the default scopes.

**Features read employees in their own queries.** Leave, Routine, Stock and IT
may join `Employee` and `User` for names, status and recipients inside their own
transaction. One call per row to another module would lose the transaction and
create many queries. They may not write those tables.

**Browser display helpers.** Audit uses the client entries of Employee and Leave
for names and labels. Auth's browser types use the capability types of the
feature client entries.

**The outbox processor calls the features.** `lib/services/outbox/processor.ts`
owns claim, retry and dead letters and calls each feature's public dispatcher.
No module may import the processor. The route wakes it after the transaction.

## Shared code

`shared/` is for small contracts that no feature owns: display names
(`shared/identity/`), notification colours and subjects
(`shared/notifications/`) and the default IT category list, which the seed
script also uses. It must not import a module.

`lib/` holds the platform: database and transactions, request limits and body
readers, sessions, email and LINE transport, the outbox processor, uploads, XLSX
styling and the browser API client. A shared status badge or table stays free of
feature statuses; the feature passes in the label and colour.

Move code to `shared/` only when it is a stable platform contract. Two consumers
are not enough.

## Browser state

ESLint rejects a direct `setState` inside an effect. These rules are not checked
by a tool:

- Do not avoid the lint rule with a timeout, a microtask, a promise or a second
  effect. Move the state to the owner that knows when it changes.
- State lives as long as its session. A dialog, sheet or form for one record
  mounts for that record, with a key from its identity, and is removed when it
  closes. A reason or a draft must not reach the next record.
- A parent refresh must not overwrite a draft that the user is editing.
- When a capability disappears, the workflow that needs it is unmounted. When it
  returns, the workflow stays closed until the user opens it. This is for the
  user; the server still checks every request.
- If a tab, page or filter is in the URL, the URL is the source. Do not keep a
  second copy in state. A user action pushes; a correction replaces.
- When a list shrinks, change the stored page number. A clamped value that is
  only displayed lets the old page return when the list grows.
- A response is used only if it belongs to the current request. Ignore late
  responses after a retry, a filter change or an unmount.
- Values that depend on the clock, the theme or browser storage need a fixed
  server fallback, so that the first browser render matches the server.
- The stock cart is stored per user id. Reads and writes must never cross users,
  and nothing is written before the stored cart has been read.
