# Query performance

This document says why the slow queries have their current shape, and which ideas were measured and rejected. Read it before you change one of these queries or add an index for it.

All numbers come from synthetic data on a disposable MySQL 8.0 server. They compare two versions on the same machine. They are not production latency, and no test had a realistic number of concurrent users.

## Routine work items with a date or status filter

**File:** `modules/routine/application/queries.ts`

**What was slow:** the server loaded every permitted task and all of its occurrences, then filtered and paged them in Node. With 25,000 occurrences, one page took about 2,600 ms at p95 and the process used 1.5 GB.

**What it does now:** MySQL selects the page. The task filter uses `some` on `dueDate` for the requested range. When the range starts after today, it also uses `none` for selectable dates before the range. Only the occurrences of the page are then loaded. The same case takes about 53 ms and uses existing indexes.

Keep these rules:

- The `none` condition is necessary. Without it, a task whose next date is earlier than the range appears in the wrong list.
- The count, the page and its occurrences run in one `RepeatableRead` transaction, so the total and the rows agree. This adds about 1 ms when the result is empty.
- An authorized focused occurrence is checked before the date filter. It may be in the past.

**Rejected:** replacing the filter-and-sort that selects one occurrence per task with a single minimum pass. It saved about 0.006 ms for a normal page.

## Routine scheduler

**Files:** `modules/routine/application/generation.ts`, `modules/routine/domain/schedule.ts`

**What was slow:** each recurring task runs in its own Serializable transaction, also when nothing changes. With 250 tasks, a run without changes took about 1,270 ms at p95.

**What it does now:** three pieces of repeated work are gone, and the same run takes about 910 ms.

- Occurrence assignees are read only when `previousAssignees` is supplied, that is, when the task template changed.
- The delete of stale periods is skipped when the range already read covers the delete range and every period key in it is valid. The Serializable range read locks the gaps, so another writer cannot add a stale row in between. In every other case, the delete runs.
- One `Intl.DateTimeFormat` instance is reused for Bangkok dates.

Without the delete, two schedulers that run at the same time no longer deadlocked in the test. Two schedulers that create or edit the same rows can still deadlock, and the transaction retries.

**Rejected or postponed:**

- Do not skip a task because its version matches. An equal version does not prove that the stored dates match.
- Do not shorten the reminder read window. Long reminder rules and late catch-up depend on it.
- Batches of several tasks per transaction, or tasks in parallel, make locks wider and compete with edits. Measure production contention first.

**Remaining limit:** the cost still grows with the number of recurring tasks, about 3.6 s for 1,000 tasks.

## Stock analytics inventory snapshot

**File:** `modules/stock/infrastructure/reports/analytics-query.ts`

**What was slow:** each batch of 500 variants scanned the item table again and loaded names and attributes for every variant. With 16,000 active variants, the dashboard took about 3,400 ms at p95.

**What it does now:** one raw query per batch reads variants in primary-key order and adds up the pending reservations of that batch. Names and attributes are loaded only for the 20 alerts that are shown. The same case takes about 560 ms.

Keep these rules:

- `STRAIGHT_JOIN` keeps the variant table first, so MySQL can stop after 500 rows.
- The reservations are summed in their own CTE before the join. A direct join would count a reservation more than once.
- Availability, stock health and alert order stay in the domain functions, not in SQL.
- Everything runs in one `RepeatableRead` transaction. The check for a pending line without a variant runs first.

**Rejected:**

- Loading labels later, without a change to the scan: about 1,500 ms.
- The ordered scan with a separate Prisma `groupBy` for reservations: about 670 ms, with one more statement for each batch.
- Computing the whole snapshot in SQL. It would repeat the domain rules, exact unit matching and alert order in a second place.

## Stock search and request lists

No change was made. The measurements explain why:

- Item search is a substring search in names, item SKUs and variant SKUs. It scans all items: about 90 ms for 10,000 items. An exact or prefix SKU search is fast, but it **loses results** that people expect, so it cannot replace the substring search.
- A numeric request search also matches the project code and other text. It scans all requests: about 330 ms for 50,000 requests.
- Indexes on `(requestedBy, createdAt, id)`, `(status, createdAt, id)` and `(status, reviewedAt, id)` made page 200 of a list about six times faster. Together they made the secondary indexes of the table 45% larger. People rarely open such deep pages, so the indexes were not added. If deep lists become common, test one index at a time.

## IT analytics

**File:** `modules/it/infrastructure/persistence/ticket-analytics-repository.ts`

**Backlog age:** one query with conditional counts replaced five count queries. It uses the `(status, createdAt, id)` index and reads only open Tickets.

**Category report:** it uses the `(createdAt, id)` index and reads only the Tickets of the period. A category-first index was not needed.

**Resolved Tickets in a period:** the query groups by Ticket and takes the earliest `RESOLVED` event in the period. For a wide report, MySQL reads every Ticket event through `(ticketId, occurredAt, id)`. With 50,000 Tickets and 154,000 events, a 30-day report took about 310 ms at p95. This cost grows with the full history.

**Index decision (postponed, not rejected):** `(kind, toStatus, occurredAt, ticketId)` reduced the rows read in that report from 154,471 to 1,165, and the time to about 160 ms. It made the secondary indexes about 34% larger. It was not added, because the production write load and the number of wide reports are not known. Before you add it, measure on storage like production, check metadata locks while transactions are open, and prepare a forward migration that removes it.

- A shorter index without `kind` gave no saving in space and needs extra record reads.
- A forced join order made narrow reports about 60 times more expensive in rows read. Let MySQL select the plan.
- Do not remove `(ticketId, occurredAt, id)`. The Ticket history and the foreign key use it.

## Not measured

These paths can become slow when data grows. Nobody has measured them:

- Routine summary and Routine export read all candidate occurrences of the selected tasks.
- IT Ticket history sorts all matching closed and cancelled Tickets by update time without an index.
- Audit search uses substrings across relations, counts all matches and uses offset pages.
- Leave approval tabs run up to nine queries for one page.
- Employee search uses substrings, and employee statistics run six counts.
- Leave reports filter by overlapping dates without a specific index. The row limit in `lib/ssot/exports.ts` keeps the result bounded.

## Measure again

The runner starts a disposable MySQL server and removes it afterwards. It needs Docker:

```bash
npm run test:integration:mysql -- --profile-routine
npm run test:integration:mysql -- --profile-scheduler
npm run test:integration:mysql -- --profile-stock-analytics
npm run test:integration:mysql -- --profile-it-resolution
```

Compare the complete response of both versions, not only the time. Never run a profiler against the application database.
