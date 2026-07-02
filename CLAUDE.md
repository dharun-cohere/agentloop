# CLAUDE.md — agentloop

Guidance for Claude Code (and any AI coding assistant) working in this repository.

## ⛔ Non-negotiable: Git authorship

**Claude must NEVER create git commits in this repository.**

- Do all the file work — write, edit, scaffold, refactor, generate — and then **stop at the working tree**. Leave every `git commit` for Dharun to run himself.
- **Never** add a `Co-Authored-By: Claude ...` trailer (or any AI co-author trailer) to a commit message.
- **Never** run `git commit`, `git commit --amend`, `git rebase`, `git merge`, or anything that writes to history. Staging (`git add`) is fine only if explicitly asked.
- **Dharun (`Dharundp6`) is the sole contributor of record.** This is an open-source project and the commit history / GitHub contributor graph must show him and only him.

If a task seems to require a commit, prepare the changes and hand off — tell Dharun exactly what to commit, do not do it yourself.

## What this project is

`agentloop` is an open-source, adaptive **multi-agent orchestration** framework. It generalizes a dispatcher / specialist-subagent / routing-hook pattern into a reusable, typed system that:

1. **Orchestrates by agent type** — a declarative registry of specialist agent types, each with a remit, a restricted tool allowlist, a model, and weighted classification signals.
2. **Learns and adapts** — logs every routing decision and its outcome, then adjusts signal weights online so routing improves as the project grows.
3. **Identifies patterns** — mines the decision log for recurring prompt→agent associations and proposes new routing rules automatically.
4. **Applies loop-engineering concepts** — a re-injected routing directive plus a propose → dispatch → verify → retry loop with an explicit loop budget.

The design descends from the internal Grapeworks runbook *Claude-Code-Agent-Team-Setup.md* (dispatcher + specialists + `UserPromptSubmit` routing hook). `agentloop` turns that hand-built setup into a library + CLI, and can emit a Claude Code `dispatch-router.cjs` hook from a registry.

## Layout

```
src/
  types.ts            # AgentType, Signal, Registry, RouteDecision, Outcome
  classifier.ts       # triviality gate (route vs skip) — generalized from the runbook
  registry.ts         # load / validate / default registries
  router.ts           # score agent types and pick one
  learning/
    store.ts          # append-only JSONL decision + outcome log
    adapt.ts          # online weight adaptation from outcomes
    patterns.ts       # pattern miner → new-signal proposals
  loop/
    directive.ts      # build the re-injected routing / loop directive
    engine.ts         # generic propose→dispatch→verify→retry loop runner
  hook/
    generate.ts       # emit a Claude Code dispatch-router.cjs from a registry
  cli.ts              # `agentloop` CLI
  index.ts            # public API barrel
test/                 # node:test suites (no test-framework dependency)
examples/             # worked registry configs
docs/                 # architecture notes
```

## Conventions

- **TypeScript, ESM, zero runtime dependencies.** Everything runs on Node built-ins so the package works without a heavy install. Dev-only deps: `typescript`, `@types/node`.
- **No `Date.now()` / `Math.random()` in core logic.** Pass timestamps and ids in from the edge (CLI / caller). This keeps routing deterministic and testable.
- **Pure core, effects at the edges.** `classifier`, `router`, `adapt`, `patterns` are pure functions over data. Only `store`, `hook/generate`, and `cli` touch the filesystem.
- Run `npm run build` (tsc) and `npm test` before handing work back. Report failures verbatim.

## Commands

```bash
npm install       # dev deps only
npm run build     # tsc -> dist/
npm test          # node --test on compiled output
npm run lint      # tsc --noEmit typecheck
```
