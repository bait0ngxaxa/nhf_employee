# Feature modules

`modules/` holds the business features of NHF Employee. Each folder owns the
rules, use cases, storage access and screens of one feature.

- Server code imports `@/modules/<name>`.
- Browser code imports `@/modules/<name>/client`.
- Everything else inside a module is private.

Read these before you change code here:

- [Module boundaries](../docs/architecture/module-boundaries.md): what each
  module owns, and the rules that its code does not make obvious.
- [Dependency rules](../docs/architecture/dependency-rules.md): what may import
  what, and what the checker enforces.

Run `npm run architecture:check` after a change to imports or public entries.
