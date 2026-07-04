# Changelog

All notable changes to **@dharun7/agentloops** are documented here. This project
adheres to [Semantic Versioning](https://semver.org/).

## [0.3.0] — Unreleased

### Added
- **`agentloop outcome` CLI subcommand — closes the learning loop.** Records how
  a routed decision went: `agentloop outcome --last --success` or
  `--corrected <agent>` (also accepts an explicit decision id and `--note`).
  Without outcomes the log stays unlabeled and `learn` / `patterns` / `evolve`
  have nothing to learn from; this makes the labeling step a one-liner.
  `agentloop route` now prints the labeling hint after each decision.
- **`triviality.fallback` config knob (`"route"` | `"skip"`).** The classifier's
  unmatched default is dispatch-biased (`"route"`); interactive sessions can set
  `"skip"` to answer unmatched prompts inline instead of over-dispatching.
  Honored by `classifyMode()` and embedded in the generated hook.
- **`agentloop validate` cross-checks the roster against `.claude/agents/`.**
  Registry agent names are used as `subagent_type` at dispatch time; validate
  now warns when an agent has no `<name>.md` definition (override the directory
  with `--agents-dir`).
- README: documented outcome logging (incl. a `Stop`-hook suggestion for
  automatic labeling), skip-gate tuning, and how the generated hook stacks with
  existing `UserPromptSubmit` hooks (order not guaranteed).

### Credits
- Review feedback from the first external package review (Grapeworks) drove all
  four changes.

## [0.2.0] — 2026-07-03

### Added
- **`evolve()` — one-call online learning that works on cold starts.** Captures
  new signal coverage from usage (`minePatterns` → `applyProposals`) and *then*
  reweights (`adapt`), in a single pure step. Options: `mine` (thresholds or
  `false`), `adapt` (options or `false`), `adaptEpochs`. Returns
  `{ registry, captured, changes }`. Exported alongside `EvolveOptions` /
  `EvolveResult`.
- **`agentloops evolve` CLI subcommand.** Reads the decision/outcome log and
  writes the grown-and-reweighted registry back. Flags: `--min-support`,
  `--min-lift`, `--epochs`, `--no-mine`, `--no-adapt`, `--dry-run`, plus the
  shared `--config` / `--state`.
- Eval harness now reports an `evolveOneCall` column and `liftFromEvolve`.

### Why
`adapt()` is a perceptron-style reweighter — it can only nudge signals that
already **fire** on a prompt. On a cold or sparse registry, a misrouted prompt
often matches *none* of the correct agent's signals, so adaptation has no lever
and flatlines regardless of epoch count. This was
[independently reproduced](https://krabarena.com/claims/pattern-mining-lifted-agentloop-routing-from-39-4-to-91-9-p50-on-synthetic-tasks):
on a sparse 4-domain benchmark, `adapt()` alone moved p50 routing accuracy 0
points while pattern mining took it from ~37% to ~94%. `evolve()` fixes the
cold-start path by capturing coverage first, then sharpening it — matching the
full manual `mine → adapt` pipeline in one call.

### Notes
- No breaking changes; `adapt()`, `minePatterns()`, and `applyProposals()` keep
  their existing single-responsibility contracts. `evolve()` composes them.
- Still zero runtime dependencies; core stays pure (no clock, no I/O).

## [0.1.1] — 2025

- Republish so the npm README shows the scoped `@dharun7/agentloops` install
  commands. No code changes.

## [0.1.0] — 2025

- Initial release: type-based routing, triviality gate, online weight
  adaptation, pattern mining, propose→dispatch→verify→retry loop engine,
  Claude Code hook generator, and the `agentloops` CLI.
