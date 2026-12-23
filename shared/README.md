# Shared contracts

`shared/` holds small contracts that no single feature owns, such as display
names and notification presentation. It must not import from `modules/`.

> If the code changes because a business feature changes, it belongs to that
> feature.

Platform code such as the database, sessions, email, LINE transport and uploads
is in `lib/`, not here. See
[Module boundaries](../docs/architecture/module-boundaries.md#shared-code) and
[Dependency rules](../docs/architecture/dependency-rules.md).
