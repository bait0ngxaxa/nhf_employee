# Organizational announcement ticker

`modules/announcements` owns one organizational plain-text announcement for
authenticated Dashboard employees. There is no Team/Department filter, LIFF
entry, public read, scheduling, delivery channel or acknowledgement workflow.

## Boundary and authorization

- Server entry: `@/modules/announcements`; client entry:
  `@/modules/announcements/client`. Validation and DTOs live in the module's
  browser-safe domain contract. Prisma access lives only in its infrastructure.
- `GET /api/announcements` requires `requireApiSession` and projects only
  published content. Management `GET` and `POST /api/announcements/manage`
  require `requireAdminSession`. Existing active web-session/workforce checks
  reject missing, revoked or ineligible sessions. API responses use no-store.
- POST uses the existing trusted-origin/AJAX mutation wrapper, bounded UTF-8
  JSON reader (8 KiB), and process-local IP/principal mutation rate limiter.
  Trusted requests return 401 without a session and 403 for non-ADMIN users;
  requests failing CSRF checks return 403 before session resolution.
- The service repeats the ADMIN check; persistence locks and re-reads the
  actor's current active/non-deleted account and role inside the transaction.
  The generic Authorization Resolver and business grants are unchanged.

## Lifecycle and consistency

The migration seeds a single unpublished `Announcement` row with id 1 and
version 0. A database CHECK fixes the id to 1, the primary key prevents a
second slot, and another CHECK forbids empty published content. No create or
delete operation is exposed. Author/updater foreign keys use SET NULL so
account deletion cannot remove the announcement or its text. Audit retains
the actor email as well as the user reference.

`save` stores an unpublished draft, `publish` saves and publishes, and
`unpublish` retains the text while hiding it and rejects already unpublished
content without writing or auditing. Saving a draft also hides any
previously published text; the form explains this explicitly. This is one
editable slot, without a separate draft revision or publication history CMS.

Every mutation carries the version observed by the admin. The atomic Prisma
`updateMany({ where: { id: 1, version }, data: { version: { increment: 1 } } })`
must affect exactly one row; otherwise the API returns 409. The client retains
unsaved text, offers an explicitly confirmed reload, and never blindly retries
a mutation. A repeated successful command with its old version returns 409
without applying changes or producing a second audit record.

The initial author and first-write timestamp are preserved after the first
save. Each update records the updater and update timestamp. A strict
`ANNOUNCEMENT_UPDATE` audit append stores before/after content, publication
state, versions and the action in the same transaction. Audit failure rolls
back the announcement mutation.

Content is trimmed, non-empty, limited to 500 UTF-16 code units (the same
count used by HTML textarea maxlength), and rejects non-text control
characters. Thai/English Unicode and newlines are preserved. HTML-like text
is stored literally and rendered only as React text, including the preview.

## Freshness and accessibility

The authenticated Dashboard server component queries the database without a
shared cache, then passes a server-rendered ticker slot above the greeting.
Mutation handlers call `revalidatePath` for Dashboard and management. Loads
and refreshes read current state; an already open Dashboard does not update
until navigation/refresh. No polling or realtime transport is added.

The ticker has one accessible text copy and one aria-hidden visual copy. CSS
animates matching halves right-to-left. Hover and keyboard focus within the
text viewport pause movement, independently of the Pause/Resume button. The
keyboard-operable pause button removes animation and wraps the entire text,
including long unbroken strings, within mobile widths. Reduced motion uses
that readable static layout and hides the motion control. No live region or
marquee element is used. The existing NHF tokens and primitives are retained.

## Database

The row and its rules come from the migration
`prisma/migrations/20261030090000_announcement_ticker/migration.sql`. It needs
MySQL 8.0.16 or later, because older versions ignore `CHECK`. Do not use
`prisma db push`: it creates neither the checks nor the row. Do not delete the
row; nothing in the application creates it again.

`scripts/check-announcement-ticker.mjs` renders the real components in a browser
to check layout, motion and the pause control. The database rules are tested in
`__tests__/integration/announcements.integration.test.ts`.
