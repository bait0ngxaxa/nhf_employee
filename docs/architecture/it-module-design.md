# IT module

`modules/it` owns two separate things: IT support Tickets and the Email Request form for new employees. This document gives the rules and reasons that the code alone does not make obvious. The code wins over this document.

Related: [authorization](authorization.md), [notifications](../integrations/notifications.md), [runtime safety](runtime-hardening.md), [operator queue design](../engineering/it-queue-redesign.md) for the reasons behind the queue and the detail screen.

## Terms

| Term | Meaning |
| --- | --- |
| Ticket | One requester's support work item with a lifecycle and a conversation. It is not an ITIL Problem |
| `INCIDENT` | Something is broken, unavailable or wrong |
| `SERVICE_REQUEST` | Someone asks IT to do, provide or configure something |
| `SUGGESTION` | An improvement idea |
| Requester | The User who created the Ticket. Never changes |
| Assignee | At most one User who is responsible now. Empty means unassigned |
| Operator | Active workforce with configured `it.ticket.read`, `it.ticket.comment` and `it.ticket.manage`, all with scope `ALL` |
| Email Request | A structured request for a new employee's email account and access. It is not a Ticket |

A Department is reporting data and a Team is a source of permission. Neither decides who owns or may handle a Ticket.

## Ownership

`modules/it` owns Ticket and Email Request data, workflow, validation, history, attachments, analytics, notification meaning and the screens. Other parts stay with their owners:

- `app/api/it`, `app/api/line/it` and `app/api/email-request`: HTTP and session handling.
- `modules/notification`: the Inbox. `lib/services/outbox`: claiming, retry and dead-letter.
- `modules/employee`: workforce state, names and the Department snapshot. `modules/authorization`: grants.
- `lib/line` and `lib/email`: sending.

Server code imports `@/modules/it`. Client code imports `@/modules/it/client`.

## Ticket data

- Tickets, comments and events are never deleted in normal operation. Relations use restricted delete, so removing a User cannot remove history.
- The requester's Department ID and name are copied when the Ticket is created. Reports use the copied name, so a later rename or transfer does not change history.
- Person names in the conversation and activity are the current names. They are not copied.
- `version` increases once per command. Operator commands send the version they saw and get `409` when it is old.
- Categories are reference data in `it_ticket_categories`. The starting set is in `shared/it-ticket-category-seeds.ts`. There is no screen to manage them. An inactive category stays visible on old Tickets and cannot be chosen again.

## Workflow

The transition table is `modules/it/domain/ticket-workflow.ts`. Do not write a second table in a screen or a test.

| Status | Meaning |
| --- | --- |
| `OPEN` | In the queue. Nobody has started |
| `IN_PROGRESS` | IT is working on it |
| `WAITING_REQUESTER` | IT asked a question and waits for the answer |
| `RESOLVED` | IT thinks it is fixed. It can still be reopened |
| `CLOSED` | Finished. Final |
| `CANCELLED` | Stopped without a fix. Final, and different from resolved |

Only an operator command changes the status, with three exceptions that are server rules and not requester permissions: resume, reopen and automatic closure. A requester can never send a status.

### Operator commands

- **Claim** assigns an active Ticket that needs an assignee to the caller and starts it when it is `OPEN`, in one step. It never takes a Ticket from a person who can still work on it.
- **Triage** saves priority, category and assignee together. A field that is not sent stays unchanged.
- **Ask and wait** posts a question and moves the Ticket to `WAITING_REQUESTER`. It is part of the comment command, because waiting without a question makes no sense. The status command refuses this target.
- **Cancel** needs a message to the requester. It is stored as an ordinary operator comment.
- An assignee must be an operator at that moment. Default permissions do not count, and neither does the analytics permission. If the assignee later loses the permission, the Ticket keeps the name until IT changes it, but active work then needs an assignee again: it is in the unclaimed queue and anyone eligible can claim it. This is calculated on every read, so the Ticket returns to the same person with the permission. See [the queue document](../engineering/it-queue-redesign.md#ผู้รับผิดชอบที่ดูแลงานต่อไม่ได้แล้ว).
- A closed or cancelled Ticket cannot be assigned or reprioritised. Its category can still be corrected, so that reports are right.

### Resume

When a requester comments on their own `WAITING_REQUESTER` Ticket, the Ticket returns to `IN_PROGRESS` in the same transaction. The assignee stays the same.

- The status read inside the transaction decides. If an operator resumed first, the reply is only a comment. If an operator cancelled first, the reply is refused.
- An operator's comment never changes the status by itself, even when that operator is also the requester.
- Tickets answered before this rule existed can still be in `WAITING_REQUESTER`. An operator resumes them by hand.

### Reopen

The requester of a `RESOLVED` Ticket can reopen it with a message (`reopen: true` on the comment endpoint). The message, the move to `IN_PROGRESS`, the cleared `resolvedAt`, the event and the audit entries commit together.

- It must be an explicit choice. An ordinary message on a resolved Ticket is refused, because "thank you" must not reopen work.
- If the Ticket is no longer resolved, nothing is stored and the answer is `409`.
- It is possible until the Ticket is really closed, even after the seven days.

Ask-and-wait and reopen take no client version. A repeated request with the same idempotency key must return the stored result, and a version would make it fail. The current status protects them instead.

### Automatic closure

A Ticket that stays `RESOLVED` for `IT_TICKET_AUTO_CLOSE_DAYS` is closed by the system.

- An external cron job calls `POST /api/cron/it-ticket-auto-close`. The application has no scheduler of its own.
- One run is limited. Each Ticket has its own transaction and is read again, so a reopen that commits first wins. One failure does not stop the others.
- The period counts from `resolvedAt`, so a Ticket that is resolved again gets a new period.
- The period is one constant and not a setting, because the job, the screens and the notification all promise the same time.
- The event has no actor (`actorUserId` is null) and the audit entry has no user. Null means the system, and only this job writes it. Do not record it under the assignee or an invented account.

## Priority

Priority is separate from type, category and status. Only operators see and change it.

| Priority | Meaning |
| --- | --- |
| `P0` | Organization-wide critical outage or active security incident |
| `P1` | An important service is disrupted or many people are affected |
| `P2` | An ordinary incident with limited effect |
| `P3` | A small request, a suggestion or non-urgent work |

- The server chooses the first priority from the type. The requester is not asked about urgency and does not see the priority.
- A new Ticket is untriaged until an operator confirms or changes the priority. The first confirmation is recorded and never overwritten.
- An actual change needs a reason. Confirming the same value again does nothing.

There is no service-level agreement. The age of a Ticket is information and not a deadline.

## Conversation, activity and audit

Three separate records. Do not merge them or use one in place of another:

| Record | Content | Who reads it |
| --- | --- | --- |
| `ITTicketComment` | What people wrote | Requester and operators |
| `ITTicketEvent` | What changed in the work | Requester and operators, but priority events only for operators |
| `AuditLog` | Who did what, for accountability | Audit readers only |

- The change, its events and its audit entries commit in one transaction. If the audit entry fails, the change fails.
- One command can record several facts. Each changed fact has its own event and audit entry, and an unchanged fact writes nothing.
- Comments cannot be edited or deleted. There are no internal notes: the requester sees every message.
- Comments are accepted while the Ticket is `OPEN`, `IN_PROGRESS` or `WAITING_REQUESTER`. The reopen message is the only exception.
- `firstRespondedAt` is set once by the first operator comment. An assignment or a status change does not set it.
- Audit entries record that a comment was written, but never its text, the Ticket description or a storage key.
- Conversation and activity have separate cursors. A cursor belongs to one Ticket.
- Activity sends which side moved the Ticket (requester, operator or system), not user IDs. An operator who resumes or reopens a Ticket that they requested themselves appears as the requester. This is accepted.

## Creating and retrying

Creating a Ticket and posting a comment need an `Idempotency-Key`. The key belongs to one user. The same key with the same content returns the first result. The same key with different content is a conflict. Image content and names are part of the comparison.

The screens lock an attempt whose result is unknown and send it again with the same key and content. The server answers `401`, `403` and `429` before it looks at the key. On a first attempt they mean that nothing was saved. On a retry they say nothing about the first attempt, so it stays locked. This rule is in `lib/client/unconfirmed-submission.ts`, for the conversation and the form for a new Ticket, both on the Dashboard and in LIFF, and for the new employee form. The Stock cart uses the same file.

An attempt keeps everything it sent, including whether the message reopens the Ticket, so a retry never reads the form again. How a person leaves an unknown result differs:

- **Dashboard conversation and new employee form:** the navigation guard holds the page. After `401` or `403` the person can accept the risk and leave.
- **LIFF conversation:** there is no navigation guard. The notice and the retry stay while the Ticket refreshes, when it is closed and when it can no longer be read.
- **New Ticket:** every exit of the form asks first. Leaving forgets the attempt and loads page 1 of the list, where the Ticket may already be.

The hash must stay stable across releases, because a retry can arrive after a deployment. New optional flags are added to the hash only when they are true.

## Permissions

| Capability | Default for active workforce | Grants |
| --- | --- | --- |
| `it.ticket.read`, `it.ticket.create`, `it.ticket.comment` | Own Tickets | Read and comment can be widened to `ALL` |
| `it.ticket.manage`, `it.analytics.read` | None | `ALL` only |
| `email.request.read`, `email.request.create`, `email.request.update` | None | Explicit grant only |

- The requester endpoints always filter by the requester, even for a person who has scope `ALL`. An operator who also reports a problem uses the same endpoints as everybody else.
- A Ticket that belongs to someone else and a Ticket that does not exist give the same `404`.
- Operator replies need read and comment `ALL`. Workflow commands need manage `ALL`. Ask-and-wait and cancel need all three. None of them includes another.
- Being the assignee gives no permission.
- **LIFF is for requesters only.** Read, create and comment are always reduced to own Tickets there, whatever the person has been granted. Manage and analytics do not exist in LIFF.
- The system has no IT capability. The closure job is authenticated by a shared secret and is not a user.
- The current workforce state and permission are read again inside each transaction.

## Attachments

Images can be attached to a new Ticket or to a comment. The accepted types and limits are the `IT_TICKET_ATTACHMENT_*` constants in `modules/it/contracts.ts`.

- Each image is decoded, turned upright, resized and stored as WebP. Only the converted file is kept. Other file types are refused.
- Files are private, under `.uploads/private/it/<ticketId>/`. There is no public URL. Do not use the public Stock upload path.
- A row without a comment ID is evidence from the creation of the Ticket. Attachments cannot be replaced or deleted.
- Downloading needs current read permission for that Ticket. Permission to comment or manage is not enough.
- Database and disk cannot commit together. Files are removed when the transaction fails, and a scheduled cleanup removes files that no row uses once they are older than a safety window. See [storage and attachments](../operations/storage-and-attachments.md).

## Notifications

Events, recipients and wording are in `modules/it/domain/ticket-notification.ts` and `ticket-notification-content.ts`. Every event goes to the Inbox, email and personal LINE as separate outbox rows, so one channel can fail without the others. Rows are written in the same transaction as the change.

- The person who caused the event is never notified.
- One command sends one notification. Ask-and-wait sends the waiting event, not also a comment event. Cancel sends only the cancellation. A reply that resumes or reopens sends only the comment event.
- Starting, resuming, reopening and closing send nothing of their own. The resolved notification already says how long the requester can answer.
- A requester's comment, reply or reopen goes to the assignee when that person is still an operator, otherwise to every operator. `modules/it/domain/ticket-assignee.ts` holds this rule, and the `P1` alert uses it too.
- A priority alert is sent only for a real rise to `P0` or `P1` on active work. `P0` goes to every operator. `P1` goes to the assignee when that person is still an operator, otherwise to every operator. A person who becomes the assignee in the same command gets only the assignment notification.
- If there is no recipient, the change still commits and the server logs a warning.
- Ticket payloads hold only identifiers, the event name and the priority. Titles, descriptions, messages, change reasons and personal data are never copied into a payload, an email or a LINE message.

Before sending, the current state is checked again. A notification becomes `SUPERSEDED` when the recipient lost eligibility, the Ticket was reassigned, an eligible operator took a Ticket that the whole queue was told about, the wait has ended, or the priority changed again. The check compares the event ID and not only the value, so an old "waiting" message is not sent during a second wait. Resolved and cancelled are facts and stay valid. An alert is never sent to a different person instead.

Email and LINE are sent after the check has committed, so a change in that short gap can still be followed by one message.

Links: the requester's LINE message opens LIFF, and the requester's Inbox and email open the Dashboard. All operator links open the Dashboard, because operators have no LIFF screen. A person without any session is sent to sign-in and does not return to the Ticket automatically.

## Operator queue

- The order is priority, then oldest first, then ID. The history (`HISTORY`, `CLOSED`, `CANCELLED`) lists the last updated Ticket first, then the higher ID. Filtering and search run in SQL.
- Each order has its own cursor. A cursor of the other order is refused.
- The view "mine" is resolved on the server. A view, a filter or a cursor narrows the result and grants nothing.
- Priority and the update time can change while someone reads the queue. If the Ticket that a cursor points to has moved, the server answers `409` with `QUEUE_CURSOR_STALE` and the client starts again from the first page.
- This is not a snapshot. Other Tickets that move between pages can be missed until the queue is reloaded.
- The numbers on the views ignore the active filters on purpose.

## Analytics

Code: `modules/it/application/analytics.ts` and `ticket-analytics-repository.ts`. The page needs `it.analytics.read` with `ALL`. This permission gives totals only and does not include reading Tickets. The response has no Ticket IDs, titles, messages or requester names.

Everything is read in one `REPEATABLE READ` transaction, so all numbers on the page describe the same moment.

### Time

Days follow Asia/Bangkok. A period of N days starts at midnight N−1 days ago and ends now. The comparison period ends where the current one starts and has the same elapsed length, so both contain a partial day.

### Definitions

| Metric | Definition |
| --- | --- |
| Current backlog | Tickets that are now `OPEN`, `IN_PROGRESS` or `WAITING_REQUESTER` |
| New | Created in the period |
| Resolved, closed, cancelled, reopened | Tickets with at least one matching status event in the period. A Ticket counts once per metric and can be in several |
| Resolved on a day (trend) | The first resolution of each Ticket in the period |
| By status, by priority (all) | All Tickets by their current value |
| High-priority backlog | Backlog with current priority `P0` or `P1` |
| Untriaged backlog | Backlog where no operator has confirmed the priority |
| Backlog age | Full 24-hour periods since creation. It is not the time spent in one status |
| Aged backlog | Backlog that is at least `IT_ANALYTICS_AGED_BACKLOG_MIN_DAYS` old |
| By department | New Tickets by the department name copied at creation |
| Most reported categories | New Tickets by their current category |

- The period limits only the metrics that say "in the period". Backlog, priority, age and workload always describe now.
- The type and category filters apply to every metric and use the current value. Reclassifying a Ticket therefore moves its history to the new category.
- People and categories are grouped by ID and never by name. Equal names get a suffix.
- Do not calculate a first response or a waiting time from `updatedAt`.

Not available: time spent waiting, business hours, service levels, status at a past date, custom periods and export. They need a reporting policy first. Resolution events are read from the whole event table, so the cost grows with history.

## Email Request

An Email Request describes a new employee: names, contact, position, department as free text, and the access they need. The signed-in requester is a different person. It has no status, assignee or conversation. Do not convert it to a Ticket: that would lose its structure and change its rules and history.

Creating one is idempotent and commits the request, its idempotency row and one outbox row together. The creation audit entry is best effort.

### Access requirements

Two independent decisions: document system and shared drives.

| Value | Meaning |
| --- | --- |
| `UNDECIDED` | Not decided yet. The default for a new request |
| `NOT_REQUIRED` | Decided: not needed |
| `REQUIRED` | Decided: needed. Shared drives must then name at least one drive |

Drives are allowed only with `REQUIRED`. A contradiction is refused, not corrected.

Older rows can have an empty decision in the database. `readStoredAccessRequirements` is the only place that interprets it, from the old fields: a document flag or a drive list that was set means `REQUIRED`, otherwise `NOT_REQUIRED`. Never turn an empty decision into `UNDECIDED`: the old form had already answered the question. `needsDocumentSystem` is kept as a mirror for old code and is not a source.

### Changing access

- `PATCH /api/email-request/:id/access-requirements` accepts only the access fields and `expectedAccessVersion`.
- It needs `email.request.update`. `OWN` means the original requester. Read or create permission does not include it.
- An old version gives `409`, even if the sent values equal the current ones. The person must look at the current state first.
- Saving the same values with the current version changes nothing and notifies nobody.
- A real change raises the version once and commits the change, a history row in `EmailRequestAccessChange`, an audit entry and one outbox row together.
- The history row exists because audit entries are deleted after their retention period. It is never updated or deleted by the application.

### Recipients

Notifications go to active users with a configured `email.request.read` grant of scope `ALL`. One parent outbox row creates the Inbox entries and one email row and one LINE row for each recipient. Recipients are checked again before sending. The email goes to the recipient's account address, not to the reply address in the form. The update notification contains no personal data of the new employee.

## Historical values

`NotificationType`, `NotificationOutboxType` and `AuditAction` still contain `TICKET_*` and `NEW_COMMENT` values from an earlier ticket system whose tables were dropped.

- Old Inbox and audit rows still use them, so the screens must keep showing them. Do not remove or rename them.
- The old outbox types are not sent any more. Do not add them to the dispatcher.
- Current Ticket audit entries reuse the `TICKET_*` actions with the entity type `ITTicket`. `TICKET_DELETE` has no producer.

## Not in scope

ITIL problem and change management, assets, service levels, approvals, external customers, tickets from email, automatic routing or escalation, knowledge base, operator work in LIFF, and converting an Email Request to a Ticket.
