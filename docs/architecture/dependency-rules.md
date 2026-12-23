# Dependency rules

These rules keep the [module boundaries](module-boundaries.md) real. Most are
checked by `npm run architecture:check` and ESLint. The sections below say which
ones are not, because those depend on review.

## Direction

```text
app/, components/  ->  modules/  ->  shared/
                   ->  shared/, lib/
modules/           ->  lib/
```

- `app/` and `components/` use a module through its public entries.
- A module may use another module through its public entries, plus `shared/` and
  `lib/`.
- `shared/` never imports a module.
- `lib/` is the platform. A few adapters there do call modules: the session
  helpers in `lib/auth/`, the outbox processor, the LINE sender and rich menu,
  the browser API client, `lib/server/audit.ts` and the Dashboard navigation.
  They exist to connect the platform to a module. Do not add business rules to
  them.

## Forbidden shapes

| Shape | Do this instead |
| --- | --- |
| `import ... from "@/modules/stock/application/..."` outside Stock, also as a relative path | Import `@/modules/stock` or `@/modules/stock/client` |
| `shared/` importing a module | Keep the code in the module or in `app/` |
| A module importing its own `index.ts` or `client.ts` | Import the local file |
| A module importing `lib/services/outbox/processor.ts` | Write the outbox row. The route wakes the processor after the transaction. |
| Employee importing Leave or Auth | Use the interfaces that Employee defines |
| Department importing Employee | Employee depends on Department, not the reverse |
| Authorization importing a feature module | The feature exports an inspector and the route binds it |
| `lib/email` or `lib/line` importing Stock | Stock composes its own messages. The other features follow the same rule. |
| A browser file importing a module's server entry | Use the client entry or the HTTP API |

There is no general check for cycles between modules. Before adding a new import
from one module to another, check that the reverse import does not exist. When
both directions seem necessary, let the lower module define an interface and bind
it in the route.

## Prisma access

```text
route or page -> module use case -> module repository -> Prisma
```

- Routes, pages and components do not import the Prisma client. The checker does
  not enforce this rule in general.
- These tables have one owner, and the checker rejects any other production
  access. Tests, fixtures and Prisma support code are exempt.

| Table | Accessed only in |
| --- | --- |
| `AuditLog` | `modules/audit/infrastructure/` |
| `Notification` | `modules/notification/infrastructure/` |
| `Department` | `modules/department/infrastructure/` |
| `LineAccountLink` | `modules/line/infrastructure/` |
| `AuthRefreshToken`, `PasswordResetToken` | `modules/auth/infrastructure/persistence/` |
| `EmailRequest`, `EmailRequestIdempotency` | `modules/it/infrastructure/` |

- The `Department` check only recognises `prisma.department`. The Leave reports
  read Department names through their transaction client, and the check does not
  see that. Do not use it as a pattern for new code.
- `User` is shared by field. Auth writes it. Other modules may read identity and
  status fields in their own queries.
- `NotificationOutbox` rows are written by the feature that owns the event, in
  its own transaction. The processor owns claiming, retry and final status. A
  feature may mark its own outdated rows as superseded.
- A use case that belongs to a caller's transaction must use the transaction
  client it is given. It must not open another transaction or use the global
  client.
- Choose the transaction helper as described in the
  [Deadlock retry contract](runtime-hardening.md#deadlock-retry-libdbtransactionts).

## Browser and server

A `client.ts` graph must not reach Prisma, Node built-ins, `server-only`,
`next/headers`, `next/server`, `next/cache`, secrets, email or LINE transport, or
the server entry of a module. Type-only imports are allowed, because they are
removed before the browser bundle is built.

The checker walks imports transitively in two ways:

- from the client entry of every module except Announcements;
- from every production file with `"use client"`, to catch a path that reaches
  the server entry of Auth, Department, Employee, Leave, LINE or Notification.
  A helper in `lib/` can create such a path without any visible mistake in the
  component.

## What the architecture check enforces

`scripts/check-architecture.mjs` parses the repository with the TypeScript
compiler. It looks at imports, re-exports, dynamic imports and `require`. The
rules, exact paths and exemptions are in that file. In summary:

| Area | Rule |
| --- | --- |
| Boundaries | Public entries only, no import from `shared/` to a module, no import of the outbox processor in a module |
| Ownership | The table owners above |
| Routes | The API routes and pages of several modules must use the matching server or client entry |
| Browser graphs | The two walks above |
| Request bodies | An API route reads a body only through the bounded readers in `lib/server/request-body.ts` |
| Mutations | Every `POST`, `PUT`, `PATCH` and `DELETE` in `app/api` has the trusted-mutation guard. See [Trusted mutations](runtime-hardening.md#trusted-mutations-csrf). |
| Recipients | The Stock, Routine and Email Request recipient files must not select people by the `ADMIN` role |
| Outbox | The processor uses the public dispatchers of Stock and Email Request |
| LIFF IT routes | They must not reach IT internals, other stores, or the Dashboard IT API |
| Shared status badge | It must not contain Leave or Stock statuses |
| Removed paths | Old locations of moved code must not come back |

ESLint also rejects an import from `shared/` to `modules/`, so an editor shows it
while you type.

Two kinds of exemption exist, for a raw request body and for the mutation guard.
Each one needs a reason in the script, and the check fails when an exemption is
no longer used. Do not silence the check in another way.

## What only review can catch

- A use case that starts its own transaction inside another one.
- A business rule in `app/`, `lib/` or `shared/`.
- Prisma in a route, or a write to a table that has an owner but no check, such
  as `Employee`.
- A cycle between two modules.
- A public entry that exports more than its consumers need.
- A recipient rule that uses a role in a file the checker does not list.

## Changing a boundary

1. Find who uses the code now, including tests, scripts and dynamic imports.
2. Decide which module owns the rule, and move one complete part at a time.
3. Keep URLs, response shapes, permissions, transactions and Thai wording the
   same, unless the change is about them.
4. Update the consumers to the public entry and delete the old path in the same
   pull request. Do not leave a re-export behind.
5. If a tool can check the new rule, add it to `scripts/check-architecture.mjs`
   with a test in `__tests__/architecture/check-architecture.test.ts`.
6. Update this document and [Module boundaries](module-boundaries.md).
