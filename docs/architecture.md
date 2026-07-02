# Architecture

agentloop is a small orchestration core with a pure center and thin effectful
edges.

```
                         ┌──────────────────────────────────────────┐
   prompt ──▶ classifier │ route vs skip (triviality gate)           │
                         └──────────────────────────────────────────┘
                                        │ route
                                        ▼
                         ┌──────────────────────────────────────────┐
                         │ router: score agents by weighted signals  │
                         │        pick best fit (or defaultAgent)     │
                         └──────────────────────────────────────────┘
                                        │ RouteDecision
                         ┌──────────────┴───────────────┐
                         ▼                               ▼
              loop/directive (re-inject)       learning/store (JSONL log)
                         │                               │
                         ▼                               ▼
              loop/engine: propose→dispatch     +Outcome  ──▶  adapt() (weights)
                          →verify→retry                    └─▶  minePatterns() (new signals)
```

## Modules

- **`types.ts`** — the whole data model: `Signal`, `AgentType`, `Registry`,
  `RouteDecision`, `Outcome`, `SignalProposal`.
- **`classifier.ts`** — the triviality gate (`route` vs `skip`) and signal
  compilation. Generalized from the original hand-written dispatch-router.
- **`router.ts`** — `scoreAgents()` + `route()`. Deterministic ids via FNV-1a.
- **`registry.ts`** — construction, validation, (de)serialization.
- **`learning/store.ts`** — append-only JSONL for decisions and outcomes; the
  only learning-path module that touches disk.
- **`learning/adapt.ts`** — perceptron-style online weight update from labeled
  decisions. Pure; returns a new registry with a bumped version.
- **`learning/patterns.ts`** — lift-based token mining → `SignalProposal`s, and
  `applyProposals()` to fold them in as `learned` signals.
- **`loop/directive.ts`** — builds the text re-injected into context each turn.
- **`loop/engine.ts`** — a transport-agnostic propose→dispatch→verify→retry
  runner with an attempt budget.
- **`hook/generate.ts`** — emits a self-contained Claude Code
  `dispatch-router.cjs` from a registry.
- **`cli.ts`** — the command-line edge; allowed to use the clock and filesystem.

## Design invariants

1. **Pure core, effectful edges.** Keeps routing deterministic and unit-testable
   and makes the learning fully auditable (plain JSON in, plain JSON out).
2. **Tools are the real boundary.** Routing only decides *who* gets the work;
   the specialist's `tools` allowlist decides *what it can do*. A reviewer with
   no `Edit` cannot change code regardless of the prompt.
3. **The directive is regenerated, not remembered.** Re-injecting it every turn
   is what makes delegation reliable instead of hoping a static file is honored.

## Deploying the hook into a Claude Code workspace

`agentloop gen-hook` writes `.claude/hooks/dispatch-router.cjs`. Register it:

```jsonc
// .claude/settings.local.json   (per-user, gitignored)
{
  "hooks": {
    "UserPromptSubmit": [
      { "hooks": [ { "type": "command", "command": "node \"/abs/path/.claude/hooks/dispatch-router.cjs\"", "timeout": 5 } ] }
    ]
  }
}
```

**Scope it to the workspace, not globally** — a `UserPromptSubmit` hook fires on
*every* prompt in *every* session a config covers. **In a shared repo you don't
control**, put registration in `settings.local.json` and add both files to
`.git/info/exclude` (not `.gitignore`) so a personal hook never gets committed or
proposed in a PR. Hooks and agents register at **session start** — restart Claude
Code after any change.
