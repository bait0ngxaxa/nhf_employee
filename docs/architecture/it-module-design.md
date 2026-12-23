# IT Module Architecture and Domain Contract

Status: **IT0 CLOSED; IT1 authorization foundation CLOSED; IT2 Ticket persistence and workflow CLOSED; IT3 user self-service CLOSED; IT4 operator processing CLOSED; IT5A original Conversation + Timeline implementation CLOSED (merged presentation superseded); IT5B Private Attachments CLOSED; IT6 CLOSED; IT7 Analytics Dashboard CLOSED; IT8 Email Request ownership migration CLOSED; IT9A LIFF Authorization + API Foundation CLOSED; IT9B LIFF Self-Service UI + Conversation + Attachments CLOSED; IT9C LIFF Home / Navigation / Deep Link / Rich Menu Integration CLOSED; IT9D IT Ticket LINE Notifications to Requester LIFF CLOSED; IT9E-A repository E2E/acceptance readiness COMPLETE; IT9E-UX-P0 UAT candidate / awaiting UAT feedback; IT9E-UX-P1 presentation polish complete; IT Ticket category bootstrap correction COMPLETE after verification; IT9E-B Android/iPhone device acceptance PAUSED / NOT RUN; IT10 Final Hardening + Compatibility + Retention Audit OPEN / deferred; IT11 Audit Integration & Accountability COMPLETE; IT12 Notification Channel Completion COMPLETE; IT Ticket Priority Management Phases 1–3 COMPLETE.** The `modules/it` server boundary owns the five Ticket capabilities, with requester read/create/comment available to Dashboard and LIFF self-service, while manage and analytics remain Dashboard-only. IT owns Ticket persistence/workflow, `ITTicketComment`-backed human Conversation with nested private image evidence, `ITTicketEvent`-backed operational Activity, separate requester-only and read-ALL operator queries, aggregate-only analytics, internal APIs, capability-projected Dashboard surfaces, IT Ticket notification semantics, and the existing structured Email Request subdomain. `AuditLog` remains security/accountability history. Successful state-changing Ticket commands append separate accountability records through Audit's public contract. Email Request remains separate from `ITTicket`. Earlier documents that describe prior phase boundaries are historical; this document records the current state. Product questions marked OPEN must be answered before the slice that depends on them. Current implementation wins over older phase documents.

## 1. Product scope and terminology

**LOCKED.** `modules/it` owns IT support work, its business policy, Ticket history, IT-specific notification meaning, analytics queries, and the existing structured Email Request business capability after the compatibility migration. Employee self-service includes incident reports, general service requests, suggestions, own-ticket tracking, and conversation through Dashboard and the approved LIFF requester channel. LIFF is requester-only: effective `it.ticket.read`, `it.ticket.create`, and `it.ticket.comment` authority is constrained to `OWN`; operator queue, manage, analytics, and operator reference data are unavailable there. Dashboard configured authority remains additive as before. IT9A provides authorization and API adapters; IT9B implements the requester LIFF presentation; IT9C owns shell, navigation, deep-link, and Rich Menu integration.

| Term | Meaning |
| --- | --- |
| IT Ticket | A single requester's support work item with a lifecycle and conversation. It is not a formal ITIL Problem. |
| `INCIDENT` | Something broken, unavailable, degraded, or incorrect. |
| `SERVICE_REQUEST` | IT action, provisioning, or configuration requested. |
| `SUGGESTION` | Improvement, feedback, or an opportunity that is not an incident. |
| Requester | The authenticated `User` that created the Ticket; immutable ownership. |
| Assignee | Zero or one currently responsible active `User`; null means unassigned. |
| Team | Authorization grouping and grant origin. It is not a Department or necessarily an assignment queue. |
| Department | Employee reference data and possible historical reporting dimension; never authority. |

The three types express why the work exists. They do not create three unrelated workflow engines. General service requests use the Ticket type; the existing Email Request retains its structured provisioning data and compatibility contract.

## 2. Repository evidence and authority

| Evidence | Current finding / consequence |
| --- | --- |
| [`modules/README.md`](../../modules/README.md), [module boundaries](./module-boundaries.md), [dependency rules](./dependency-rules.md), [K0/K1 audit](./final-repository-audit.md) | Business ownership belongs under `modules/<feature>`, with `index.ts` server and `client.ts` browser entries. IT8 moved Email Request business ownership under IT; outbox lifecycle and generic Dashboard shell remain shared. |
| [`modules/authorization/contracts.ts`](../../modules/authorization/contracts.ts), [`registry.ts`](../../modules/authorization/registry.ts), [`application/resolver.ts`](../../modules/authorization/application/resolver.ts), [`composition.ts`](../../modules/authorization/application/composition.ts), [`evaluator.ts`](../../modules/authorization/application/evaluator.ts), [`application/seed.ts`](../../modules/authorization/application/seed.ts) | Actor carries trusted `userId`, optional `employeeId`, `systemRole`, channel; resolver evaluates configured Team, TeamRole, User grants. Domain default scopes are composed separately. `systemRole` is not business authority. IT1 registers domain `it` and its five approved capabilities. `AUTHORIZATION_SEED_CONFIGURATION` remains empty until a production mapping is explicitly approved. |
| [authorization current state](./authorization-current-state.md), [contract](./authorization-contract.md), [resolver](./authorization-resolver.md), [12H-C](./authorization-phase-12hc-domain-default-policy-rebaseline.md), [12H-G](./authorization-phase-12hg-enforcement-cutover-security-regression.md), [12H-I](./authorization-phase-12hi-compatibility-debt-removal.md) | The current role-neutral model supersedes historical ADMIN compatibility descriptions. Default Domain Policy plus configured authority is additive. Unknown capabilities, unsupported channels, and malformed grants fail closed. |
| [`prisma/schema.prisma`](../../prisma/schema.prisma), [`lib/auth/workforce.ts`](../../lib/auth/workforce.ts), [`modules/employee/index.ts`](../../modules/employee/index.ts) | `User.id` and `Employee.id` are Int; User has optional Employee identity. Active workforce requires active, non-deleted User and active, non-deleted Employee. IT2 captures Department through Employee's transaction-aware public projection. Existing Email Request references User and stores free-text Department. |
| [Notification migration](./notification-migration.md), [Audit migration](./audit-migration.md), [`modules/notification/index.ts`](../../modules/notification/index.ts), [`modules/audit/index.ts`](../../modules/audit/index.ts), [`lib/services/outbox/processor.ts`](../../lib/services/outbox/processor.ts) | Inbox, Audit, and outbox have separate owners. Historical Ticket notification outbox values remain without a producer; IT11 reuses the retained Ticket `AuditAction` values for current Ticket accountability records. |
| [`app/api/email-request/route.ts`](../../app/api/email-request/route.ts), [`modules/it/application/email-request`](../../modules/it/application/email-request), [`modules/it/infrastructure/persistence/email-request-repository.ts`](../../modules/it/infrastructure/persistence/email-request-repository.ts), [`app/dashboard/email-request/page.tsx`](../../app/dashboard/email-request/page.tsx) | The API and URLs remain compatibility adapters. IT owns Email Request application policy, Prisma delegates, validation/contracts, Dashboard presentation, Inbox/LINE event meaning, and Audit event construction. |
| [`modules/leave/infrastructure/attachments/storage.ts`](../../modules/leave/infrastructure/attachments/storage.ts), [`app/api/leave/attachments/[attachmentId]/route.ts`](../../app/api/leave/attachments/%5BattachmentId%5D/route.ts), [`app/api/uploads/[...path]/route.ts`](../../app/api/uploads/%5B...path%5D/route.ts) | Leave has a private, authorized file pattern. Stock uploads are intentionally public and unsuitable for Ticket evidence. |

The repository's local Next.js route-handler documentation was also checked at `node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md`; App Router routes remain delivery adapters.

## 3. Bounded context and dependency contract

```text
Dashboard shell / App Router pages / app/api adapters
                         |
                         v
                 modules/it public entries
                 | Ticket domain + application
                 | structured Email Request
                 | analytics queries + IT presentation
                         |
       +-----------------+------------------+
       |                 |                  |
 authorization public  Employee/Department public  Notification/Audit public
       |                                    |
       +----- shared persistence/outbox infrastructure ----+
```

**LOCKED.** IT owns Ticket aggregate rules, Ticket repository, human Conversation (`ITTicketComment`), operational Activity (`ITTicketEvent`), category semantics, IT notification recipient/payload policy, reporting definitions, and structured Email Request business code. `AuditLog` remains security/accountability history. `app/api/**` owns HTTP/session adaptation; Dashboard owns shell, navigation, route composition; Auth owns sessions and account identity; Employee/Department own workforce and Department lookup; Authorization owns registry/resolver/grants; Notification owns Inbox persistence; shared outbox owns reliable delivery; generic SMTP/LINE remain transport. IT uses supported public entries or narrow structural ports, never another module's internals. IT1 introduced the server `index.ts`; IT3 added `client.ts` when the requester Dashboard consumer was implemented.

## 4. Ticket aggregate and persistence concept

**LOCKED; IT2/IT5A IMPLEMENTED.** `ITTicket` is the aggregate root in the new `it_tickets` table, with an Int/autoincrement ID, authoritative `requesterUserId`, nullable `assignedToUserId`, nullable category and Department ID/name snapshot, status, version, resolution timestamp, and `firstRespondedAt`. No legacy Ticket data is reused. `requesterEmployeeId` is not an owner; Employee identity is resolved through the current User→Employee relationship and Department is copied at creation.

| Concept | Minimum durable data / invariant |
| --- | --- |
| `ITTicket` | id, type, priority, nullable `triagedAt`/`triagedByUserId`, title, description, status, requesterUserId, nullable assignedToUserId, nullable categoryId, createdAt, updatedAt, and response/resolution timestamps. Requester/type/creation time immutable. |
| `ITTicketCategory` | id, stable unique key, name, isActive. Category is reference data, not a hardcoded operational enum. Inactive categories remain readable on historical tickets. No initial category administration capability is justified. |
| `ITTicketComment` | id, ticketId, authorUserId, server-derived kind (`REQUESTER` or `OPERATOR`), body, createdAt; requester and operator messages visible to both sides. Immutable after posting. No private/internal note flag. |
| `ITTicketCommentIdempotency` | authorUserId, idempotencyKey, server-computed canonical request hash, commentId; unique actor/key and comment linkage. Comment and idempotency row commit atomically. |
| `ITTicketEvent` | id, ticketId, actorUserId (nullable only for a genuinely trusted system event), kind, old/new structured values where relevant, occurredAt, monotonic ordering key. Append with the state change in the same transaction. |
| `ITTicketAttachment` | Only if approved for the first relevant slice: id, ticketId, uploaderUserId, private storage key, sanitized original name, validated media type, size, createdAt. Metadata and file lifecycle must be coordinated. |

Use restrictive FK behavior or soft lifecycle retention for Ticket and history; cascading deletion of operational history through User/Employee removal would break traceability. IT5A resolves actor/commenter names through current linked User/Employee display identity; it does not snapshot names, so a later rename can change historical labels. Query indexes include the verified requester/operator queue and the source-specific Conversation/Activity reads: `(ticketId, occurredAt, id)` for events and `(ticketId, createdAt, id)` for comments. Do not add speculative indexes. Growing queues use stable source-specific keyset cursors; aggregates start as transactional-data queries, without precomputed tables.

Do not hard delete Tickets in normal operation. `CLOSED` and `CANCELLED` represent lifecycle outcomes, not physical deletion. A future legal deletion/retention policy is separate.

## 5. Workflow, assignment, conversation, classification

**LOCKED canonical lifecycle.** Status transitions are IT/operator actions and require the existing `it.ticket.manage / ALL` authority plus the domain transition check, with three server rules as the only exceptions: a requester comment on their own `WAITING_REQUESTER` Ticket resumes it to `IN_PROGRESS`; a requester message sent as an explicit reopen moves their own `RESOLVED` Ticket to `IN_PROGRESS`; and the system closes a Ticket that stayed `RESOLVED` for seven days. Requesters cannot choose a status, send one in a request, or cancel Tickets.

~~~text
OPEN → IN_PROGRESS | CANCELLED
IN_PROGRESS → WAITING_REQUESTER | RESOLVED | CANCELLED
WAITING_REQUESTER → IN_PROGRESS | CANCELLED
RESOLVED → IN_PROGRESS | CLOSED
CLOSED → terminal
CANCELLED → terminal
~~~

| Status | Meaning |
| --- | --- |
| `OPEN` | รอรับเรื่อง; the Ticket is in the IT queue and nobody has started work on it. |
| `IN_PROGRESS` | กำลังดำเนินการ; IT is actively working on it. |
| `WAITING_REQUESTER` | รอข้อมูลจากผู้แจ้ง; work is waiting for more information from the requester. |
| `RESOLVED` | แก้ไขแล้ว; IT considers the issue resolved, but it is not permanently closed. IT or the requester may reopen it to `IN_PROGRESS`; IT may close it, otherwise the system closes it after seven days. |
| `CLOSED` | ปิดงานแล้ว; IT confirmed the Ticket is finished, or nobody reopened it within seven days of the resolution. This state is final. |
| `CANCELLED` | ยกเลิกแล้ว; IT intentionally stopped the Ticket without resolving it. This state is final and distinct from `RESOLVED`. |

`WAITING_REQUESTER` is active work, entered only when a requester response is needed; it is not a notification delivery state. A requester comment in this state appends conversation and resumes the Ticket to `IN_PROGRESS` in the same transaction (since 2026-12-23): the status read in that transaction decides, so a reply that arrives after an operator resumed is only a comment, and one that arrives after a cancellation is rejected as non-commentable. The assignee does not change, and a replayed comment changes nothing again. The rule belongs to the requester endpoints (Dashboard and LIFF); an operator comment never changes the status by itself, even when the operator is also the requester. Operators can still resume by hand. Tickets whose reply arrived before this rule stay in `WAITING_REQUESTER` until an operator resumes them. Ticket creation to `OPEN` remains available to eligible workforce with `it.ticket.create / OWN`; the server binds the requester. IT may cancel only from `OPEN`, `IN_PROGRESS`, or `WAITING_REQUESTER`. Waiting and cancelling both need a message to the requester, stored as an ordinary operator comment in the same transaction: `WAITING_REQUESTER` is entered only through the operator comment command (`waitForRequester`), and the status command rejects it; cancellation requires a `message` of at most 500 characters. Ask-and-wait takes no client version, because an idempotent retry must replay the committed result; the source status guards it instead. A resolved issue needing more work uses `RESOLVED → IN_PROGRESS`; the requester asks for it with a message, or IT reopens it by hand. IT can close a resolved Ticket at any time without requester confirmation. `CLOSED` and `CANCELLED` are final. A status filter cannot manufacture authority.

**Requester reopen (since 2026-12-23).** The requester comment endpoints (Dashboard and LIFF) accept `reopen: true`. The message, the move to `IN_PROGRESS`, the cleared `resolvedAt`, the event, and the Audit records commit together. The flag is an explicit action and never a status input: without it a message on a `RESOLVED` Ticket is refused, and with it a Ticket that is no longer `RESOLVED` returns `409 INVALID_TRANSITION` and stores nothing. The assignee does not change. Like ask-and-wait, it takes no client version and is part of the request hash. A requester can reopen until the Ticket is closed, even after the seven days have passed.

**Automatic closure (since 2026-12-23).** `closeExpiredResolvedITTickets` closes a Ticket when `resolvedAt` is at least `IT_TICKET_AUTO_CLOSE_DAYS` (7) days old. An external scheduler calls `POST /api/cron/it-ticket-auto-close`; the application has no in-process scheduler. One run takes at most 200 Tickets, oldest resolution first, and closes each in its own Serializable transaction that reads the Ticket again, so a reopen or a manual closure that commits first wins and the Ticket is skipped. One failing Ticket does not stop the others. A Ticket that is reopened and resolved again gets a new seven days. The period is one code constant, not a setting. See [the queue design](../engineering/it-queue-redesign.md) for the reasons.

Assignment starts null (`UNASSIGNED`); `ASSIGNED` means a non-null User reference, whose current eligibility may later change. Only manage ALL may issue assignment mutations, and each selected assignee must satisfy the IT assignee eligibility contract. **IT1 locks that contract as active workforce plus configured `it.ticket.read / ALL`, `it.ticket.comment / ALL`, and `it.ticket.manage / ALL`.** Each capability is independent; defaults, including read/comment OWN, do not count as configured operator authority, and analytics is not required. IT2 rechecks that evidence within the assignment transaction through the central configured-authority evaluator and the current Employee lifecycle projection. Do not create `it.ticket.assignable` without a new requirement. Team name, TeamRole name, Department and job title never determine eligibility. The initial schema uses one nullable assignee; later product review may revisit the OPEN cardinality question. When an assignee later becomes inactive, retain the historical User reference and require a visible reassignment/unassignment path; do not silently transfer work. `CLOSED` and `CANCELLED` Tickets cannot be assigned or unassigned; their category stays editable so that reports can be corrected. **Claim** assigns the acting operator to an unassigned active Ticket and also starts it when it is `OPEN`, in one command; it never replaces an existing assignee.

Ordinary comments are permitted only in `OPEN`, `IN_PROGRESS`, and `WAITING_REQUESTER`; `RESOLVED`, `CLOSED`, and `CANCELLED` are non-commentable; the message of an explicit requester reopen is the only one accepted while `RESOLVED`. IT5B attachments follow this same conversation lifecycle. A requester endpoint always scopes by both Ticket ID and authenticated requester ID, even for an actor with comment ALL. Operator reads require read ALL; operator replies with optional images independently require read ALL and comment ALL, not manage ALL. Requester messages never set `firstRespondedAt`; the first accepted operator comment atomically sets it once, and images do not set it independently. Assignment, status, category, retries, and later replies do not change it. Internal IT-only notes require a distinct visibility/authorization model and remain deferred.

**LOCKED — approved P0–P3 priority contract.** Priority is independent of Ticket type, category, and status. Only `it.ticket.manage / ALL` can confirm or change it through the Dashboard operator API; requester Dashboard and LIFF contracts do not accept or expose priority.

| Priority | Meaning |
| --- | --- |
| `P0` — Critical | Organization-wide critical outage or severe active security incident. |
| `P1` — High | Important service disruption or significant multi-user impact. |
| `P2` — Normal | Ordinary IT incident with limited impact. |
| `P3` — Low | Low-impact service request, suggestion, or non-urgent work. |

Creation policy is server-owned: `INCIDENT → P2`; `SERVICE_REQUEST → P3`; `SUGGESTION → P3`. The Prisma column is non-null with a `P2` database fallback, while the creation command explicitly applies the type mapping. New Tickets have `triagedAt = NULL` and `triagedByUserId = NULL`; this is the authoritative untriaged state. An operator may confirm the current default without changing the priority. That first confirmation records the actor and time; later adjustments preserve the original triage fields and append their own Activity/Audit facts. Repeating an already-confirmed identical priority is a no-op. Actual priority changes require a meaningful reason (maximum 500 characters). Every state change uses the existing expected-version Serializable transaction and atomically persists the Ticket update, Activity event, and Audit record. `CLOSED` and `CANCELLED` Tickets cannot be triaged or reprioritized; priority never changes status, assignment, or category. There is no requester urgency input, impact/urgency matrix, priority automation, historical priority backfill, or formal SLA policy/engine. Category may be null until classified; operator manages classification, while category reference maintenance can initially be deployment/configuration managed without a new capability.

The Dashboard operator detail exposes the current badge, triage state and actor, a next-step panel derived from the transition check, and one form that saves priority, category, and assignee together, with a reason field only for actual priority changes. The operator queue defaults to active work (`OPEN`, `IN_PROGRESS`, `WAITING_REQUESTER`) and offers six named views (see Section 35); `ALL` and exact-status filters remain valid in the API and the URL. A search matches the Ticket title, the requester's names, or an exact Ticket ID. Queue filtering and search are performed in SQL. Its deterministic order is priority `P0 → P1 → P2 → P3`, then oldest `createdAt`, then ascending Ticket ID. The keyset cursor carries the last priority/date/ID and a hash of normalized filters, so malformed cursors and cursors reused with changed filters are rejected. Because priority is mutable, a continuation also revalidates its anchor Ticket's current priority and creation time; a moved or missing anchor returns `409 QUEUE_CURSOR_STALE` (see Section 34). Unresolved Ticket age is informational and measured from `createdAt`; it is not an SLA or deadline.

## 6. Conversation, Activity, and Audit

**LOCKED; operational history is implemented in IT5A, accountability integration in IT11.** Ticket history has three separate concerns: `ITTicketComment` is the human Conversation, `ITTicketEvent` is the authoritative operational Activity, and `AuditLog` is security/accountability history. Conversation queries and presentation read comments only. Activity queries and presentation read structured events only. Each event is appended in the same transaction as its mutation; comments do not create duplicate Ticket events. One operator command may record several facts (claim: assignment and status; triage: priority, category, and assignment; ask-and-wait and cancellation: comment and status), and so may a requester message that ends a wait or reopens a resolved Ticket (comment and status). It increments `version` once, each changed fact keeps its own event and Audit record, and unchanged facts write nothing. The original IT5A implementation merged comments and events into one timeline for presentation; that historical presentation was superseded by independent source-specific reads and cursors. `resolvedAt` is set when entering `RESOLVED`, cleared on `RESOLVED → IN_PROGRESS`, and preserved on `RESOLVED → CLOSED`; cancellation does not set it. `STATUS_CHANGED` events and corresponding Audit facts remain atomic with each status mutation and record reopen, close, and cancellation occurrences. `firstRespondedAt` is set only by the first accepted operator comment. Do not infer first response or waiting duration from `updatedAt`. The actor of a `STATUS_CHANGED` event is an operator, with two exceptions. `WAITING_REQUESTER → IN_PROGRESS` and `RESOLVED → IN_PROGRESS` caused by a requester message name the requester in the event and Audit records. Automatic closure has no actor: `ITTicketEvent.actorUserId` is null, which means the system, and its `TICKET_STATUS_CHANGE` Audit record has no user and carries `channel: "SYSTEM"` and `change: "AUTO_CLOSE"`. Only automatic closure writes a null actor; it is never recorded under the assignee, the resolver, or an invented account. Activity gives every status item a server-derived `actorSide` (`REQUESTER`, `OPERATOR`, or `SYSTEM`), so the requester sees who moved the Ticket; user IDs are not sent. An operator who resumes or reopens by hand a Ticket they requested themselves reads as the requester, which is accepted.

`ITTicketEvent` and `ITTicketComment` remain operational records and feed their established reporting needs. `AuditLog` follows [`modules/audit`](../../modules/audit) public commands. At the IT5A phase boundary, comment Audit was deferred pending a policy decision. IT11 resolves that decision: successful create, assignment, status, category, and requester/operator comment mutations are auditable in their existing transaction. A comment Audit record identifies the comment, author side, and attachment count; it never copies the body, file bytes, or private storage key. Replays, no-op assignment/category changes, and failed commands add no second state-change record. Never use Audit as the Ticket event store or expose Audit rows through requester Conversation or Activity.

Priority events use `PRIORITY_TRIAGED` for first explicit operator confirmation and `PRIORITY_CHANGED` for actual changes. Both store old/new priority; actual changes also store the reason. Requester Activity queries omit these operator-only facts, preserving requester Activity and Conversation behavior. Audit records use the existing `TICKET_UPDATE` action and contain only priority/triage before/after values and the change reason.

## 7. Authorization and resource policy

```text
Normal active workforce → IT Default Domain Policy → OWN Ticket resources
Configured Team / TeamRole / direct User grants
    → central Authorization Resolver → composed IT scopes
    → IT-owned query/resource/workflow policy → permitted operation
```

**LOCKED; IT1/IT9A IMPLEMENTED.** The IT server adapter builds a trusted `AuthorizationActor` for either `DASHBOARD` or `LIFF_SELF_SERVICE`, resolves through `@/modules/authorization`, then composes IT's role-neutral Default Domain Policy. For LIFF, the IT-owned channel policy narrows effective read/create/comment scopes to `OWN` after preserving the central configured decision as evidence; `ALL` cannot widen requester access. Manage and analytics are unsupported in LIFF, and all IT capabilities are unsupported through `SYSTEM`. Dashboard composition remains unchanged. The current [`lib/auth/workforce.ts`](../../lib/auth/workforce.ts) active workforce boundary is the eligibility model: active, non-deleted User with active, non-deleted Employee. Explicitly assess any necessary exception for active account without Employee before release; the approved requirement says eligible application users broadly, not external customers. `systemRole`, Department, job title, Team/TeamRole names and client fields grant nothing. Team grants, TeamRole grants and exceptional direct User grants are configured authority; Team membership is not Ticket assignment. `TEAM` scope is omitted because no Ticket→Team resource relationship is approved.

| Capability | Scope | Meaning / decision |
| --- | --- | --- |
| `it.ticket.read` | `OWN`, `ALL` | Own Ticket list/detail versus complete operator queue. |
| `it.ticket.create` | `OWN` | Create with server-bound requester identity; OWN means self submission. |
| `it.ticket.comment` | `OWN`, `ALL` | Post in visible commentable Ticket; resource relationship checked by IT. |
| `it.ticket.manage` | `ALL` | Assignment, state, category, priority. No per-button capabilities. |
| `it.analytics.read` | `ALL` | Operational aggregates, protected independently from broad Ticket read. |

This vocabulary is sufficient for the approved Ticket operations; it does not replace existing `email.request.read / OWN|ALL` and `email.request.create / ALL`, which remain active contracts. The later Access Requirements extension adds `email.request.update / OWN|ALL` with no defaults and explicit grants (see section 12). IT8 moved Email Request ownership with compatibility tests and did not reinterpret these capabilities or inherit grants from Ticket capabilities. No capability or grant is added in IT0.

Default Domain Policy supplies `read/create/comment / OWN` to every eligible Dashboard and LIFF workforce actor, for both USER and ADMIN system roles. `manage` and `analytics.read` have no default. Dashboard policy composes configured authority additively through the current public `composeAuthorizationAuthority`. The LIFF-owned policy then constrains its three supported requester capabilities to `OWN` without changing configured-decision evidence; a resolver denial for unknown capability, unsupported channel, or invalid configuration cannot be rescued by defaults. The recipient helper `findActiveUsersWithConfiguredCapabilityScope` enumerates **configured** authority only; it does not enumerate Default Domain Policy recipients. Use it for explicitly configured operator audience only where the business event requires that audience, then apply IT lifecycle/recipient rules. Team, TeamRole and direct User grants remain supported by the central model, but the repository intentionally seeds no authorization policy until an explicit mapping is approved. IT1 must not seed or infer an IT Team, IT TeamRole, membership, grant, or Department→Team mapping. Any example IT operator grants are vocabulary illustrations only; activating them requires later explicit configuration through Authorization Administration against an approved real-user mapping. Administration's names are labels, not policy.

At query level, `OWN` is `requesterUserId = actor.userId` and `ALL` may remove that predicate; never fetch all then filter in UI. IT requester detail, Conversation, Activity, comment, upload and download paths always retain the requester predicate, including when the actor also has ALL. Operator Conversation, Activity, and replies/uploads require current read ALL; replies/uploads separately require comment ALL. Operator downloads require current read ALL. `manage / ALL` is required only for operator workflow mutation; ask-and-wait and cancellation post a message as well, so they require read, comment, and manage ALL together; comment ALL does not imply manage or read ALL, and manage ALL does not imply comment or read ALL. The automatic resume and the explicit reopen by a requester message (Section 5) are server rules attached to posting a comment: they need only the existing requester comment authority and grant no manage authority, endpoint, or status input. Automatic closure is system execution, not a user capability: a shared secret authenticates the scheduler, no authorization context is built, no capability or grant is involved, and IT capabilities stay unsupported through `SYSTEM`. Requested view or a cursor may narrow a query but never widen authority. Re-resolve current authority and active workforce before sensitive mutation and private read; revalidate mutation authority inside the transaction. Query and resource checks remain server authoritative, including direct API access. Return sanitized 403/404/409 outcomes without leaking another user's Ticket existence or SQL details. Inactive requesters retain historical Tickets but lose access until eligible again; configured operator grants cannot bypass workforce eligibility. An inactive assignee remains visible as historical assignment until IT changes it.

## 8. Attachments and storage (IT5B + IT9E-UX-P0 — IMPLEMENTED)

**LOCKED and implemented.** IT5B accepts image evidence only: JPG/JPEG, PNG and WEBP, with actual content decoding through Sharp. Up to 3 images per conversation comment or initial Ticket creation request are accepted, each source is at most 8 MiB, total source bytes are at most 20 MiB, and the bounded multipart envelope is 25,000,000 bytes. Decoded source pixels are capped at 40,000,000. Inputs honor EXIF orientation, resize inside 2400×2400 without enlargement, and normalize to WEBP quality 88. PDF, Office, archive, executable, script, audio, video, and arbitrary binary files are unsupported.

An attachment is an immutable child fact of an `ITTicket`. `commentId = NULL` identifies optional initial Ticket evidence; a non-null `commentId` identifies an existing conversation attachment. Every row keeps a required Ticket and authenticated uploader. Each row records a deterministic zero-based position, opaque private storage key, sanitized display name, `image/webp`, SHA-256 of transformed bytes, durable byte size, dimensions, and creation time. The restrictive composite comment reference still enforces Ticket/comment consistency when present. Storage key and comment position uniqueness remain; because MySQL permits multiple NULL values in the composite unique index, creation positions are assigned deterministically by the application. No business attachment delete/edit/replace/detach exists. Committed attachment retention duration is deferred to IT10.

The IT-owned adapter stores random `<32 hex>.webp` files under `.uploads/private/it/<ticketId>/`, with strict key/path containment checks, exclusive creation, 0750 directories and 0640 files. No public URL, static alias, public upload route, or Leave module dependency is used. Sharp decoding and normalization finish before persistence. Existing comment uploads retain their write/transaction compensation flow; initial Ticket evidence is written after Ticket ID allocation while the serializable create transaction is open, and newly written files are removed when row persistence or transaction completion fails. Protected 24-hour orphan cleanup remains the safety net for process-crash leftovers. It scans only IT storage and returns aggregate counts. See the [IT attachment deployment runbook](../operations/storage-and-attachments.md).

Creation without images keeps the compatible JSON request and existing type/title/description hash. Multipart creation with images extends the server signature with each prepared image original name and content SHA-256; the same key and identical request replays the same Ticket without writing duplicate files or rows, while a changed type, title, description, or image identity conflicts. Comment attachment requests retain their existing bounded multipart parser and extend comment idempotency with attachment name, order, and transformed-byte SHA-256; same-key retries replay the original safe comment/attachment summary. Upload uses requester comment OWN constrained to the route's own Ticket, or operator read ALL plus comment ALL. Download re-resolves current `it.ticket.read`: OWN is requester-owned Ticket only; ALL permits operator access. Manage, assignment, authorship, and comment permission alone grant no download authority. The authenticated GET serves only WEBP with inline, private no-store and nosniff headers.

## 9. Notification and outbox contract

```text
IT business event → IT-owned reason, audience, content, channel, destination,
                    dedupe/supersede policy
                  ├→ Notification public create command (Inbox)
                  └→ shared NotificationOutbox (reliable async delivery)
                       → global processor → IT public dispatch contract
                       → Notification public command and/or generic SMTP/LINE
```

**Historical snapshot — IT6/IT9D closure; superseded for channel coverage by Section 32.** At the IT9D closure boundary, IT6 in-app semantics and requester-only personal NHFapp LINE were implemented for the approved events below, using the requester LIFF Ticket destination completed in IT9C. Ticket Email was still deferred at that phase boundary. This table records that historical channel state; Section 32 defines the current IT12 matrix. IT owns event meaning, recipient policy, strict payload, event identity, Flex composition, destination, and stale-recipient/domain validation. Notification owns Inbox persistence/read state. Shared outbox infrastructure owns claim, retry/backoff, dead-letter, supersede lifecycle, and processor composition.

| Event | Inbox at IT9D closure | Personal LINE at IT9D closure | Suppression / applicability |
| --- | --- | --- | --- |
| `CREATED` | Configured IT operator audience | No | Active workforce with configured `it.ticket.read`, `it.ticket.comment`, and `it.ticket.manage` ALL; exclude requester/actor. No eligible operators is valid. |
| `ASSIGNED` | New non-null assignee | No | Exclude self-assignment and unassignment; dispatch only while still current assignee and eligible operator. |
| `OPERATOR_COMMENTED` | Requester | Yes → requester Ticket LIFF | Exclude the author; the message says IT replied and never copies comment text. |
| `REQUESTER_COMMENTED` | Current assignee, or configured operator audience while unassigned | No | Exclude author; suppress if the assignment state no longer matches the selected audience. |
| `WAITING_REQUESTER` | Requester | Yes → requester Ticket LIFF | Dispatch only while Ticket remains in the source `WAITING_REQUESTER` generation and state. |
| `RESOLVED` | Requester | Yes → requester Ticket LIFF | Enqueue only on a successful transition into `RESOLVED`; later legitimate Ticket state does not invalidate the occurred fact. |

`CANCELLED` was added on 2026-12-22 for all three channels: requester only, enqueued with the cancellation, and an occurred fact like `RESOLVED`. The matrix is in Section 32.

At the IT9D closure boundary, no notification was produced for ordinary `IN_PROGRESS` start/resume, unassignment, no-op/replay, self, or old assignee after reassignment. No behavior was defined there for other workflow states. Eligible `IT_TICKET_IN_APP` and `IT_TICKET_LINE` intents were persisted in the same transaction as the Ticket/event/comment and applicable idempotency/attachment facts. Both channels reuse the unchanged strict versioned IT payload: event identity, Ticket/recipient IDs, audience, and immutable event/comment source ID only. It excludes descriptions, comment bodies, attachment data, sensitive Employee data, grants, and client display text. The existing in-app event key remains `it:ticket:<ticketId>:<source-kind>:<source-id>:user:<recipientUserId>:in-app`; LINE uses the distinct `...:line` suffix. The global processor delegates both types to the public IT dispatcher. The dispatcher validates source and current applicability, keeps requester Inbox actions on `/dashboard/it/<ticketId>` and operator actions on the canonical Dashboard queue route, and sends only requester LINE actions to `buildITTicketLiffUrl(ticketId)`. Historical `TICKET_*` values remain storage compatibility only and are not runtime-dispatchable.

## 10. Analytics and Department history

**IT7 CLOSED — locked reporting contract.** The IT application query composes the dashboard from authoritative Ticket and Ticket event facts. Every analytics read independently requires current active workforce and `it.analytics.read / ALL`; this capability grants aggregate visibility and does not imply Ticket read. The Dashboard `canReadAnalytics` projection controls presentation/navigation only. No materialized table, scheduled aggregation, external BI, or analytics mutation is part of IT7.

Reporting uses the explicit `Asia/Bangkok` timezone and supports exactly `7D`, `30D`, and `90D` (default `30D`). For an N-day period, `startAt` is 00:00 Bangkok on the calendar day N−1 days before today, and `endAt` is the injected/current instant. Period filters use `[startAt, endAt)`. Trend dates are local calendar days and always include N zero-filled buckets, including today. The immediately preceding comparison window ends at the current window's start and has the same elapsed length. The current window includes only the elapsed part of today. The comparison may begin partway through its first Bangkok calendar day. Both windows are half-open. The report displays both intervals, including the local time of each boundary.

| Metric | IT7 definition |
| --- | --- |
| Current backlog | Current status is `OPEN`, `IN_PROGRESS`, or `WAITING_REQUESTER`; `RESOLVED`, `CLOSED`, and `CANCELLED` are excluded. Summary includes waiting requester, unassigned backlog, and whole-minute age of the oldest current-backlog Ticket, without identifying that Ticket. |
| New Tickets | Tickets with `createdAt` in `[startAt, endAt)`. |
| Resolved Tickets | Distinct Ticket IDs with `ITTicketEvent.kind = STATUS_CHANGED` and `toStatus = RESOLVED` in the period. Reopening and resolving again does not count a Ticket more than once in the same reporting window; cancellation alone is never resolution. |
| Closed and cancelled Tickets | Distinct Ticket IDs with a period `STATUS_CHANGED` event to `CLOSED` or `CANCELLED`, counted separately. |
| Reopened Tickets | Distinct Ticket IDs with a period `STATUS_CHANGED` event from `RESOLVED` to `IN_PROGRESS`. A Ticket can contribute to multiple period counts. Use the counts separately, since they can differ from the latest Ticket status and overlap. |
| Previous-period comparison | New and resolved Ticket counts use the same predicates and filters in the adjacent comparison window. Percentage change is `((current - previous) / previous) * 100`, with zero-to-zero shown as no change and an absolute increase when the previous count is zero. |
| Created vs resolved trend | One local-day bucket per period date, from `Ticket.createdAt` and the earliest qualifying `STATUS_CHANGED → RESOLVED` event `occurredAt` per Ticket in the period. Cancellation events do not contribute to resolved totals. Empty days have zero values. |
| Active backlog status distribution | The current `OPEN`, `IN_PROGRESS`, and `WAITING_REQUESTER` rows of the status distribution. Their sum is current backlog. |
| Current status distribution | All current Tickets grouped by current status, in canonical enum/label order with zero counts included. |
| Ticket type distribution | Period-created Ticket cohort grouped as `INCIDENT`, `SERVICE_REQUEST`, and `SUGGESTION`, with stable zero-count values. |
| Ticket priority distribution | All current Tickets grouped by current priority, including terminal history, with `P0`–`P3` zero-count values. Reclassification changes this current grouping. |
| Active backlog by priority | Current `OPEN`, `IN_PROGRESS`, and `WAITING_REQUESTER` Tickets grouped by current priority; `RESOLVED`, `CLOSED`, and `CANCELLED` are excluded. |
| Untriaged backlog | Current active-backlog Tickets with `triagedAt = NULL`; resolved and terminal Tickets are excluded. |
| Current backlog by category | Current backlog grouped by current category. Null uses `ยังไม่จัดหมวดหมู่`; inactive referenced categories remain reportable. |
| Current workload by assignee | Current backlog grouped by current assignee. Null uses `ยังไม่มีผู้รับผิดชอบ`; unresolved historical identities use a safe fallback and retain their count. |
| Requests by requester Department | Period-created Ticket cohort grouped by immutable `requesterDepartmentNameSnapshot`. Null/blank uses `ไม่ระบุหน่วยงาน`; current Employee Department is never joined for history. The report shows all groups in count-descending order, breaking ties by label. Shares use the full filtered new-Ticket count as denominator. |
| Most reported categories (`topCategories`) | Period-created Ticket cohort grouped by each Ticket's **current** `categoryId` (canonical identity, not display name). Null is the explicit `ยังไม่จัดหมวดหมู่` group; inactive referenced categories remain. Ranked by count descending, then label, then identity; top `IT_ANALYTICS_TOP_CATEGORY_LIMIT` (10) rows plus the remaining category/Ticket counts. Reclassification moves a Ticket between groups; this is not category-at-creation. Duplicate names use the category key qualifier. |
| High-priority backlog | Current backlog with current priority `P0` or `P1` (`IT_ANALYTICS_HIGH_PRIORITIES`). Equals the P0+P1 rows of Active backlog by priority. Not an SLA measure. |
| Backlog aging | Current backlog grouped by completed elapsed 24-hour periods since `ITTicket.createdAt`, measured against the response's single captured `now`: `0_1`, `2_3`, `4_7`, `8_14`, `15_PLUS`. A future `createdAt` clamps to zero days. Each Ticket is in exactly one bucket; the buckets sum to current backlog. This is age since creation, not time spent in any status, and not an SLA breach. |
| Aged backlog | Current backlog aged at least `IT_ANALYTICS_AGED_BACKLOG_MIN_DAYS` (8) completed days, i.e. "older than seven completed days"; equals the `8_14` + `15_PLUS` buckets. |
| Category filter options | Active categories plus inactive categories still referenced by at least one Ticket. Reference data only; never filtered by the selected scope. |

The browser-safe DTO contains only period metadata, aggregate counts, oldest backlog age, daily totals, current-priority distributions, and approved category/assignee/Department labels. It contains no Ticket identifiers, titles, descriptions, comment text, attachment metadata, requester identity, or raw event rows. The internal API is `GET /api/it/analytics?period=30D`; it accepts only `7D`, `30D`, or `90D`, defaults a missing parameter to `30D`, and rejects malformed, duplicate, or extra parameters safely.

**Ticket filters (analytics dashboard enhancement).** The API additionally accepts optional `type` (`INCIDENT`, `SERVICE_REQUEST`, `SUGGESTION`) and `category` (a positive category ID or `uncategorized`), each at most once. Both filters narrow the Ticket population for **every** metric — period metrics and current-snapshot metrics alike, including resolution events through their Ticket's current type/category. The period narrows only period metrics; it never restricts current backlog, priority, aging, assignee or attention counts. The response echoes the applied `filters` and returns `filterOptions.categories`. Category filtering uses current category, so a reclassified Ticket follows its new category in both period and snapshot metrics.

All persistence aggregates are read in one MySQL `REPEATABLE READ` transaction. InnoDB's consistent non-locking reads in this isolation share one transaction snapshot, so summary cards and distributions represent the same database moment. This is a read-only snapshot, not the Serializable mutation helper. Queries use database counts/grouping/minimums and only bounded timestamp projections for daily bucketing. Resolution grouping supplies both the distinct count and the earliest in-window timestamps. The operations report adds two queries to the snapshot. A bounded Ticket count supplies previous-period new Tickets. A parameterized MySQL aggregate supplies previous-period resolutions and the three current transition counts with conditional `COUNT(DISTINCT ticketId)`. The event aggregate joins Tickets only when a type or category filter applies. Existing `createdAt`, `(type, createdAt)`, and `(categoryId, createdAt)` indexes support the unfiltered and single-dimension created-count ranges. With both filters, MySQL can use one dimension index and apply the other predicate. The event table's `(ticketId, occurredAt, id)` index can support per-Ticket range access in scoped plans. Broad event aggregates can scan event history because that index starts with Ticket ID. No index or schema changes are included. The requester Department name is stored at Ticket creation by the existing Employee public snapshot contract; IT never reads Employee persistence internals.

Deferred reporting: accumulated resolution cycles, accumulated `WAITING_REQUESTER` duration, business-hours duration, SLA/compliance, historical assignment/category intervals, status-as-of reporting, custom date ranges, exports, materialized analytics, scheduled aggregation, external BI, forecasting, AI insights, and Email Request analytics. These need an approved reporting policy or IT8 ownership first. Formal SLA policies, deadlines, countdowns, breach calculations, and compliance percentages remain out of scope.

At creation, IT2 resolves Department from the authenticated User's current Employee through `getCurrentWorkforceDepartmentSnapshotInTransaction()` in the public Employee module contract. It stores nullable `requesterDepartmentId` and `requesterDepartmentNameSnapshot`; the reference uses `ON DELETE SET NULL`, while the name remains unchanged across Department rename, deletion, or later Employee transfer. IT never imports Employee persistence internals and never uses Department for authorization. Existing Email Request's free-text `department` is a different, user-entered provisioning snapshot and remains intact through IT8.

## 11. Dashboard and LIFF boundary

**LOCKED.** Generic Dashboard shell/menu and App Router composition remain under `components/dashboard`, `constants/dashboard.ts`, `lib/ssot/routes.ts`, and `app/dashboard/**`. IT-specific Dashboard requester self-service form/list, operator queue, detail, Conversation, Activity, analytics views, and Email Request form/history live under `modules/it/presentation/dashboard/**` and are exposed through browser-safe `@/modules/it/client`. The analytics page route is `/dashboard/it/analytics`; its specific pathname mapping precedes the generic `/dashboard/it` root. Presentation uses server-derived `canReadAnalytics`; the API/application query independently verifies current workforce and `it.analytics.read / ALL`. Analytics does not require ticket read/manage, ADMIN, Department, Team, or TeamRole. The Email Request routes remain `/dashboard/email-request` and `/api/email-request`. Capability projections may hide or reveal menu/actions but are never server authorization.

The current channel boundary is:

- **`DASHBOARD`:** requester self-service, operator queue/detail/workflow, analytics, and the Email Request Dashboard.
- **`LIFF_SELF_SERVICE`:** requester self-service only. Effective `it.ticket.read`, `it.ticket.create`, and `it.ticket.comment` scopes are always `OWN`, including when configured authority resolves to `ALL`.
- LIFF does not expose the operator queue, assignment, category/status mutation, `it.ticket.manage`, or `it.analytics.read`.
- Operator priority review and changes are Dashboard-only. Requester Dashboard and LIFF creation and tracking flows remain unchanged and do not expose priority.

IT9A owns the **CLOSED** requester-only authorization/API foundation, including:

- `GET` and `POST /api/line/it/tickets`
- `GET /api/line/it/tickets/:id`
- `GET /api/line/it/tickets/:id/conversation`
- `GET /api/line/it/tickets/:id/activity`
- `POST /api/line/it/tickets/:id/comments`
- `GET /api/line/it/attachments/:id`

IT9B owns the **CLOSED** requester LIFF UI at `/liff/it` and `/liff/it/:ticketId`, including conversation and private attachments. IT9C is **CLOSED** after independent review and integrates the Home module projection and card, shared Bottom Navigation and header, canonical external requester LIFF destinations, and Unified Rich Menu destination. Home and navigation visibility remain presentation only; server APIs enforce authorization. IT9D adds requester Ticket LINE delivery; it does not change authorization or operator destinations.

## 12. Existing Email Request: current access requirements and IT8 history

### Current Access Requirements extension (after IT8)

The [Access Requirements contract](email-request-access-requirements.md) supersedes
IT8's read/create-only and binary-access descriptions below. Email Request remains
separate from `ITTicket`; no processing status or Ticket workflow is introduced.

- `AccessDecision` independently tracks Document System and Shared Drive as
  `UNDECIDED`, `NOT_REQUIRED`, or `REQUIRED`; new requests default to UNDECIDED.
  Shared Drive requires valid nonempty selections only for REQUIRED.
- Nullable expand-compatible decision columns preserve old-application writes.
  Historical document true/false maps to REQUIRED/NOT_REQUIRED; nonempty drives
  map to REQUIRED and empty/null to NOT_REQUIRED. `needsDocumentSystem` remains
  a compatibility mirror; new decisions are the business source of truth.
- `PATCH /api/email-request/:id/access-requirements` accepts only access fields
  and `expectedAccessVersion`. The centralized `email.request.update / OWN|ALL`
  decision is rechecked transactionally; OWN means the original requester.
  There is no implicit/default grant: explicit authorization configuration is
  required. Read/create contracts and Dashboard entry through read OR create
  remain unchanged; update alone grants no read or route access.
- `accessVersion` starts at 1; stale versions return 409. A normalized semantic
  no-op creates no version, history, Audit, or notification side effect. A real
  change atomically writes the mutation, immutable `EmailRequestAccessChange`
  old/new states, strict Audit append, and `EMAIL_REQUEST_ACCESS_UPDATED` parent.
  Durable domain history is independent of generic Audit retention.
- Update identity is `email-request:<id>:access:<version>`; configured
  `email.request.read / ALL` recipients and existing per-recipient transports
  are retained. Update copy is distinct and excludes phone/unnecessary PII.
- History shows nickname and phone without a fake completion status. The Detail
  Sheet shows complete request information and the authorized coherent access
  editor. UI capabilities expose update OWN and ALL separately.

### Historical IT8 ownership and compatibility record

The table and closure evidence below record the IT8 boundary and retained LINE
correction. Their old DTO, authorization, schema, and creation-only Audit statements
are historical evidence, not the current Access Requirements contract.


```text
HISTORICAL THROUGH IT7: app/api + lib/services/email-request
                       + legacy validation/types/constants and UI
AT IT8 CLOSURE: app/API compatibility adapters + modules/it application/domain/
             infrastructure/persistence/presentation
             Notification, Audit, shared outbox lifecycle and generic LINE
             provider transport stay under their existing owners
```

| Surface | Observed contract / migration constraint |
| --- | --- |
| [`prisma/schema.prisma`](../../prisma/schema.prisma) | `EmailRequest` Int id, structured employee/account fields, nullable JSON sharedDriveAccess, free-text `department`, `requestedBy` User; `EmailRequestIdempotency` CUID id, unique `(userId,idempotencyKey)` and emailRequestId. Preserve row IDs, data, and Department text. |
| [`app/api/email-request/route.ts`](../../app/api/email-request/route.ts) | POST authenticates session, requires `email.request.create / ALL`, validates `Idempotency-Key` and Zod body; 201 new, 200 replay, 409 hash conflict, 403 denial, safe 500. Response `{success,message,data:{id,thaiName,englishName,nickname,position,department,needsDocumentSystem,sharedDriveAccess,requestedAt}}`. GET requires `email.request.read / OWN|ALL`, accepts page/limit, returns `{success,emailRequests,pagination}`; OWN is applied in database query. URL and DTO are compatibility contracts. |
| [`modules/it/application/email-request/authorization.ts`](../../modules/it/application/email-request/authorization.ts), [`modules/authorization/registry.ts`](../../modules/authorization/registry.ts) | The current adapter uses the central resolver. Keys stay `email.request.read` (`OWN|ALL`) and `email.request.create` (`ALL`); defaults remain empty and create requires effective `ALL`. Actor remains `DASHBOARD` with `employeeId: null`; HTTP API and broad current-user Employee eligibility behavior are unchanged. Ticket/analytics grants and ADMIN role do not imply Email Request authority. |
| [`modules/it/application/email-request/commands.ts`](../../modules/it/application/email-request/commands.ts), [`idempotency.ts`](../../modules/it/application/email-request/idempotency.ts), [`modules/it/infrastructure/persistence/email-request-repository.ts`](../../modules/it/infrastructure/persistence/email-request-repository.ts) | Canonical payload SHA-256, user-scoped key, `nickname ?? ""`, sorted `sharedDriveAccess`, same-payload replay and changed-payload conflict. One serializable transaction writes EmailRequest, idempotency, and `EMAIL_REQUEST` outbox with `email-request:<id>:created`; P2002 rolls back then reads the committed key. Replay creates no rows or side effects. |
| [`modules/it/infrastructure/persistence/email-request-repository.ts`](../../modules/it/infrastructure/persistence/email-request-repository.ts) | IT infrastructure exclusively owns production `EmailRequest` and `EmailRequestIdempotency` delegate access. OWN uses `where: { requestedBy: userId }`; ALL queries organization-wide. Page/limit remain bounded at 100, descending `createdAt`, and rows include requester id/name/email. |
| [`modules/it/domain/email-request/validation.ts`](../../modules/it/domain/email-request/validation.ts), [`constants.ts`](../../modules/it/domain/email-request/constants.ts), [`contracts.ts`](../../modules/it/domain/email-request/contracts.ts), [`modules/it/client.ts`](../../modules/it/client.ts) | Thai validation messages, phone normalization, Shared Drive vocabulary/defaults, duplicate-option rejection, and browser DTOs are IT-owned. The browser entry exports only browser-safe contracts, constants, and presentation. |
| [`modules/it/presentation/dashboard/email-request`](../../modules/it/presentation/dashboard/email-request), [`components/dashboard/sections/EmailRequestSection.tsx`](../../components/dashboard/sections/EmailRequestSection.tsx), [`app/dashboard/email-request`](../../app/dashboard/email-request) | Form/history/provider moved to IT. SWR remains disabled without read authority; form attempt keys persist after uncertain failure, clear on visible edit and confirmed success. The small shared Dashboard wrapper remains to supply cancel/success navigation. Create-only users see the form without a list GET; read-only users see history without a form. |
| [`constants/dashboard.ts`](../../constants/dashboard.ts), [`app/_lib/auth/current-user.ts`](../../app/_lib/auth/current-user.ts), [`app/dashboard/_lib/route-access.ts`](../../app/dashboard/_lib/route-access.ts) | Generic menu/route mapping and the current-user capability projection remain Dashboard/Auth composition. The route is available for read OR create; form/history gates remain independent. Current-user Employee projection eligibility is unchanged. |
| [`modules/it/application/email-request/notifications.ts`](../../modules/it/application/email-request/notifications.ts), [`modules/notification/index.ts`](../../modules/notification/index.ts) | Inbox recipients remain active users with configured `email.request.read / ALL`; default-only users are excluded. IT owns the unchanged `SYSTEM_ALERT`, Thai text, Dashboard destination, replyEmail reference, and per-recipient dedupe, and calls Notification's public `createForUserOnce`. The obsolete Email Request compatibility adapter was removed. |
| [`modules/it/application/email-request/dispatch.ts`](../../modules/it/application/email-request/dispatch.ts), [`modules/it/infrastructure/notifications/email-request-line.ts`](../../modules/it/infrastructure/notifications/email-request-line.ts), [`modules/it/infrastructure/notifications/email-request-flex.ts`](../../modules/it/infrastructure/notifications/email-request-flex.ts), [`lib/services/outbox/processor.ts`](../../lib/services/outbox/processor.ts) | IT owns Email Request event meaning and resolves configured `email.request.read / ALL` recipients for Inbox and per-recipient `EMAIL_REQUEST_EMAIL` / `EMAIL_REQUEST_LINE` children. The legacy team-user/broadcast runtime path is retired. Email uses the recipient account email, and personal LINE resolves application users through `LineAccountLink`. The shared processor delegates through `@/modules/it` and retains claim/retry/state lifecycle. |
| [`modules/it/application/email-request/audit.ts`](../../modules/it/application/email-request/audit.ts), [`lib/server/audit.ts`](../../lib/server/audit.ts), [`modules/audit`](../../modules/audit) | IT constructs the unchanged selected `EMAIL_REQUEST` Audit fields only for new creation. The thin shared request-metadata seam supplies trusted IP/user-agent and calls the Audit public command best-effort; replay emits no Audit. |

**LOCKED.** Email Request is a structured IT service-request subdomain, not automatically one `ITTicket`. It records the *target employee's* names/contact, position, free-text Department, document-system need and selected shared drives; the authenticated requester is a different identity. The current `EmailRequest` model has no Ticket status, assignee, comments or timeline. Flattening those fields into title/description or automatically creating Ticket rows would change validation, idempotency, recipients, reporting and historic IDs. A future optional link from Email Request to Ticket needs a verified workflow and explicit cardinality. IT8 was an ownership migration first, with no automatic record conversion.

IT8 changed ownership only. It did not change the Prisma schema, create a
migration/backfill, modify existing IDs, add Ticket links, or alter API URLs,
DTOs, authorization keys/scopes/defaults, workforce eligibility, request
validation, idempotency, Inbox wording/dedupe, Audit semantics, LINE payload,
or historical outbox interpretation. The IT dispatcher accepts the existing
`EMAIL_REQUEST` type and `email-request:<id>:created` event key, including
payloads whose historical optional fields are absent.

The initial IT8 closure verification is historical evidence from before the
retained LINE webhook correction: `npm run architecture:check` checked 1,248
source files; lint, typecheck, the dedicated MySQL Email Request integration
suite (22 files; 153 tests), and the full suite (365 files; 3,515 passed,
1 skipped) passed. The correction does not touch persistence or schema.

### Retained LINE webhook compatibility correction

The current Email Request parent fans out Inbox rows plus independent
per-recipient `EMAIL_REQUEST_EMAIL` and `EMAIL_REQUEST_LINE` children for the
configured `email.request.read / ALL` audience. Its former team-user/direct
push and broadcast fallback is retired. Separately, IT8 preserves the formally
retained legacy outbound webhook seam outside IT: `sendLineWebhook`,
`lineNotificationService.sendLineWebhook`, `LineWebhookData`, and
`LINE_WEBHOOK_URL`. `lib/line/types.ts` is a thin type-only bridge to IT's
authoritative `EmailRequestData`; the historical `email_request` shape and
direct `@/lib/line/types` import remain available. The webhook returns false
without a configured URL and posts the unchanged JSON payload when configured.
It is not connected to the active Email Request outbox. The L6/H0 records are
unchanged; removal still requires deployment-owner and external-integration
confirmation.

The focused LINE compatibility tests passed (1 file; 16 tests), IT Email
Request LINE/dispatcher tests passed (2 files; 7 tests), `architecture:check`
passed (1,249 source files), and `lint:strict` and `typecheck` passed. The
correction's one final `npm run test` passed (365 files; 3,515 passed,
1 skipped). The earlier dedicated MySQL Email Request result remains the
verified persistence result; this correction made no persistence or schema
changes. IT8 is **CLOSED**.

## 13. Historical Ticket compatibility inventory

Repository-wide `Ticket`, `TICKET_*`, and `NEW_COMMENT` searches found **no active Ticket aggregate, route, table, or Ticket notification producer**. [`20260812180000_remove_it_support_module/migration.sql`](../../prisma/migrations/20260812180000_remove_it_support_module/migration.sql) superseded pending/processing/failed Ticket outbox rows and dropped `tickets`, `ticket_views`, `ticket_comments`, and `ticket_mutation_idempotency`, while preserving shared histories and enum values. Earlier [`20260724130000_split_ticket_notification_outbox/migration.sql`](../../prisma/migrations/20260724130000_split_ticket_notification_outbox/migration.sql) had split old Ticket delivery by channel; [`20260724150000_add_ticket_mutation_idempotency/migration.sql`](../../prisma/migrations/20260724150000_add_ticket_mutation_idempotency/migration.sql) described a now-dropped Ticket idempotency table. Those migrations document old data handling, not the new domain design.

| Artifact | Classification | Constraint |
| --- | --- | --- |
| `NotificationType.TICKET_CREATED`, `NEW_COMMENT`, `TICKET_UPDATED` | Historical data compatibility | Notification Inbox rows may contain these types. Current UI must keep displaying history; no new producer is proven. |
| `NotificationOutboxType.TICKET_CREATED`, `TICKET_UPDATED` | Obsolete but retained compatibility | Old parent values can exist in superseded/sent history; current [`outbox/types.ts`](../../lib/services/outbox/types.ts) does not dispatch them. |
| `TICKET_CREATED_IN_APP`, `TICKET_CREATED_LINE`, `TICKET_CREATED_EMAIL_REPORTER`, `TICKET_CREATED_EMAIL_IT`, `TICKET_UPDATED_IN_APP_REPORTER`, `TICKET_UPDATED_EMAIL_REPORTER`, `TICKET_UPDATED_LINE`, `TICKET_COMMENT_IN_APP` | Historical data compatibility / obsolete pending delivery | Retained enum rows; pending work was superseded on module removal. Do not re-enable old payloads by merely adding a case. |
| `AuditAction.TICKET_CREATE`, `TICKET_UPDATE`, `TICKET_STATUS_CHANGE`, `TICKET_ASSIGN`, `TICKET_COMMENT`, `TICKET_DELETE` | Historical data compatibility; possible future reusable semantics only after explicit mapping | Existing Audit rows and presentation/tests retain them. `TICKET_DELETE` does not imply new hard-delete behavior. |
| Old `tickets`, `ticket_views`, `ticket_comments`, `ticket_mutation_idempotency` migration definitions | Obsolete physical implementation | Tables are absent from current Prisma schema and were dropped by migration. New persistence requires its own migration and data plan. |
| `EMAIL_REQUEST` outbox and Audit values; `SYSTEM_ALERT` Inbox producer | **Active production behavior** | Preserve Email Request compatibility; these are separate from legacy Ticket. |

Do not delete, rename, reinterpret, or reuse historical stored values in IT0. At IT6/IT9, inspect actual deployed rows and processor contracts before deciding whether any legacy semantic type can be safely reused. New Ticket Audit actions may map to historically named values only with explicit entity/payload compatibility and historical display review. No migration should assume old Ticket records still exist merely because enum values do.

## 14. Security, transaction, and lifecycle invariants

**LOCKED implementation obligations.** IT2 implements server-derived requester identity, validated title/description/type, active workforce and current capability checks, atomic creation/idempotency/event persistence, and expected-version operator writes with transaction-time authorization and assignee revalidation. Same requester/key/canonical input replays; different input conflicts; a unique-key race reads back the committed result. Creation input excludes ownership, assignment, status, category, Department, version, resolution, and permission fields. Ticket writes have no NotificationOutbox intent. IT5A comment POST uses a required `Idempotency-Key`, a server-computed hash of Ticket/author-side/canonical trimmed body, actor-key persistence, and atomic comment plus idempotency commit. Comment body uses the existing 10,000-character Ticket description bound as a conservative technical safety limit pending an IT-specific product maximum; text is never silently truncated. The accepted requester/operator side is server-derived and stored on the immutable comment. Requester comment writes keep the OWN resource predicate and check current workforce, authority and lifecycle in the transaction. Operator replies require both read ALL and comment ALL there. First response is conditionally claimed once by an operator comment in that transaction. Comments do not mutate workflow status/version (except as Section 5 now defines), add a duplicate event, or create Notification, outbox or Audit rows. A stale screen is never sufficient mutation authority. If a requester becomes inactive, history remains but access stops; if an assignee becomes inactive, retain evidence and surface reassignment. Deletion and retention policy must not silently cascade away Tickets, comments or events.

Priority creation and operator mutation follow the same persistence and Audit invariants as the existing workflow: no requester-supplied priority is accepted, version checks happen before no-op/review decisions, stale writes return the established conflict, and failed Activity/Audit persistence rolls back the whole priority mutation. `CLOSED` and `CANCELLED` are the terminal statuses and reject triage/reprioritization. Priority does not mutate status, assignment, or category.

## 15. Explicit non-goals and open product requirements

**Non-goals:** ITIL Problem/Change Management, CMDB/assets, SLA policies/deadlines/countdowns/breaches/compliance or automation, approvals, multi-tenant/external customers, email ingestion, chatbot/AI classification, knowledge base, automatic routing/escalation/on-call, nested IT teams, custom workflow/policy DSL, arbitrary custom fields, and automatic EmailRequest→Ticket conversion. LIFF operator, analytics, and administrative surfaces are out of scope. IT9A adds no LIFF UI, Home card, navigation item, Rich Menu change, or Ticket LINE notification.

The cancellation, closure, reopening, commentability, and requester-reply decisions formerly tracked here are now locked in Section 5; the active backlog and resolution metric definitions are locked in Section 10. They are no longer open product questions.

**Remaining open product questions that may affect later work:**

1. Are internal IT-only notes required? This changes comment visibility, storage and API authorization.
2. Is exactly one current assignee sufficient? If not, assignment cardinality and workload definitions change.
4. Are categories centrally configured by deployment/operator data, or must IT administer them in the app?
5. Are active application accounts without an Employee profile eligible? Current active workforce helper requires an Employee; product wording alone does not settle this exception.
6. What retention/deletion policy applies to Ticket text, files, personal identity snapshots and operational history?

## 16. Incremental implementation roadmap

| Phase | Objective / introduced behavior | Persistence, API, UI, authorization and migration boundaries | Verification scope |
| --- | --- | --- | --- |
| IT1 — Module foundation + authorization (**CLOSED**) | Register `it` domain and five capabilities; add Administration/presentation metadata, role-neutral Default Domain Policy and IT authorization adapter; define/test assignee eligibility. No Ticket mutation or operator configuration data. | Registry/domain extension; trusted actor contract, requester resource policy and capability projection. Verify configured Team/TeamRole/User grants resolve; do not seed/infer an IT Team, TeamRole, membership, grant, or Department→Team mapping. No Email Request migration. | Focused resolver/default/channel/grant and assignee-eligibility contract tests, architecture, lint/typecheck. |
| IT2 — Ticket persistence + workflow (**CLOSED**) | Adds IT-owned Ticket/category/event persistence, creation and idempotency, approved status transitions, assignment, category classification, version concurrency, and transaction-time workforce/authorization checks. | One additive migration; new `it_*` tables; Employee Department snapshot and exact-user configured-authority contracts. No API/UI, comments, attachments, notification/outbox behavior, priority, or Email Request migration. | Pure workflow/validation/hash tests, focused MySQL create/replay/race/revocation/workflow/category/snapshot/concurrency tests, Prisma validation/generation, architecture, lint/typecheck. |
| IT3 — User self-service (**CLOSED**) | Create Ticket, list/detail OWN, status tracking. | Internal Dashboard API handlers; requester-safe DTO; Dashboard presentation and capability-based navigation/route guard; default OWN enforcement. No external versioned API contract. | Query/API isolation, idempotency, route/navigation, and self-service UI tests; architecture, lint/typecheck. |
| IT4 — Operator processing (**CLOSED**) | Bounded organization-wide queue, operator detail, assignment, classification, approved status changes and reference data. | Separate read-ALL operator query/API boundary; assignment/category/status commands reuse IT2; additive queue indexes only; configured authority, no implicit IT role. | Focused operator query/API/UI tests, existing MySQL workflow concurrency/revocation/eligibility tests, architecture, lint/typecheck, Prisma validation, and final full suite. |
| IT5A — Original Conversation + Timeline (**CLOSED; merged presentation superseded**) | Immutable shared requester/operator comments, idempotent append, first operator response timestamp, and the original bounded mixed business timeline. The later presentation correction replaces that mixed read with separate Conversation and Activity queries. | One additive comment/idempotency/firstRespondedAt migration; separate requester OWN and operator read ALL/comment ALL APIs; Dashboard requester/operator conversation. No attachment, notification, internal note or comment Audit behavior. | Historical phase verification covered comment/resource/lifecycle/revocation/concurrency/idempotency and merged-pagination behavior; current source-specific pagination coverage is listed in the presentation correction below. |
| IT5B — Private Attachments (**CLOSED**) | Immutable private image evidence nested under a required-body conversation comment. | One additive attachment table; multipart and unchanged JSON comment paths; IT-owned local private storage; read-authorized protected route; 24-hour orphan cleanup; Dashboard selection/preview and sent-image presentation. Approved limits and deferred retention are recorded in section 8. | Focused validation/storage, comment/idempotency, private-read, cleanup, API, UI, real MySQL, Prisma, architecture, lint/typecheck and one final full suite. |
| IT6 — Notifications (**CLOSED**) | In-app-only Ticket notifications for the approved six-event matrix. | IT-owned audience/semantics/payload/dispatch; transactional `IT_TICKET_IN_APP`; public Notification Inbox command; shared processor wakeup and dispatch; append-only `IT_TICKET`/`IT_TICKET_IN_APP` enum migration. Email and LINE remain deferred. | Focused semantics/strict-payload/presentation/processor tests, real-MySQL transaction/idempotency/concurrency tests, architecture, lint/typecheck, Prisma validation/generation, and one final full suite. |
| IT7 — Analytics Dashboard (**CLOSED**) | Thai operational dashboard over Ticket aggregates only. | Analytics-only `it.analytics.read / ALL`, active workforce; one Bangkok calendar boundary helper; aggregate-only API/DTO; one MySQL `REPEATABLE READ` snapshot; no schema/index change. | Metric/date boundary, API/auth/privacy, route/navigation, race/empty UI, real-MySQL aggregation/EXPLAIN, category/assignee identity tests; architecture, lint/typecheck and final full suite. Architecture checker tests run in an isolated serial Vitest project after the parallel Node/DOM groups; existing timeouts are unchanged. |
| IT8 — Email Request migration (**CLOSED**) | Move existing structured capability into IT without changing API/DTO/idempotency/user behavior. | Transfer Prisma delegate, validation, presentation, notification/Flex and Audit producer ownership behind IT public entries; keep URL/rows/keys/grants. | Existing Email Request API, UI, MySQL idempotency, outbox, LINE, Audit compatibility suites; final architecture, lint, typecheck, and repository-suite gates passed. |
| IT9A — LIFF Authorization + API Foundation (**CLOSED**) | Add requester-only LIFF authorization and compatibility-safe API adapters over the shared IT application. | `LIFF_SELF_SERVICE` supports read/create/comment with effective OWN only; manage and analytics remain Dashboard-only. Add no schema or migration; no UI, Home/navigation/Rich Menu integration, or Ticket LINE delivery. | Registry/resolver and channel-policy tests, LIFF route tests, focused MySQL channel-isolation regression, architecture, lint/typecheck, and one final full suite. |
| IT9B — LIFF Self-Service UI + Conversation + Attachments (**CLOSED**) | Add the requester-facing LIFF experience over the IT9A APIs. | LIFF presentation only; preserve requester-only policy and shared Ticket/application contracts. No Home/navigation/Rich Menu integration or LINE delivery. | Corrective commit `415c9d6cb21d7510e4e610c4e8d4541add60f1f3` passed independent review. Closure verification is recorded in section 25; device acceptance remains IT9E. |
| IT9C — LIFF Home / Navigation / Deep Link / Rich Menu Integration (**CLOSED**) | Add IT to LIFF shell entry points and connect notification-ready Ticket destinations. | Home modules, bottom navigation, external deep-link producers, and Rich Menu integration. | Independent review covered the fixed `LIFF_SELF_SERVICE` capability projection, Home requester visibility, shared Home/card/header/Bottom Nav integration, canonical requester LIFF root/detail destinations, the Unified Rich Menu four-area contract, retained Dashboard Inbox destination, and absence of IT9D delivery leakage. |
| IT9D — IT Ticket personal LINE to requester LIFF (**CLOSED**) | Add personal NHFapp LINE delivery for requester-facing Ticket events only. | `OPERATOR_COMMENTED`, `WAITING_REQUESTER`, and `RESOLVED` use requester LIFF; operator-facing events remain in-app only. Reuse IT6 payload and shared processor; add one forward-only outbox enum value. | Independent review passed on implementation commit `9474a54aefd86014fbd77cfdfed542bd049fb1e9` with no P1/P2 blocker. Final focused tests: 7 files/79 tests; real-MySQL integration: 22 files/154 tests; Prisma validation, architecture, lint, and typecheck passed. No live provider or device acceptance. |
| IT9E-A — Repository E2E + acceptance readiness (**COMPLETE**) | Prepare repository-side E2E/acceptance evidence. | Readiness audit and automated source verification complete. | Focused repository checks recorded in section 29; no device acceptance. |
| IT9E-UX-P0 — Unified IT Workspace + creation evidence (**IMPLEMENTED / review pending**) | Build a reviewable Dashboard IA POC and allow initial Ticket images. | One capability-projected `/dashboard/it` workspace; nullable attachment `commentId`; no workflow, assignment, authorization, or notification-policy redesign. | Focused workspace/requester/LIFF tests, real MySQL IT integration, Prisma, architecture, lint, typecheck, and one production build; evidence in section 29. |
| IT9E-B — Android/iPhone device acceptance (**PAUSED / NOT RUN**) | Complete human smartphone acceptance only after review of the new POC. | Not started; remains paused pending product review. | No device acceptance was run in this phase. |
| IT10 — Final Hardening + Compatibility + Retention Audit (**OPEN / deferred**) | Review deployed legacy rows, retention, operational failure modes and final ownership. | Only approved compatibility cleanup/migrations; explicit decision before any enum or grant change. | Architecture/security regression, relevant broad suite and deployment data review. |
| IT11 — Audit Integration & Accountability (**COMPLETE**) | Add attributable accountability evidence for each successful state-changing IT Ticket command. | Reuse retained Ticket actions through `@/modules/audit`; append in the existing Ticket transaction; preserve Email Request compatibility behavior and Ticket operational history. | Focused Ticket/Audit tests, trigger-based MySQL rollback, Email Request regressions, architecture, lint/typecheck, and the stable relevant full suite; results in Section 31. |

Each phase needs its own stable diff and relevant verification; no phase is implicitly authorized by IT0. Split a phase further if a product question blocks only part of it. IT0 closed when this document recorded ownership, current compatibility, locked invariants and the open decision ledger. It did not claim future product policies were approved.

## 20. IT9A closure

IT9A is **CLOSED**. The central registry supports `it.ticket.read`, `it.ticket.create`, and `it.ticket.comment` on `DASHBOARD` and `LIFF_SELF_SERVICE`; `it.ticket.manage` and `it.analytics.read` remain Dashboard-only, and no IT capability supports `SYSTEM`. The IT channel policy preserves configured resolver evidence and clamps effective LIFF requester scopes to OWN for USER and ADMIN alike. Dashboard configured ALL behavior remains unchanged.

The `/api/line/it/**` requester routes use `requireLiffWorkforceSession()` and the same IT application commands, requester queries, timeline, comment attachment, and private download operations as Dashboard. Create/comment idempotency and transactional outbox behavior remain owned by IT application commands. Ticket creation has a dedicated process-local mutation-rate-limit scope; attachment comments reuse the existing attachment scope. A focused real-MySQL channel-isolation regression proves an operator with configured ALL can access/comment on their own Ticket through LIFF but cannot access/comment on a second requester's Ticket, while Dashboard ALL behavior remains available.

At the IT9A phase boundary, there was no Prisma schema change or migration, `/liff/it` UI, Home/navigation/Rich Menu integration, operator/analytics LIFF route, or Ticket LINE/Email delivery. IT9B–IT9E and IT10 were then open.

## 17. IT1 closure

IT1 is **CLOSED**. The authorization registry includes the `it` domain and exactly the five approved Dashboard capabilities. The IT adapter composes role-neutral defaults (`read/create/comment OWN`) with the central resolver; `manage` and analytics have no defaults. Administration runtime and Thai presentation metadata cover every capability. The resource policy maps OWN only to `requesterUserId === actor.userId`, and assignee eligibility requires active workforce plus configured read/comment/manage ALL.

`modules/it/index.ts` is the supported server entry. At IT1 closure there was no Ticket persistence/runtime, UI/client entry, production IT Team/grant configuration, or Department-to-Team mapping. IT2 subsequently added Ticket persistence and server commands without changing those authorization and ownership boundaries. Email Request remains on its current implementation pending IT8; existing historical `TICKET_*` compatibility values are unchanged.

## 18. IT2 closure

Historical IT2 phase boundary: the limited transition set below describes what IT2 implemented at that time. It has since been extended; Section 5 is the current canonical lifecycle.

IT2 is **CLOSED**. The additive migration creates only `it_tickets`, `it_ticket_categories`, `it_ticket_events`, and `it_ticket_create_idempotency`, with Ticket type/status/event vocabularies, history-preserving relations, requester/assignee/category/Department indexes, a Department name snapshot, and a version token. No legacy Ticket tables or data are restored.

`modules/it/index.ts` exposes the validated creation command, status-transition command, assignment command, category classification command, stable result/error/enumeration contracts, and the pure transition rule. Creation binds requester to the trusted actor, defaults to `OPEN`/unassigned/uncategorized/version 1, and commits Ticket + `CREATED` event + SHA-256 idempotency row in one Serializable transaction. Same-key/same-canonical-input requests replay; a changed payload conflicts. Operator writes recheck current workforce and manage ALL in their transaction, condition on expected version, increment the version, and append a structured event atomically. Assignment additionally requires active target workforce plus configured read/comment/manage ALL; no default scopes, role, Department, Team name, or analytics grant counts.

Only `OPEN → IN_PROGRESS`, `IN_PROGRESS → WAITING_REQUESTER`, `WAITING_REQUESTER → IN_PROGRESS`, and `IN_PROGRESS → RESOLVED` execute. `resolvedAt` is set at resolution. `CLOSED` and `CANCELLED` remain stored vocabulary only. Category classification accepts active categories, supports clearing, and returns a no-change result without event/version churn when unchanged. Title is limited to 200 characters and description to 10,000 characters after trimming; both are required and Thai Unicode is preserved.

IT2 adds no API/UI, priority, comments, attachments, notifications/outbox events, Audit producers, category seeds, production IT grants, Department-based authorization, or Email Request migration. The current Employee and Authorization public contracts supply transaction-aware workforce/Department snapshots and configured exact-user scope checks. These commands are internal server contracts for IT3/IT4 delivery adapters.

## 19. IT3 closure

Historical IT3 phase boundary: the exclusions below describe the requester API slice at that time. Ticket lifecycle decisions now locked in Section 5 supersede the former open status questions.

IT3 is **CLOSED**. The IT application query boundary provides bounded, newest-first requester list pagination and requester detail. Both queries revalidate current workforce and `it.ticket.read`; the list/count predicates include `requesterUserId`, and detail uses both Ticket ID and requester ID in the database lookup. Foreign and absent Tickets share the same not-found result. The explicit requester DTO excludes ownership, Department, assignee, version, authorization, and event-history data.

The internal Dashboard API is `POST /api/it/tickets`, `GET /api/it/tickets`, and `GET /api/it/tickets/[ticketId]`. Creation reuses the IT2 schema and command, requires `Idempotency-Key`, derives requester identity from the authenticated session, and preserves replay/conflict results. There is no external versioned API contract. The Dashboard route `/dashboard/it` and requester detail route use the server-derived IT capability projection for navigation/route presentation; API and application boundaries remain authoritative and independently validate access. `@/modules/it/client` exposes only browser-safe contracts and self-service presentation.

Focused query, API, Dashboard, route-access, navigation, route-SSOT, and current-user projection tests passed: 88 tests across 7 files. `npm run architecture:check` passed for 1,176 source files, and `npm run lint:strict` and `npm run typecheck` passed. One `npm run test` full-suite attempt reported 3,336 passed and 5 failures across two files: four current-user projection tests lacked the new IT mock, then passed in isolation (9/9) after the fixture update; the Routine browser graph architecture test timed out under full-suite load, then passed in isolation (1/1). No second agent-run full-suite was made for that IT3 work. After the completed IT3 implementation was committed, the user manually ran the final full suite and confirmed it passed; no count was provided for that confirmation, and the agent did not execute that final verification.

At the IT3 closure boundary, its requester/API slice had no operator queue or ALL-ticket query, assignment/category/status mutation surface, comments, timeline/events, attachments, notifications/outbox behavior, Ticket Audit producer, priority, cancellation/closure/reopen flow, analytics, LIFF support, or Email Request migration. The lifecycle decisions formerly open at that boundary are now locked in Section 5; the other listed capabilities were deferred to later phases or open product decisions.

## 20. IT4 closure

Historical IT4 phase boundary: the transition controls listed below describe IT4's implementation. The approved lifecycle is now defined in Section 5. Since 2026-12-23, `triageITTicket()` and PATCH `/api/it/operator/tickets/[ticketId]/triage` replace the assignment and category commands and endpoints named below.

IT4 is **CLOSED**. It adds separate organization-wide operator reads under `modules/it/application/ticket-queries.ts`; each queue, detail, and reference query validates current workforce and effective `it.ticket.read / ALL` in the transaction before querying Ticket/category rows. IT3 requester queries remain owner-scoped and unchanged. The explicit operator DTO contains only Ticket processing fields and requester/assignee/category presentation; it does not expose raw relations, events, comments, or notification state.

The queue is bounded to 25 rows by default and 100 maximum. Its opaque, canonical base64url cursor carries `(createdAt, id)` and continues deterministic `createdAt DESC, id DESC` ordering, including equal timestamps. Strict filters for status, type, category/uncategorized, assignment state, and assignee become database predicates. A cursor/filter never grants access, and the operator API rejects unknown query keys rather than accepting client scope authority.

`GET /api/it/operator/reference` returns active categories and safe assignable-operator labels. Candidate users must have active workforce and configured `it.ticket.read / ALL`, `it.ticket.comment / ALL`, and `it.ticket.manage / ALL`, resolved through Authorization's public configured-authority query and Employee's active display projection. Defaults, ADMIN role, Team/TeamRole names, Department, job title, and analytics grants do not satisfy this reference eligibility. `assignITTicket()` revalidates workforce and configured eligibility in its mutation transaction. Existing ineligible/inactive assignees remain displayed and are not transferred automatically. Active categories are selector choices; historical inactive categories remain visible on attached Tickets and can be cleared/reclassified.

Operator mutations reuse `assignITTicket()`, `setITTicketCategory()`, and `transitionITTicketStatus()`. Every PATCH requires the currently displayed `expectedVersion`; IT2 transaction-time manage-ALL checks and version compare-and-update remain authoritative. Only `OPEN → IN_PROGRESS`, `IN_PROGRESS → WAITING_REQUESTER`, `WAITING_REQUESTER → IN_PROGRESS` by operator resume, and `IN_PROGRESS → RESOLVED` are offered. Status conflict reasons are returned as 409; the UI reloads the latest Ticket and requires explicit review before another mutation. Other stale reference conflicts refresh their selector data. `WAITING_REQUESTER` is presented as waiting for requester information.

Internal routes are `GET /api/it/operator/tickets`, `GET /api/it/operator/tickets/[ticketId]`, `GET /api/it/operator/reference`, and PATCH `/api/it/operator/tickets/[ticketId]/assignee`, `/category`, and `/status`. The existing requester route `/dashboard/it` is preserved. Operator queue/detail live under `/dashboard/it/queue` and `/dashboard/it/queue/[ticketId]`; navigation requires read ALL, while mutation controls additionally require projected manage authority. All pages and API routes enforce their own server boundaries.

The additive migration `20260925100000_it4_operator_ticket_queue_indexes` adds `(createdAt, id)` for the unfiltered queue and `(assignedToUserId, createdAt, id)` for assignment-state/assignee queries. Existing IT2 status, type, and category indexes serve those filters. As historical context, IT4 intentionally added no category seed or authorization grants; the later POC/UAT category bootstrap correction is recorded in section 30.

Verification executed: focused operator query/API/presentation/navigation tests passed (including 37/37 and 20/20 final follow-up subsets); `npm run test:integration:mysql` passed (18 files, 117 tests), applying all migrations to the dedicated integration database; `npm run architecture:check` passed for 1,191 source files; `npm run lint:strict`, `npm run typecheck`, and `npx prisma validate` passed; the final `npm run test` passed (345 files, 3,376 tests). Impeccable UI detection returned no findings. The IT3 final full-suite confirmation remains user-run after the committed IT3 implementation as recorded above.

At the IT4 closure boundary, the operator slice had no conversation/comments, internal notes, timeline UI, attachments, notifications, Audit producer, SLA/priority, analytics, cancel/close/reopen transitions, automatic resume/assignment, category administration, production Team/grant seeding, LIFF behavior, or Email Request migration. The transition exclusions describe that historical boundary; Section 5 now defines the approved lifecycle. The other listed items continued to be deferred to later phases or open product decisions.

## 21. IT5A implementation status — Original Conversation + Timeline (historical)

Historical IT5A phase boundary: its comment rules already blocked resolved replies, but the product policy was not yet recorded there. Section 5 now locks the current commentable states and explicitly keeps `RESOLVED` non-commentable.

IT5A is **CLOSED**. Its implementation remained unchanged during IT5B. Closure was initially pending after the recorded IT5A full-suite timeouts below; the later integrated full-suite run in section 22 passed and validates the unchanged IT5A implementation. The single additive migration `20260925110000_it5a_ticket_conversation` adds `ITTicketCommentKind`, nullable `ITTicket.firstRespondedAt`, `it_ticket_comments`, and `it_ticket_comment_idempotency`. Comments store the authenticated author, server-derived `REQUESTER`/`OPERATOR` kind, trimmed body, and timestamp. Ticket, author, idempotency author, and linked comment relations use restrictive delete behavior. The comment query index is `(ticketId, createdAt, id)`; idempotency uses unique `(authorUserId, idempotencyKey)` and unique `commentId`. No old Ticket table/comment data is restored or migrated.

Both comment POST routes require `Idempotency-Key` and accept only `{ body }`. The shared key schema is applied in the application command. SHA-256 is calculated server-side from Ticket ID, endpoint-derived author side, and canonical trimmed body; the database key is scoped to authenticated User. The comment and idempotency row commit atomically. Same User/key/canonical request replays the existing comment; any changed Ticket, body, or requester/operator side conflicts. Concurrent same-key writes converge on one row and a readback replay. Bodies preserve Thai Unicode, reject malformed surrogate sequences and empty trimmed text, and use the existing 10,000-character description bound as an implementation safety maximum pending an IT-specific product maximum; the server rejects overflow rather than truncating. Both routes also enforce a bounded 64 KiB JSON request envelope as a technical request-safety limit.

Comments are accepted only in `OPEN`, `IN_PROGRESS`, or `WAITING_REQUESTER`. `RESOLVED`, `CLOSED`, and `CANCELLED` return an explicit domain conflict. Requester replies in `WAITING_REQUESTER` append a comment without changing status or workflow version; the existing operator resume remains explicit (IT5A boundary; superseded by the automatic resume in Section 5). IT5A does not define or enable requester replies while `RESOLVED` (Section 5 now defines the explicit reopen). The first accepted `OPERATOR` comment conditionally sets `firstRespondedAt` to that comment's creation time in the same transaction; requester messages and workflow writes do not set it, and replay/later/competing replies cannot replace it.

Requester APIs are `GET /api/it/tickets/[ticketId]/conversation`, `GET /api/it/tickets/[ticketId]/activity`, and `POST /api/it/tickets/[ticketId]/comments`. Both reads always use Ticket ID plus authenticated requester ID as the resource predicate, including for actors with read ALL. Foreign and missing requester Tickets share the safe 404 result after current workforce/capability checks. Operator APIs are `GET /api/it/operator/tickets/[ticketId]/conversation`, `GET /api/it/operator/tickets/[ticketId]/activity`, and `POST /api/it/operator/tickets/[ticketId]/comments`; both reads require current read ALL and writes independently require read ALL plus comment ALL. Manage ALL does not imply comment ALL, and comment ALL does not imply workflow manage authority. All authority is resolved again in the serializable mutation transaction.

The old merged timeline query was removed after repository-wide consumer search found only the Dashboard and LIFF clients that are migrated here. Conversation queries only `ITTicketComment`, ordered and paginated by `(createdAt, id)`; Activity queries only `ITTicketEvent`, ordered and paginated by `(occurredAt, id)`. Each page has a default limit of 25 and a maximum of 100, fetches at most `limit + 1` from its own source, and uses a Ticket-bound source-specific cursor. Pages are internally chronological and contain the latest bounded slice first; older pages append before them in each presentation. Conversation DTOs contain comment author, timestamp, body, and ordered safe attachment summaries. Activity DTOs contain structured event facts. Attachment bytes and storage metadata are not Activity rows. Names use the current linked User/Employee display identity; no historical-name snapshot was added, so later identity rename may change a rendered historical label. No comment event, AuditLog producer, Inbox notification, NotificationOutbox intent, email, or LINE delivery is added.

Requester detail `/dashboard/it/[ticketId]`, operator detail `/dashboard/it/queue/[ticketId]`, and LIFF detail `/liff/it/[ticketId]` present Conversation as human communication and Activity as secondary Ticket history. Requester Activity is collapsible; operator Conversation precedes Activity on mobile. Reply controls use projected comment OWN and comment ALL separately from operator manage ALL; APIs remain authoritative. The composer preserves an idempotency key after uncertain failure for the same canonical body and selected file identities, changes it when visible request facts change, and clears it only after a confirmed response. Sent attachments are safe nested comment summaries rendered through the authenticated attachment-ID route; storage metadata never reaches the browser. No attachment Activity row, notification, new Audit producer, comment edit/delete, or business deletion is added. Internal IT notes and SLA calculations remain deferred.

Implementation verification before the presentation correction: the focused IT domain/application/presentation/API/requester/operator suite passed (150 tests across 13 files), including all 7 API route tests; Dashboard route-access passed 12/12. MySQL integration passed (19 files, 127 tests) against the dedicated integration database, including the IT5A migration and concurrency cases. `npx prisma generate`, `npx prisma validate`, `npm run architecture:check` (1,203 source files), `npm run lint:strict`, and `npm run typecheck` passed; Prisma emitted the repository's existing `package.json` config deprecation warning.

Presentation correction verification at that phase boundary: the focused operator detail file passed 9/9 tests, including version-change refresh, conflict refresh, no-op version stability, and comment-local-append behavior. `npm run lint:strict` and `npm run typecheck` passed. `npm run architecture:check` passed for 1,203 source files. The full-suite attempt at that point completed with 344/347 files passing and 3,397/3,403 tests passing. Six tests timed out: four in `__tests__/architecture/check-architecture.test.ts`, one in `LeaveReportsDashboard.test.tsx`, and one in `StockInventoryAddItemDialog.test.tsx`. Isolated diagnostics passed Leave 1/1 and Stock 3/3; the architecture test file passed 250/251, with `allows the current Routine browser graph` still timing out at 30 seconds. The other three architecture cases that timed out in that run passed in isolation. No further full-suite run was performed at that point. The later clean integrated full-suite result recorded in section 22 resolves that pending verification and closes IT5A without rewriting the earlier failure history.

## 22. IT5B closure — Private Ticket Attachments

IT5B is **CLOSED** with the approved product decisions implemented. The additive migration `20260925120000_it5b_private_ticket_attachments` adds only `it_ticket_attachments` plus the comment composite uniqueness needed to enforce Ticket/comment consistency. Attachment metadata has restrictive Ticket, comment, and uploader relations, unique storage key, and unique comment position. There is no backfill or change to IT5A comment/idempotency records, Leave attachments, Stock uploads, or historical Notification/Audit enums.

Storage validation/normalization, request handling, private reads and cleanup are IT-owned. The focused tests cover decoded image acceptance and rejection, size/name/path limits, private storage, partial failure cleanup, multipart parsing, route authorization, safe DTO parsing, and orphan cleanup. Final focused storage/cleanup checks passed 9 tests with the Windows-only symlink test skipped; comment/API/read/cleanup routes passed 21 tests; presentation parsing passed 15 tests; the new Dashboard conversation component passed 4 tests. The post-full-suite compatibility rerun of the existing requester/operator UI and route tests passed 33/33. The final dedicated real-MySQL IT5B integration file passed 9/9 tests, including concurrent same-key convergence, original zero-attachment hash replay, attachment ownership/ordering and restrictive relations. An earlier broad MySQL integration run passed 20 files/136 tests; a later run exposed one integration fixture missing manage authority, which was corrected and verified by the final focused 9/9 run rather than rerunning the broad suite.

The earlier IT5B full-suite attempt reported 350/354 files and 3,419/3,443 tests passing, with 23 failures and 1 skip. Sixteen tests in `__tests__/architecture/check-architecture.test.ts` timed out while that architecture file took 503 seconds under full-suite load. Seven existing IT route/UI tests failed because their fixtures omitted JSON `Content-Type` or the required stable `attachments: []` response, and two UI assertions read a `Headers` instance as a plain object. The affected fixtures/assertions were corrected and the route/UI selection passed 33/33.

The compatibility correction restores missing/empty `Content-Type` as the bounded JSON path while explicit unsupported media types still fail with 415. Composer retries retain an attempt until the current canonical signature is calculated at submission; tests cover direct retry, canonical whitespace edits, body/file changes, post-success clearing, and no duplicate local timeline item. The focused correction plus IT attachment/comment regression selection passed (13 files, 96 tests, 1 skipped). `npm run lint:strict`, `npm run typecheck`, and `npm run architecture:check` passed; the architecture check covered 1,220 repository source files. The final integrated `npm run test` run passed **354/354 files**, with **3,449 tests passed and 1 skipped** (3,450 total; 228.60 seconds). This later clean run validates unchanged IT5A and closes its earlier verification debt as well as IT5B. The old failed run remains recorded above as historical evidence.

No attachment Audit producer, comment edit/delete, business file deletion, object storage, or multi-host local-disk support was added. Committed attachment retention duration remains deferred to IT9; resolved-ticket reply/reopen policy is now locked in Section 5. Internal notes, formal retention, and future private object storage remain deferred.

## 23. IT6 implementation — Ticket Notifications

IT6 implements only the in-app event matrix in section 9. One active Inbox semantic, `NotificationType.IT_TICKET`, and one channel-specific outbox type, `NotificationOutboxType.IT_TICKET_IN_APP`, were appended by forward-only migration `20260925130000_add_it_ticket_notifications`. The migration preserves all existing enum values and rows, performs no backfill, and does not reinterpret historical `TICKET_*` data. Only `IT_TICKET_IN_APP` is added to the active shared outbox whitelist.

The IT application resolves the configured active-workforce operator audience through Authorization and Employee public contracts and reuses the assignee eligibility policy. Ticket create, assignment, qualifying status transitions, and comment operations persist notification intents atomically with their business facts. A replay creates no new source fact or intent. Stable event identity uses the immutable Ticket event/comment ID plus Ticket ID, recipient, and channel, so each reassignment generation and recipient has its own row. At dispatch, `ASSIGNED` is applicable only when its source event is the latest `ASSIGNED` or `UNASSIGNED` generation and the recipient is still eligible and currently assigned. `WAITING_REQUESTER` is applicable only when its source is the latest `STATUS_CHANGED` generation, the Ticket remains waiting, and the requester remains eligible. Other comment and informational event semantics are unchanged. Source loading, generation/current-state and recipient validation, and Inbox creation run inside the shared Serializable transaction boundary so a competing Ticket mutation cannot commit between validation and Inbox persistence. The shared processor delegates to the IT public dispatcher; IT never imports the processor. The dispatcher validates the versioned payload against its persisted source, suppresses stale/ineligible recipients as `SUPERSEDED`, and calls Notification's idempotent public Inbox command. Requester and operator action URLs use `APP_ROUTES.dashboardIT` and `APP_ROUTES.dashboardITQueue` respectively. This correction adds no schema change or migration.

IT6 is in-app only. Email is deferred; NHFapp LINE and IT LIFF remain deferred pending an IT product decision. Legacy `TICKET_*` outbox values remain non-dispatchable historical storage, and legacy Inbox values remain renderable. Notification continues to own only Inbox persistence/read state; the shared outbox retains claim/retry/backoff/dead-letter/supersede lifecycle.

The original IT6 implementation passed 12 focused files / 138 tests and the dedicated real-MySQL file 8/8 before this correction. For the generation/isolation correction, focused dispatcher/domain tests passed (3 files / 8 tests), the dedicated real-MySQL IT6 file passed (10/10, including delayed A→B→A and repeated WAITING generations), affected IT workflow/conversation/attachment integrations passed (3 files / 33 tests), and shared outbox processor tests passed (2 files / 46 tests). `architecture:check` passed over 1,230 source files, `lint:strict` passed, and `typecheck` passed. The first full MySQL integration run for the original IT6 implementation applied the migration and passed 20 other integration files; its IT6 file exposed a fixture that attempted a physical User delete blocked by the repository's restrictive foreign keys. The fixture now uses the supported soft-delete lifecycle, and the corrected IT6 MySQL file passed 8/8 before this correction. No Prisma schema validation or generation was needed for this schema-free correction.

Earlier repository-wide runs during initial IT6 verification had resource-sensitive timeouts: the default run passed 348/356 files (3,444 passed, 15 timed out, 1 skipped), and a two-worker run passed 354/356 files (3,457 passed, 2 timed out, 1 skipped). The affected UI and architecture checks passed when run in isolation. The final `npm run test` after the generation and transaction correction passed **357/357 files**, with **3,460 tests passed and 1 skipped** (3,461 total; 228.07 seconds). This clean repository-wide gate verifies the corrected implementation, and IT6 is **CLOSED** as of 2026-09-25.

## 24. IT7 implementation — Operational Analytics Dashboard

The created/resolved visualization uses Recharts v3 with the shared shadcn/ui Chart component. IT presentation keeps `7D`/`30D` daily and groups only the supplied `90D` daily counts into Monday-based Bangkok calendar weeks. Partial-week labels use the first/last included dates; each series retains its source total. The expandable daily report always retains the original API rows, including for `90D`. No Ticket events are reconstructed in the browser, and the authoritative analytics contract, queries, authorization, and current-backlog snapshot semantics are unchanged.

IT7 implements section 10's fixed aggregate contract at `/dashboard/it/analytics` and `GET /api/it/analytics`. The Thai page uses `7D`, `30D`, or `90D`, defaults to `30D`, presents current backlog and period facts, and includes zero-filled created/resolved daily buckets plus the approved current and period distributions. Loading, safe error/retry, zero-data, and rapid period-change states are covered. The page and menu use the server-derived `canReadAnalytics` projection; the application query independently rechecks active workforce and `it.analytics.read / ALL` inside its consistent read transaction.

Infrastructure uses database-side `count`, `groupBy`, and `min` operations, period-bounded timestamp projections, distinct Ticket grouping for resolution events, and no per-Ticket query loop. The multiple reads use one InnoDB `REPEATABLE READ` snapshot. No schema field, migration, index, materialized table, scheduled aggregation, or new dependency was added.

Category and assignee groups retain their `categoryId` and `assignedToUserId` identities through application composition; counts are never re-aggregated by display label. Duplicate category names use the unique business-safe category key only when needed. Duplicate active assignee names and unresolved/inactive fallback labels receive deterministic ordinal suffixes based on the underlying ID order. Department remains intentionally grouped by its normalized creation-time snapshot label.

The real-MySQL integration fixture captured `EXPLAIN FORMAT=JSON` for the global `STATUS_CHANGED → RESOLVED` period query. On its three event rows, MySQL used the existing `it_ticket_events_ticketId_occurredAt_id_idx` with `access_type = index`, examined 3 rows, and estimated cost `0.55`; its leading `ticketId` key part does not filter the global event predicates. **No new index added; existing plan/data size accepted for IT7.** The measured fixture does not represent production-scale volume; revisit this index decision only with representative operational row counts and a demonstrated material scan.

The dimension-identity correction passed focused application/repository tests (11/11), Dashboard presentation tests (9/9), and the dedicated real-MySQL analytics tests (3/3). The MySQL regression preserved distinct duplicate-name categories, active assignees and unresolved assignees; both category and assignee breakdown sums equalled current backlog. `npm run architecture:check`, `npm run lint:strict`, and `npm run typecheck` passed. No schema or migration change was made.

Two earlier parallel full-suite runs timed out different tests in `__tests__/architecture/check-architecture.test.ts`. `allows the current Routine browser graph` exceeded its 30-second limit at 43.56 seconds and passed alone in 21.67 seconds. Later, `reads changed runtime imports again on a later scan of the same root` exceeded the default 5-second limit at 6.06 seconds and passed alone in 1.05 seconds. Neither run reported an assertion failure in those cases. Vitest now runs the architecture checker in its own serial project after the parallel Node and DOM projects; the original test timeouts remain unchanged.

After this runner adjustment, the final `npm run test` passed **363/363 files**, with **3,493 tests passed and 1 skipped** (3,494 total; 260.81 seconds). The final `npm run architecture:check` passed for 1,245 repository source files. IT7 is **CLOSED** as of 2026-09-26. IT8 Email Request migration was the next phase; its closure evidence is recorded in section 12.

## 25. IT9B implementation — Requester LIFF presentation

IT9B implements the requester-facing presentation over the IT9A `/api/line/it/**` routes. The App Router pages at `/liff/it` and `/liff/it/[ticketId]` compose the browser-safe `@/modules/it/client` entry; IT-specific interaction and transport ownership live under `modules/it/presentation/liff/**`. `APP_ROUTES.line.it` and `APP_ROUTES.line.itTicket()` provide internal navigation. The list uses the requester DTO and existing page pagination; creation accepts only type, title, and description, updates the visible first page when possible, and links directly to the new Ticket. Detail renders the requester fields and resolved timestamp when present. No Ticket creation attachment flow was added.

Historical IT9B presentation: LIFF originally read a merged timeline and distinguished lifecycle events from comments inside one conversation. The current Conversation and Activity separation is documented above: LIFF Conversation reads only comments, while its secondary Activity disclosure reads only events. Replies still appear only for `OPEN`, `IN_PROGRESS`, and `WAITING_REQUESTER`; a requester reply does not change status (IT9B boundary; Section 5 defines the current automatic resume). Creation and comment mutations use the shared LIFF API client with session recovery enabled and automatic mutation replay disabled. Creation reuses an idempotency key for an unchanged logical payload; comment attempts reuse the existing IT signature helper over Ticket, body, and selected-file content. Both invalidate the key when the logical submission changes and prevent overlapping submit events.

Private evidence is fetched only from `/api/line/it/attachments/:attachmentId` using authenticated, no-store LIFF reads. The browser renders protected Blob URLs and revokes them on retry, staleness, removal, and unmount. Attachment type, count, per-file size, and total size checks reuse the canonical IT contract; server image processing and authorization remain authoritative. Safe Thai error messages cover expired/recovered sessions, denied or hidden resources, conflicts, oversize requests, rate limits, and service failures. No IT9A backend correction, schema change, migration, capability change, or feature flag was needed.

Historical phase map at the IT9B closure boundary: **IT9A = authorization/API foundation (CLOSED); IT9B = requester LIFF presentation (CLOSED); IT9C was OPEN / next phase** for LIFF Home, navigation, external requester deep links, and Rich Menu integration. IT9D was OPEN for IT Ticket LINE delivery; Ticket Email delivery remained deferred. IT9E was OPEN for end-to-end and Android/iPhone acceptance. IT10 hardening was OPEN/deferred. IT9C–IT10 work was not included in IT9B. Section 26 records the later IT9C implementation and is the current phase state.

### IT9B closure verification evidence

The independently reviewed corrective commit was `415c9d6cb21d7510e4e610c4e8d4541add60f1f3`. From that exact clean HEAD, the focused verification command
`npm.cmd run test -- modules/it/presentation/liff __tests__/api/line-it-ticket-routes.test.ts __tests__/api/it-ticket-conversation-routes.test.ts __tests__/lib/liff-routes.test.ts __tests__/lib/liff-session-recovery.test.ts __tests__/lib/line-liff-session.test.ts modules/it/presentation/dashboard/ticket-attachment-client.test.ts`
passed **9 test files / 76 tests**. It covered requester presentation and mutations, idempotency fallback/retry, timeline pagination, private attachment validation and explicit tap-to-load with retry and Blob cleanup, shared LIFF session recovery without unsafe mutation replay, requester API/security, and route constants.

The following final gates also passed from that HEAD: `npm.cmd run architecture:check` (1,263 repository source files), `npm.cmd run lint:strict`, `npm.cmd run typecheck`, and one `npm.cmd run build`. The production build compiled successfully, generated all 99 static pages, and included `/liff/it` and `/liff/it/[ticketId]`. A full repository test suite was not run; it was not required for this scoped closure. No backend, API, authorization, domain, schema, or workflow behavior changed in the corrective commit.

## 26. IT9C closure — Shared LIFF integration

IT9C is **CLOSED** after independent review. This current-state record follows
the IT9B phase-boundary record above; it does not change the historical scope
or verification recorded there. Review covered the fixed
`LIFF_SELF_SERVICE` IT capability projection, Home requester visibility, the
shared Home/card/header/Bottom Nav integration, canonical requester LIFF
root/detail destinations, the Unified Rich Menu four-area contract, the retained
Dashboard Inbox destination, and confirmation that no IT9D delivery behavior
leaked into IT9C.

`modules/line` now includes IT's canonical `ITPresentationCapabilities` in the
Home capability response. It builds the IT context from the verified LIFF
workforce identity using the fixed `LIFF_SELF_SERVICE` channel, then delegates
projection to `getITPresentationCapabilities()` in `modules/it`. No LINE-owned
IT capability model or role-based visibility rule was added. The requester Home
module is product-configured as available without a feature flag and becomes
enabled only when `canReadOwnTickets` or `canCreateOwnTickets` is true. Home
visibility remains presentation-only; direct IT APIs retain authorization.

LIFF Home adds the requester card `แจ้งปัญหา IT`, with `ขอความช่วยเหลือและติดตาม
Ticket ของคุณ`, linked to `/liff/it`. The shared Bottom Navigation adds IT as its
fifth item and the shared header identifies `/liff/it/**` as `บริการ IT`,
including Ticket details and future nested routes. No operator navigation is
present.

The IT server entry exports `buildITLiffUrl()` and
`buildITTicketLiffUrl(ticketId)`. Both use the shared `buildLiffUrl()` LIFF origin
contract and `APP_ROUTES.line`; the Ticket helper validates a positive safe
integer through the existing IT database ID boundary. These are external LIFF
destinations for future IT9D delivery. Existing IT requester Dashboard Inbox
notifications continue to use `/dashboard/it/:ticketId`.

The unified `2500×843` Rich Menu has four adjacent, non-overlapping `625×843`
areas in this order: Stock, Leave, Routine, IT. The IT action label is `แจ้ง IT`
and its URI targets the canonical LIFF requester root. The four-panel PNG is
generated by `scripts/generate-nhf-rich-menu.ts` as a `2500×843` PNG of 82,028
bytes; the Routine-only compatibility entry points remain available. IT9C does
not send Ticket LINE notifications,
change authorization capabilities or defaults, add a feature flag, alter Ticket
workflow, or change schema/migrations.

At the IT9C closure boundary, IT9D was **OPEN / next phase**; IT9E remained
**OPEN** for product and Android/iPhone acceptance; IT10 remained
**OPEN / deferred**. Device acceptance had not been performed at that boundary.

## 27. IT9D closure — requester Ticket LINE

IT9D is **CLOSED**. Independent review of implementation commit
`9474a54aefd86014fbd77cfdfed542bd049fb1e9` passed with no P1/P2 runtime,
authorization, privacy, delivery, retry, persistence, or architecture blocker.
The approved matrix enables personal NHFapp LINE only for requester
`OPERATOR_COMMENTED`, `WAITING_REQUESTER`, and `RESOLVED` intents. `CREATED`,
`ASSIGNED`, and `REQUESTER_COMMENTED` remain in-app only because there is no
operator LIFF destination. IT9D does not route operator messages to Dashboard
URLs or change the existing Dashboard Inbox actions.

`IT_TICKET_LINE` extends only `NotificationOutboxType` through the forward-only
`20260926100000_add_it_ticket_line` migration. Ticket mutations enqueue the
existing `IT_TICKET_IN_APP` row plus a LINE row for the approved requester
events in the same transaction. Both rows store the unchanged strict
`ITTicketNotificationPayloadV1`; no Ticket title, description, comment text,
attachment data, Department, assignee details, grants, or client-composed text
is persisted in the LINE payload.

The in-app event key remains
`it:ticket:<ticketId>:<source-kind>:<source-id>:user:<recipientUserId>:in-app`.
The distinct LINE event key ends in `:line`; the provider retry key is
`createLineRetryKey(eventKey)`. Duplicate-safe enqueueing preserves one row per
business source, recipient, and channel. The shared global processor retains
claim, retry/backoff, `FAILED`/`DEAD`, and final status ownership and delegates
IT semantics to the IT dispatcher.

IT strictly parses and source-validates both channel payloads. For LINE it
checks current requester ownership, current workforce eligibility, source
actor self-suppression, and the current `WAITING_REQUESTER` state/generation.
`OPERATOR_COMMENTED` and `RESOLVED` remain informational facts and are not
suppressed solely because the Ticket later advances. The Flex message contains
only fixed event wording, `Ticket IT #<id>`, and an action URL from
`buildITTicketLiffUrl(ticketId)`. The shared `sendAppLineNotification()` path
uses `LineAccountLink` and `LINE_APP_CHANNEL_ACCESS_TOKEN`; IT does not read
channel tokens directly. `UNLINKED` and `INELIGIBLE` results become
`SUPERSEDED`. Provider errors propagate to the shared at-least-once retry
lifecycle (three attempts, then `DEAD`); LINE's retry key does not guarantee
permanent deduplication or end-user acceptance.

The semantic parser now reports the channel-neutral error
`Invalid IT Ticket notification payload`; strict Zod validation and the
accepted payload shape are unchanged. The diagnostic correction is in commit
`d395cf8a5e2b681e760250686ec11b71c93086bb`. Directly affected tests passed
**3 files / 26 tests**. The final focused suite passed **7 files / 79 tests**
for IT event keys, enqueue policy, Flex composition, IT dispatch, unchanged
in-app dispatch, transaction boundary, and the global processor. The final
real-MySQL integration run passed **22 files / 154 tests** and found no pending
migrations; the IT9D migration was applied during implementation verification.
Coverage includes transaction rollback, create/comment replay, requester-only
row creation, stale waiting generations, and unchanged Dashboard Inbox
destinations. Final closure gates
`npx prisma validate`, `npm run architecture:check`, `npm run lint:strict`, and
`npm run typecheck` passed; architecture checked 1,269 source files. Prisma
generation (`npx prisma generate`) passed during implementation; it was not
rerun at closure because the Prisma schema did not change. No live LINE
Messaging API call or production delivery acceptance was performed; the IT
integration transport was mocked.
The repository full suite was not run. IT9E is OPEN / next phase and was not
started; smartphone or device acceptance has not been performed.

## 28. IT9E-A repository E2E and acceptance readiness

IT9E-A is **COMPLETE**. The repository audit traced LIFF Home entry through the
requester list, create, direct detail, conversation/reply, private attachment
read, return navigation, session recovery, requester authorization, canonical
Ticket links, and IT9D personal LINE destinations. Existing focused coverage
exercises those boundaries without adding a browser E2E framework. Home
visibility remains presentation-only; requester APIs enforce ownership.

The mobile/source review confirmed responsive width containment, Thai text
wrapping, mobile-sized form controls, existing safe-area shell behavior,
loading/error/empty/retry states, status semantics, active navigation, private
Blob URL handling, and reduced-motion alternatives. It found one P2
accessibility issue: create-form title and description character counters were
not associated with their fields. The counters now use `aria-describedby`, with
a focused RTL assertion. No other concrete runtime defect was identified.
Impeccable's mechanical detector reported no findings for the changed UI file.
This source audit does not prove real viewport rendering, contrast measurements,
LINE in-app behavior, native keyboard/picker behavior, or provider delivery.

Focused repository verification passed **15 files / 130 tests**, covering LIFF
Home/navigation, requester UI/API, safe session recovery without mutation
replay, authorization isolation, canonical links, and IT LINE composition and
dispatch. `architecture:check` passed for 1,269 source files; `lint:strict`,
`typecheck`, and one production `build` passed. The build generated all 99
static pages and included `/liff/it` and `/liff/it/[ticketId]`. MySQL integration
and the full repository suite were not run because IT9E-A changed no persisted
behavior and the focused selection covered the changed runtime path.

No Android/iPhone acceptance or live LINE provider call was performed. No Rich
Menu was applied, changed, or deleted. IT9E-B remains **NOT RUN / next human
acceptance step**; IT9E remains **IN PROGRESS**. IT10 remains **OPEN / deferred**.

## 29. IT9E-UX-P0 — Unified IT Workspace + creation evidence (UAT candidate / awaiting UAT feedback)

Runtime implementation commit: `b7ee30c63e20e8236de405c43c92dfda5932a2f4` (baseline `a9395f806e9bae56a455b81d1dfa3d52e0964443`).

The Dashboard now presents IT as one `บริการ IT` module at `/dashboard/it`, composed through the existing shared section shell/header/tabs. Its canonical `itTab` values are `my-tickets`, `queue`, and `analytics`; the visible tab projection uses requester OWN read/create, Ticket read ALL, and analytics read capabilities respectively. The workspace route accepts any actor with at least one usable surface. Tab visibility is presentation only: queue reads, comments, management actions, and analytics continue to use their existing server authorization. Normal Dashboard navigation has one IT entry. `/dashboard/it/queue` and `/dashboard/it/analytics` redirect to their unified tabs; the operator Ticket detail route remains available and its Back action returns to the queue tab.

Ticket creation accepts existing JSON requests without images and multipart requests with images, in both Dashboard and LIFF requester flows. Initial evidence reuses the established JPEG/PNG/WEBP validation, image decoding/normalization, private storage, protected download route, and authenticated Blob/Object URL display. Migration `20260926110000_it_ticket_creation_attachments` makes `ITTicketAttachment.commentId` nullable while Ticket and uploader remain required. A null comment ID represents creation evidence; existing non-null comment IDs retain comment attachment behavior. Requester and operator detail responses include safe initial attachment summaries; list rows remain lightweight. No fake comment or requester-comment notification is created.

For image-bearing create requests, the idempotency hash includes the canonical Ticket fields and ordered prepared image identity (original filename plus content SHA-256). Identical request/key replays the same Ticket without duplicate rows or files; changed text, type, or image identity conflicts. Validation and storage failures do not report success. MySQL integration verified transaction rollback and cleanup after attachment-row failure, no Ticket/file on invalid image, and no Ticket when storage fails. The existing bounded orphan cleanup remains unchanged. CREATED notification semantics and payload content are unchanged and contain no attachment data.

Historical POC checkpoint: at that time, the stored Ticket statuses and executable transition graph were unchanged, and the POC added no transition into `CLOSED` or `CANCELLED`. That prototype boundary is superseded by the now-locked lifecycle in Section 5. Assignee remains nullable; this lifecycle approval does not change assignment, category, LINE, Rich Menu, or authorization policy.

Focused repository verification passed **24 files / 232 tests**; after a test-fixture typing correction, the affected initial-image component test passed **1 file / 3 tests**. Focused real-MySQL verification passed **3 files / 38 tests** for attachment creation/replay/authorization/compensation, notifications, and the existing workflow; the migration was applied to the dedicated `employee_nhf_integration` database. `npx prisma generate`, `npx prisma validate`, `architecture:check` (1,278 source files), `lint:strict`, `typecheck`, `git diff --check`, and one `npm run build` passed; the build generated 99 static pages and included the Dashboard compatibility routes and LIFF Ticket pages. The repository-wide test suite was not run because the focused runtime and MySQL selections cover this POC's changed surfaces.

Status: **IT9E-A — COMPLETE; IT9E-UX-P0 — UAT candidate / awaiting UAT feedback; IT9E-UX-P1 — presentation polish complete; IT9E-B — PAUSED / NOT RUN; IT10 — OPEN / deferred.** No smartphone acceptance was started. Section 28 remains the historical IT9E-A boundary record; this section records the current POC state.

## 30. IT Ticket category bootstrap correction — COMPLETE

IT4 intentionally added no category seed. That historical phase decision left a normally migrated database with no selectable operator categories because `GET /api/it/operator/reference` returns only active `ITTicketCategory` rows. This later POC/UAT correction bootstraps the initial operational categories through the forward-only migration `20260927100000_bootstrap_it_ticket_categories`; it is not a rewrite of IT4 evidence.

The migration upserts by the stable category key, normalizes the key and Thai display name, marks each row active, and preserves an existing row's ID. It touches only `it_ticket_categories`; it does not delete unrelated categories or update Ticket category relationships. The canonical definitions are shared by development seed and focused tests:

| Key | Thai display name |
| --- | --- |
| `HARDWARE` | `อุปกรณ์คอมพิวเตอร์` |
| `SOFTWARE` | `โปรแกรม / ระบบงาน` |
| `NETWORK` | `เครือข่าย / อินเทอร์เน็ต` |
| `ACCOUNT_ACCESS` | `บัญชีผู้ใช้ / สิทธิ์การเข้าถึง` |
| `EMAIL` | `อีเมล / Microsoft 365` |
| `PRINTER_PERIPHERAL` | `เครื่องพิมพ์ / อุปกรณ์ต่อพ่วง` |
| `OTHER` | `อื่น ๆ` |

These provisional POC/UAT categories describe the IT work area and remain distinct from Ticket `type` (`INCIDENT`, `SERVICE_REQUEST`, `SUGGESTION`). The operator reference query still returns active categories with only `id`, `key`, and `name`; its existing name/id ordering supplies selector order. No category administration UI, category API, capability, or requester category selection was added. Category changes continue to require `it.ticket.manage / ALL`, use `expectedVersion`, preserve `CATEGORY_CHANGED` events, and allow clearing to `null`.

Verification: the real-MySQL runner applied the migration. Its first run reported 21/22 integration files and 158/159 tests passing; the one failure was the newly extended workflow test's fixture missing the existing `it.ticket.read / ALL` grant required by the reference query. After correcting only that fixture, the focused `ticket-workflow.integration.test.ts` passed 14/14. MySQL verification confirmed all seven canonical keys are unique and active, the operator reference returns the canonical rows, assignment/clear/inactive-category rejection still work, and category event/version behavior remains intact. Replaying the migration upsert against an inactive, renamed, case-variant `EMAIL` row restored its canonical values while preserving its ID; an unrelated test-created category remained unchanged after migration replay and `npm run db:seed`. The seed command completed successfully after migration. No Prisma model/schema change was made.

Status: **IT9E-UX-P0 — UAT candidate / awaiting UAT feedback; IT9E-UX-P1 — presentation polish complete; IT Ticket category bootstrap correction — COMPLETE after verification; IT9E-B — PAUSED / NOT RUN; IT10 — OPEN / deferred; IT11 — COMPLETE.**

## 31. IT11 — Audit Integration & Accountability (COMPLETE)

IT11 explicitly approves accountability records for successful state-changing
IT Ticket commands. `ITTicketEvent` and `ITTicketComment` remain the operational
Conversation and Activity sources; `AuditLog` remains separate security and
accountability evidence. IT11 itself required no persistence change. The later
priority contract adds typed Activity fields and continues using the existing
`TICKET_UPDATE` Audit action.

| Ticket command | Audit action | Entity | Recorded meaning |
| --- | --- | --- | --- |
| `createITTicket` | `TICKET_CREATE` | `ITTicket` | Persisted type, status, initial priority and untriaged state, requester, assignee, category, requester Department, and attachment count. |
| `triageITTicket` (assignee) | `TICKET_ASSIGN` | `ITTicket` | Persisted `assignedToUserId` before and after assignment, reassignment, or unassignment. |
| `transitionITTicketStatus` | `TICKET_STATUS_CHANGE` | `ITTicket` | Persisted status and `resolvedAt` before and after transition. |
| `triageITTicket` (category) | `TICKET_UPDATE` | `ITTicket` | Persisted `categoryId` before and after, with `metadata.change = CATEGORY`. |
| `triageITTicket` (priority) | `TICKET_UPDATE` | `ITTicket` | Priority and triage state before and after; actual priority changes include the operator reason. |
| `postITRequesterTicketComment` | `TICKET_COMMENT` | `ITTicket` | Comment ID, `REQUESTER` author side, and attachment count. |
| `postITOperatorTicketComment` | `TICKET_COMMENT` | `ITTicket` | Comment ID, `OPERATOR` author side, and attachment count. |

One triage writes one record for each field it changes. `claimITTicket` writes
`TICKET_ASSIGN`, and also `TICKET_STATUS_CHANGE` when it starts an `OPEN` Ticket.

Each append uses `appendAuditInTransaction(...)` from `@/modules/audit` in
the command's existing transaction. An Audit persistence failure rolls back
the corresponding Ticket mutation. Create and comment idempotency replays do
not append again; assignment/category no-ops preserve their existing response
and do not append. Repeated confirmed priority submissions also remain no-ops.
Details omit Ticket descriptions, comment bodies, image bytes, and private
storage keys; priority change reasons are retained for accountability. Trusted
request metadata is provided by the IT server adapter separately from
`ITAuthorizationContext`; actor user ID and channel continue to come from the
authorization context, and client IP uses `getTrustedClientIp(...)`.

The Audit Dashboard explicitly presents the five active Ticket actions and
the `ITTicket` entity label. `TICKET_DELETE` retains its historical enum value
without a current producer. Email Request retains its existing `EMAIL_REQUEST`
best-effort compatibility behavior. The former IT5A comment-Audit deferral is
historical phase evidence and is superseded by this explicit IT11 policy.

Verification (2026-09-27): focused actor/Audit/Email Request tests passed
24/24; focused Ticket route contract tests passed 63/63; real-MySQL IT
integration passed 22/22 files and 160/160 tests, including an Audit insert
failure trigger that proved Ticket/event/idempotency rollback; the full unit
suite passed 380/380 files with 3,688 tests passed and 1 skipped.
`npm run lint:strict`, `npm run typecheck`, and `npm run architecture:check`
also passed; the architecture check examined 1,283 repository source files.

## 32. IT12 — Notification Channel Completion (COMPLETE)

IT12 adds independent Email and NHFapp personal LINE delivery to the approved
IT Ticket facts. It preserves the existing event semantics, recipient policy,
Inbox `IT_TICKET` type and action routes, Audit transaction, Ticket history,
requester LIFF behavior, authorization, replay handling, and workflow.

| Event | Audience | Inbox | Email | Personal LINE |
| --- | --- | --- | --- | --- |
| `CREATED` | Configured operator audience | Yes | Yes | Yes |
| `ASSIGNED` | Newly assigned eligible operator | Yes | Yes | Yes |
| `OPERATOR_COMMENTED` | Requester | Yes | Yes | Yes |
| `REQUESTER_COMMENTED` | Current assignee, or operator queue while unassigned | Yes | Yes | Yes |
| `WAITING_REQUESTER` | Requester | Yes | Yes | Yes |
| `RESOLVED` | Requester | Yes | Yes | Yes |
| `CANCELLED` | Requester | Yes | Yes | Yes |
| `PRIORITY_ESCALATED` | Currently eligible P1 assignee; otherwise (P0, unassigned P1, or ineligible P1 assignee) the eligible operator queue | Yes | Yes | Yes |

Start, resume, reopening, and closure do not create new notification intents. A requester reply that resumes a waiting Ticket sends `REQUESTER_COMMENTED` once per channel, exactly like any other reply; the resume adds no intent of its own, and a pending `WAITING_REQUESTER` delivery is then superseded. A requester message that reopens a resolved Ticket is the same: `REQUESTER_COMMENTED` once per channel and nothing for the reopening. Closure, by IT or automatic, sends nothing; the `RESOLVED` notification already tells the requester how long they can answer. Requester-facing status notifications are limited to `WAITING_REQUESTER`, `RESOLVED`, and, since 2026-12-22, `CANCELLED`. Asking and waiting is one command and one notification: it enqueues `WAITING_REQUESTER` only, not a second `OPERATOR_COMMENTED`. A cancellation likewise enqueues `CANCELLED` only; its payload identifies the status event and never carries the reason; a pending waiting notification is revalidated against its source status generation before delivery. `PRIORITY_ESCALATED` is produced only for actual `P2/P3 → P1` or `P1/P2/P3 → P0` changes. Initial defaults, first confirmation, repeated values, and downgrades produce no escalation alert. P0 notifies the eligible operator queue; P1 notifies the assigned eligible operator, or the eligible queue when unassigned. The actor is excluded, and recipients are revalidated at dispatch. The payload contains the target priority and source event identity, never the change reason. See Section 33 for the remediated recipient, wakeup, and staleness contract.

The Ticket mutation transaction persists `IT_TICKET_IN_APP`,
`IT_TICKET_EMAIL`, and approved `IT_TICKET_LINE` intents with the source fact.
Event keys remain deterministic per source fact, Ticket, recipient, and channel,
using `:in-app`, `:email`, and `:line`. Existing semantic payload V1 remains
the source of truth and contains identifiers/context only.

One IT-owned applicability path validates the immutable event/comment source,
Ticket ownership, active workforce/operator authority, actor exclusion, current
assignment generation, and current `WAITING_REQUESTER` generation for all
channels. A stale assignee assignment or comment, stale waiting generation, or
ineligible recipient is `SUPERSEDED`. `RESOLVED` and `CANCELLED` retain occurred-fact
applicability and are not invalidated solely by a later status transition.

Email resolves the current active recipient account email from `User`; missing
or invalid address supersedes that Email row only. Email and LINE have independent
outbox rows, retries, and dead-letter transitions. Ticket content, comment bodies,
attachment data/storage keys, and authorization grant details are excluded from
Email and LINE content. SMTP Message-ID and LINE retry keys do not guarantee
exactly-once external delivery.

Requester Inbox and Email link to the canonical Dashboard Ticket route; requester
LINE uses the existing `/liff/it/<ticketId>` LIFF builder. Operator Inbox, Email,
and LINE link to the canonical operator Dashboard Ticket route. Operator LIFF is
not introduced, and LIFF remains requester-only.
The current proxy preserves a Ticket destination while refreshing an expired
session, but a user without valid access or refresh cookies is sent to `/login`
without `returnTo`; a fresh login may therefore land on Dashboard home instead
of the Ticket. IT12 leaves this existing authentication behavior unchanged.

Email Request parent `EMAIL_REQUEST` now resolves configured
`email.request.read / ALL` recipients once for Inbox plus per-user
`EMAIL_REQUEST_EMAIL` and `EMAIL_REQUEST_LINE` child intents. Email uses the
recipient's account email rather than `replyEmail`; LINE uses application
`userId` and `LineAccountLink`. The legacy Email Request IT team-user/broadcast
runtime path is retired. The requester acknowledgement is not added.

The forward-only migration adds `IT_TICKET_EMAIL`, `EMAIL_REQUEST_EMAIL`, and
`EMAIL_REQUEST_LINE` while preserving all historical outbox enum values.
Email Request and Ticket delivery failures happen after business commit; they do
not roll back Ticket state or duplicate Audit, Inbox, or another channel.

## 33. Priority escalation notification remediation (review 1206e61)

**Recipient policy.** Eligibility always means the existing IT operator
contract (`findITOperatorAudience`: active workforce plus configured
`it.ticket.read`, `it.ticket.comment`, and `it.ticket.manage` ALL). A non-null
`assignedToUserId` is never proof of current authority. P0 notifies every
eligible operator. P1 notifies the assignee only while that assignee is
eligible; when the Ticket is unassigned or its assignee is inactive, deleted,
or no longer holds the operator grants, it falls back to the eligible queue
(`OPERATOR_QUEUE`). The actor is always excluded and recipients are unique.
When the actor is the eligible P1 assignee, nobody else is alerted. When one
triage command both raises a Ticket to P1 and assigns it to someone new, that
assignee receives only the `ASSIGNED` notification. If no
recipient remains, the priority change, Activity, and Audit still commit, no
recipient is manufactured, and the server logs
`IT Ticket priority escalation has no eligible recipient` with only Ticket ID,
priority, and audience. Escalations are enqueued only while the Ticket is active
work (`OPEN`, `IN_PROGRESS`, `WAITING_REQUESTER`).

**Wakeup.** `triageITTicket` reports
`notificationIntentsEnqueued` from the transactional outbox insert count. The shared operator mutation adapter wakes
the existing processor through `after()` only when the committed result reports
new intents (or the status route's predicate matches). Rejected,
failed, or rolled-back commands throw before the wakeup point. No-op
confirmations, first triage, downgrades, escalations of non-active Tickets,
and escalations with no recipient do not wake the outbox. No worker is added;
the scheduled processor remains the fallback.

**Dispatch staleness.** Before Inbox, Email, or LINE delivery the shared
applicability path requires, inside one Serializable read transaction: the
source event belongs to the payload Ticket, is a `PRIORITY_CHANGED`
escalation whose target equals the payload priority, is still the latest
`PRIORITY_TRIAGED`/`PRIORITY_CHANGED` event ID for the Ticket (durable
generation, not a value comparison), the current priority still equals the
alerted priority, the Ticket is still active work, the recipient is still an
eligible operator other than the actor, and the current assignment would
select the same audience (and, for `ASSIGNEE`, the same user). Any failure is
`SUPERSEDED`; Ticket events, Audit rows, and historical priority values are
never modified. `RESOLVED`, `CLOSED`, and `CANCELLED` suppress pending
escalation alerts. A recipient who loses eligibility before dispatch is
superseded and the alert is not re-routed to another recipient.

**Residual race.** Inbox creation runs inside the validating transaction.
Email and LINE are validated in a transaction that commits before the external
provider call, so a priority, status, or grant change committed in that short
gap can still be followed by one send. The design preserves at-least-once
retry semantics and existing SMTP Message-ID / LINE retry keys; it does not
claim exactly-once or zero-staleness external delivery.

## 34. Operator queue pagination consistency (review 1206e61)

The queue order (`priority`, `createdAt`, `id`) and SQL filtering are
unchanged; for a static result set the keyset is deterministic and gap-free.
Priority is a mutable sort key, so the implementation adopts a bounded
reconcile-on-change approach rather than snapshot pagination:

- **Server:** `listITOperatorTickets` still rejects malformed cursors and
  cursors reused with different filters (`400`). The filter hash includes the
  normalized `search`, and `assigneeUserId: "me"` is resolved to the actor's ID
  before hashing. After the read ALL check it
  re-reads only the cursor anchor's `priority` and `createdAt`; if the anchor
  no longer holds the sort position the cursor encoded, or no longer exists,
  it returns `409` with `code: "QUEUE_CURSOR_STALE"` instead of continuing.
- **Client:** a stale outcome reloads the queue from the first page and shows
  an info notice. Appended pages are merged by Ticket ID: a Ticket that moved
  behind the cursor and reappears replaces its earlier copy (newer server data,
  new position), never duplicating a row, and a warning notice offers
  `โหลดคิวใหม่`. Filter changes and manual reloads reset pagination; a
  load-more response that resolves after a reload or filter change, or for a
  superseded cursor, is discarded.

**Remaining semantics (honest limitation).** This is not snapshot
consistency. A non-anchor row that changes after its page loaded, a row
escalated ahead of an unchanged anchor, a newly created Ticket, or a Ticket
re-entering the filtered status set can be missed by a continuation until the
operator reloads; a row moving behind the cursor is shown once at its newer
position. No queue-wide revision, Redis, or unbounded query is introduced.
Requester Ticket pagination is unchanged.

## 35. Resolved Tickets awaiting closure (review 1206e61)

`RESOLVED` can still be closed or reopened, by IT, by the requester, or by the
automatic closure (Section 5), so it must not disappear, yet it is not active work
and must not compete with active P0/P1 items. Since the 2026-12-22 redesign the
queue offers six views by next step. Status groups are defined in
`IT_OPERATOR_QUEUE_STATUS_GROUPS` (contracts) from the domain lists
`IT_TICKET_ACTIVE_WORK_STATUSES` and `IT_TICKET_ACTIONABLE_STATUSES`; the views
themselves are data in `operator-queue-views.ts`:

| View | Filters | Statuses | Count |
| --- | --- | --- | --- |
| รอรับงาน | `ACTIONABLE` + `UNASSIGNED` | `OPEN`, `IN_PROGRESS` | `unclaimed` |
| งานของฉัน | `ACTIONABLE` + assignee `me` | `OPEN`, `IN_PROGRESS` | `mine` |
| รอผู้แจ้ง | `WAITING_REQUESTER` | `WAITING_REQUESTER` | `waitingRequester` |
| รอปิดงาน | `RESOLVED` | `RESOLVED` | `awaitingClosure` |
| งานที่เปิดอยู่ทั้งหมด (default) | `ACTIVE` | `OPEN`, `IN_PROGRESS`, `WAITING_REQUESTER` | `active` |
| ประวัติ | `HISTORY` | `CLOSED`, `CANCELLED` | none |

`assigneeUserId: "me"` is resolved on the server to the authenticated actor; it
narrows the query and grants nothing. Selecting a view sets its status and
assignment, keeps the search and the other filters, resets pagination, and binds
new cursors to the new filter set. `ALL`, exact statuses and `ASSIGNED` /
`UNASSIGNED` remain valid; a combination outside the table selects no view. The
filters live in the workspace URL. See
[it-queue-redesign.md](../engineering/it-queue-redesign.md). Rows link to the existing operator
detail page, where the unchanged workflow offers `ปิดงาน` and
`เปิดงานอีกครั้ง`. The state machine, priority ordering, requester UX, and LIFF
are unchanged by the views; automatic closure came later (Section 5).

Every queue response carries `viewCounts` (`unclaimed`, `mine`,
`waitingRequester`, `awaitingClosure`, `active`), computed in the same read
transaction after the read ALL check with one `groupBy` on the four non-terminal
statuses and two counts, deliberately independent of the request's filters. Each
equals its view with no additional filters; with a search or extra filters the
view can show fewer rows, so the UI then reports the loaded number instead. The
view selection is presentation only and grants nothing.


## 36. IT Ticket Analytics Dashboard enhancement

Branch `feat/it-ticket-analytics-dashboard`. The `บริการ IT → รายงาน` tab keeps the
existing `GET /api/it/analytics` endpoint and section 10 metric definitions; this
enhancement adds the fields and filters recorded in section 10 and redesigns the
presentation. No schema change, migration, index, export, scheduled job,
materialized view, or new authorization capability was added.

**Report layout.** Report filters, refresh and Bangkok boundaries precede the period overview. The overview shows new and resolved Ticket counts with neutral comparisons, then closed, cancelled and reopened counts. Created/resolved trends, top categories, department volume and Ticket type distribution follow. The current-state section contains backlog KPIs, active status and priority, attention items, aging and workload. Additional breakdowns cover all-status status and priority and backlog category. Below `sm` the category chart is replaced by the ranked list. The department panel retains every row and the workload panel shows eight assignee rows plus an explicit remainder.

**URL state.** The workspace owns report filters as `reportPeriod`,
`reportType`, and `reportCategory` (defaults omitted; invalid values fall back to
defaults) and passes them to the dashboard, which stays router-agnostic. The
operator queue reads a namespaced, validated URL contract
(`queueStatus`, `queueType`, `queuePriority`, `queueTriage`, `queueCategory`,
`queueAssignment`, `queueAssignee`) that maps one-to-one onto the existing queue
API filters, defined in `presentation/dashboard/operator-queue-url.ts`; the
workspace remounts the queue when those URL filters change. Filters applied
inside the queue afterwards stay local, as before, and are not written back to
the URL.

**Historical category drill-down.** Selecting a real category bar or its ranked-list
button updates the Analytics category filter. Reporting period and Ticket type
stay selected; null category identity maps to canonical `uncategorized`, while
null filter still means all categories. The workspace pushes canonical report
URL state, so browser back/forward restores the filters and reloads only the
aggregate analytics endpoint. The existing category selector clears/changes the
category; the existing reset clears all report filters. Keyboard buttons and
mobile touch targets are available without Ticket read access.

**Current-backlog authorization.** P0, P1, current priority, unassigned and
untriaged links render only when server-derived `canReadAllTickets` is true.
They open the `ACTIVE` queue with current type/category scope. The queue API
independently enforces `it.ticket.read / ALL`; Analytics permission implies no
Ticket access. Aged backlog has no queue link because the queue has no age
filter. No Ticket API contract, workflow or priority-management rule changed.

**Measured query optimization.** Aging now uses one parameterized conditional
aggregate in the existing RepeatableRead transaction, reusing the domain's
captured-instant boundary ranges. It scans the status/createdAt covering index
for the current backlog and returns at most five groups. Missing groups become
zero; the youngest group includes future timestamps. No schema, index, isolation
or timeout change was needed. At 10,000/50,000 synthetic Tickets (1% active),
query count falls 31 → 27 (empty scope 28 → 24), and final report hashes equal
the baseline for all sixteen dataset/filter combinations. Category grouping
uses the existing createdAt range at these volumes, rather than the full index
scan observed on the tiny review fixture. Event-history scanning and
period-bounded timestamp projections remain growth risks. Local serial p50
improves modestly; 90D p95 worsens, so this does not establish production
capacity. See [methodology, metrics and EXPLAIN evidence](../verification/it-analytics-performance/README.md).

**Known limitations.** Category and priority groupings use current values, so
reclassification moves historical Tickets. Backlog age is time since creation,
not time in any status, and not an SLA. Type/category filters use the Ticket's
current type/category for resolution events as well.

**Prior verification at reviewed HEAD `2278be0c` (2026-11-07).** `npm run typecheck`, `npm run lint:strict`, and
`npm run architecture:check` (1,460 source files) passed. Focused real-MySQL
integration (`ticket-analytics` + `ticket-workflow`) passed 2 files / 27 tests.
`modules/it` plus `__tests__/components/dashboard` passed 72 files / 698 tests
(1 skipped). `npm run test:it-analytics-dashboard:browser` (real Chrome via
`puppeteer-core`, supplied through `PUPPETEER_MODULE` because `puppeteer` is not
a repository dependency) passed 32 cases at 320/390/768/1280px in light and dark
themes. One `npm run test` full-suite run was stopped by the host for low memory
before reporting results and was not rerun; `npm run build` was not run for the
same reason. Both remain to be confirmed before merge.

## 37. Analytics correction release verification (2026-11-07)

The three correction commits preserve section 10 definitions, the existing
dashboard design and the independent analytics/operator authorization boundary.
The current verification record, commands, exit statuses, browser isolation
limitations and merge recommendation are maintained in
[analytics merge readiness](../verification/it-analytics-merge-readiness.md).
