# Contributing to agentloop

Thanks for your interest! agentloop is open source under the MIT license.

## Ground rules

- **Keep the core pure and dependency-free.** `classifier`, `router`, `adapt`,
  and `patterns` are pure functions over plain data. No `Date.now()` /
  `Math.random()` in core logic — pass timestamps and ids in from the edge (CLI
  / caller). Filesystem and clock effects live only in `store`, `hook/generate`,
  and `cli`.
- **No runtime dependencies.** Everything must run on Node built-ins. Dev-only
  deps (`typescript`, `@types/node`) are fine.
- **Tests use `node:test`** (no test-framework dependency). Add a test for every
  behavior change.

## Workflow

1. Fork and branch from `main`.
2. `npm install`
3. Make your change with tests.
4. `npm run build && npm test` — both must pass.
5. `npm run lint` (typecheck) must be clean.
6. Open a pull request describing the change and why.

## Commit / authorship

This repository's history is maintained by the project owner. If you contribute
via PR, your commits are attributed to you as normal. Automated assistants must
not author or co-author commits (see `CLAUDE.md`).

## Design notes

Read [`docs/architecture.md`](docs/architecture.md) before proposing structural
changes — the four pillars (type-based routing, adaptive learning, pattern
mining, loop engineering) and the pure-core boundary are deliberate.
