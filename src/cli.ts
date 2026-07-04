#!/usr/bin/env node
/**
 * agentloop CLI.
 *
 * This is an "edge" module: it is allowed to touch the clock and filesystem.
 * The core library it drives stays pure.
 *
 *   agentloop init                 scaffold agentloop.config.json
 *   agentloop route "<prompt>"     route a prompt, log the decision
 *   agentloop outcome <id|--last>  record how a routed decision went
 *   agentloop directive            print the re-injected routing directive
 *   agentloop learn                adapt signal weights from logged outcomes
 *   agentloop patterns [--apply]   mine new routing signals from the log
 *   agentloop evolve               capture patterns from usage, then reweight
 *   agentloop gen-hook [--out d]   emit a Claude Code dispatch-router.cjs
 *   agentloop validate             validate the registry
 *   agentloop stats                summarize the decision log
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildDirective } from "./loop/directive.js";
import { generateHookScript, generateSettingsSnippet } from "./hook/generate.js";
import {
  makeRegistry,
  parseRegistry,
  serializeRegistry,
  validateRegistry,
} from "./registry.js";
import { route } from "./router.js";
import { adapt } from "./learning/adapt.js";
import { applyProposals, minePatterns } from "./learning/patterns.js";
import { evolve } from "./learning/evolve.js";
import {
  appendDecision,
  appendOutcome,
  labeledDecisions,
  readDecisions,
  readOutcomes,
  storePaths,
} from "./learning/store.js";
import type { AgentType, Outcome, Registry, RouteDecision } from "./types.js";

const DEFAULT_CONFIG = "agentloop.config.json";

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
function has(args: string[], name: string): boolean {
  return args.includes(name);
}

/** Flags that consume the next token as their value. */
const VALUE_FLAGS = new Set([
  "--config", "--state", "--corrected", "--note", "--rate",
  "--min-lift", "--min-support", "--epochs", "--out", "--budget", "--agents-dir",
]);

/** First non-flag token that is not a value of a known flag. */
function positional(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a.startsWith("--")) {
      if (VALUE_FLAGS.has(a)) i++; // skip this flag's value
      continue;
    }
    return a;
  }
  return undefined;
}

function loadRegistry(args: string[]): Registry {
  const path = flag(args, "--config") ?? DEFAULT_CONFIG;
  if (!existsSync(path)) {
    console.error(`No registry at ${path}. Run \`agentloop init\` first.`);
    process.exit(1);
  }
  return parseRegistry(readFileSync(path, "utf8"));
}

function saveRegistry(args: string[], reg: Registry): string {
  const path = flag(args, "--config") ?? DEFAULT_CONFIG;
  writeFileSync(path, serializeRegistry(reg), "utf8");
  return path;
}

/** A minimal, generic starter roster — customize per project. */
function starterAgents(): AgentType[] {
  return [
    {
      name: "builder",
      description: "Writes and changes code. Implements features and fixes.",
      remit: "Feature work, refactors, bug fixes across the codebase.",
      tools: ["Read", "Edit", "Write", "Grep", "Glob", "Bash"],
      model: "sonnet",
      signals: [
        { id: "build", keywords: ["build", "implement", "feature", "add", "create", "refactor", "fix"], weight: 2 },
      ],
    },
    {
      name: "reviewer",
      description: "Read-only diff/branch review for bugs and security. Never edits.",
      remit: "Correctness, security, and quality review. Reports findings only.",
      tools: ["Read", "Grep", "Glob", "Bash"],
      model: "sonnet",
      signals: [
        { id: "review", keywords: ["review", "audit", "security", "vulnerability", "lint"], weight: 2 },
      ],
    },
    {
      name: "researcher",
      description: "Read-only investigation, analysis, and pre-build scoping.",
      remit: "Deep investigation and analysis. Read-only on source.",
      tools: ["Read", "Grep", "Glob", "WebSearch", "WebFetch", "Bash"],
      model: "sonnet",
      signals: [
        { id: "research", keywords: ["research", "investigate", "analyze", "compare", "scope"], weight: 2 },
      ],
    },
    {
      name: "ops",
      description: "Tooling, CI, config, secrets, and environment wiring.",
      remit: "Harness config, CI/CD, env/secrets, developer tooling.",
      tools: ["Read", "Edit", "Write", "Grep", "Glob", "Bash"],
      model: "sonnet",
      signals: [
        { id: "ops", keywords: ["deploy", "ci", "config", "secret", "env", "hook", "pipeline"], weight: 2 },
      ],
    },
  ];
}

function cmdInit(args: string[]): void {
  const path = flag(args, "--config") ?? DEFAULT_CONFIG;
  if (existsSync(path) && !has(args, "--force")) {
    console.error(`${path} already exists. Use --force to overwrite.`);
    process.exit(1);
  }
  const reg = makeRegistry(starterAgents(), { defaultAgent: "builder" });
  writeFileSync(path, serializeRegistry(reg), "utf8");
  console.log(`Wrote starter registry to ${path} (${reg.agents.length} agents).`);
  console.log("Edit it to match your team, then: agentloop gen-hook");
}

function cmdRoute(args: string[]): void {
  const prompt = positional(args);
  if (!prompt) {
    console.error('Usage: agentloop route "<prompt>"');
    process.exit(1);
  }
  const reg = loadRegistry(args);
  const decision = route(prompt, reg, { ts: Date.now() });

  if (!has(args, "--no-log")) {
    appendDecision(storePaths(flag(args, "--state") ?? ".agentloop"), decision);
  }

  if (has(args, "--json")) {
    console.log(JSON.stringify(decision, null, 2));
    return;
  }
  if (decision.mode === "skip") {
    console.log("skip — handle inline (trivial read/calc).");
    return;
  }
  console.log(`route -> ${decision.chosen ?? "(default)"}`);
  const top = decision.scores.slice(0, 3).filter((s) => s.score > 0);
  for (const s of top) console.log(`  ${s.agent}  score=${s.score.toFixed(2)}  [${s.matched.join(", ")}]`);
  console.log(`  decision id: ${decision.id}`);
  console.log(`  label it: agentloop outcome --last --success | --corrected <agent>`);
}

/**
 * Close the learning loop: record how a routed decision went. Without
 * outcomes, learn/patterns/evolve have nothing to learn from.
 */
function cmdOutcome(args: string[]): void {
  const paths = storePaths(flag(args, "--state") ?? ".agentloop");
  const success = has(args, "--success");
  const correctedTo = flag(args, "--corrected");
  if (success === Boolean(correctedTo)) {
    console.error(
      "Provide exactly one of --success or --corrected <agent>.\n" +
        'Usage: agentloop outcome [<decision-id> | --last] (--success | --corrected <agent>) [--note "<text>"]',
    );
    process.exit(1);
  }

  const decisions = readDecisions(paths);
  const id = positional(args);
  let decision: RouteDecision | undefined;
  if (id) {
    decision = decisions.find((d) => d.id === id);
    if (!decision) {
      console.error(`No decision ${id} in ${paths.decisions}.`);
      process.exit(1);
    }
  } else {
    // --last (or no id): the most recent routed decision.
    decision = [...decisions].reverse().find((d) => d.mode === "route");
    if (!decision) {
      console.error(`No routed decisions in ${paths.decisions} yet. Run \`agentloop route\` first.`);
      process.exit(1);
    }
  }

  // Best-effort: warn when the correction names an agent the registry doesn't know.
  if (correctedTo) {
    const cfgPath = flag(args, "--config") ?? DEFAULT_CONFIG;
    if (existsSync(cfgPath)) {
      const reg = parseRegistry(readFileSync(cfgPath, "utf8"));
      if (!reg.agents.some((a) => a.name === correctedTo))
        console.error(`warning: '${correctedTo}' is not an agent in ${cfgPath}.`);
    }
  }

  const note = flag(args, "--note");
  const outcome: Outcome = {
    decisionId: decision.id,
    ts: Date.now(),
    success,
    ...(correctedTo ? { correctedTo } : {}),
    ...(note ? { note } : {}),
  };
  appendOutcome(paths, outcome);

  const label = success ? "success" : `corrected -> ${correctedTo}`;
  const preview = decision.prompt.length > 60 ? decision.prompt.slice(0, 60) + "…" : decision.prompt;
  console.log(`Recorded ${label} for ${decision.id} ("${preview}")`);
  console.log("As outcomes accumulate, fold them in with: agentloop evolve");
}

function cmdDirective(args: string[]): void {
  const reg = loadRegistry(args);
  const budget = flag(args, "--budget");
  console.log(
    buildDirective(reg, {
      includeLoop: !has(args, "--no-loop"),
      ...(budget ? { loopBudget: Number(budget) } : {}),
    }),
  );
}

function cmdLearn(args: string[]): void {
  const reg = loadRegistry(args);
  const paths = storePaths(flag(args, "--state") ?? ".agentloop");
  const labeled = labeledDecisions(paths);
  if (labeled.length === 0) {
    console.log("No labeled decisions yet (need outcomes). Nothing to learn.");
    return;
  }
  const { registry: next, changes } = adapt(reg, labeled, {
    ...(flag(args, "--rate") ? { learningRate: Number(flag(args, "--rate")) } : {}),
  });
  if (changes.length === 0) {
    console.log("No weight changes — routing already agrees with outcomes.");
    return;
  }
  console.log(`Adapted ${changes.length} weight(s) from ${labeled.length} labeled decision(s):`);
  for (const c of changes) console.log("  " + c);
  if (has(args, "--dry-run")) {
    console.log("(dry run — registry not written)");
    return;
  }
  const path = saveRegistry(args, next);
  console.log(`Registry v${reg.version} -> v${next.version} written to ${path}.`);
}

function cmdPatterns(args: string[]): void {
  const reg = loadRegistry(args);
  const paths = storePaths(flag(args, "--state") ?? ".agentloop");
  const labeled = labeledDecisions(paths);
  const proposals = minePatterns(reg, labeled, {
    ...(flag(args, "--min-lift") ? { minLift: Number(flag(args, "--min-lift")) } : {}),
    ...(flag(args, "--min-support") ? { minSupport: Number(flag(args, "--min-support")) } : {}),
  });
  if (proposals.length === 0) {
    console.log("No new patterns found above threshold.");
    return;
  }
  console.log(`Found ${proposals.length} candidate signal(s):`);
  for (const p of proposals)
    console.log(`  ${p.agent} += "${p.keyword}"  lift=${p.lift}  support=${p.support}`);
  if (has(args, "--apply")) {
    const next = applyProposals(reg, proposals);
    const path = saveRegistry(args, next);
    console.log(`Applied. Registry v${reg.version} -> v${next.version} written to ${path}.`);
  } else {
    console.log("Re-run with --apply to fold these into the registry.");
  }
}

function cmdEvolve(args: string[]): void {
  const reg = loadRegistry(args);
  const paths = storePaths(flag(args, "--state") ?? ".agentloop");
  const labeled = labeledDecisions(paths);
  if (labeled.length === 0) {
    console.log("No labeled decisions yet (need outcomes). Nothing to evolve.");
    return;
  }
  const mineOpts = {
    ...(flag(args, "--min-lift") ? { minLift: Number(flag(args, "--min-lift")) } : {}),
    ...(flag(args, "--min-support") ? { minSupport: Number(flag(args, "--min-support")) } : {}),
  };
  const { registry: next, captured, changes } = evolve(reg, labeled, {
    ...(has(args, "--no-mine") ? { mine: false as const } : { mine: mineOpts }),
    ...(has(args, "--no-adapt") ? { adapt: false as const } : {}),
    ...(flag(args, "--epochs") ? { adaptEpochs: Number(flag(args, "--epochs")) } : {}),
  });

  console.log(
    `Evolved from ${labeled.length} labeled decision(s): ` +
      `captured ${captured.length} signal(s), adapted ${changes.length} weight(s).`,
  );
  for (const p of captured)
    console.log(`  + ${p.agent} "${p.keyword}"  lift=${p.lift}  support=${p.support}`);
  for (const c of changes) console.log("  ~ " + c);

  if (captured.length === 0 && changes.length === 0) {
    console.log("Nothing changed — routing already agrees with outcomes.");
    return;
  }
  if (has(args, "--dry-run")) {
    console.log("(dry run — registry not written)");
    return;
  }
  const path = saveRegistry(args, next);
  console.log(`Registry v${reg.version} -> v${next.version} written to ${path}.`);
}

function cmdGenHook(args: string[]): void {
  const reg = loadRegistry(args);
  const outDir = flag(args, "--out") ?? ".claude/hooks";
  const hookPath = resolve(outDir, "dispatch-router.cjs");
  const script = generateHookScript(reg, {
    includeLoop: !has(args, "--no-loop"),
  });
  // Ensure directory then write.
  mkdirSync(outDir, { recursive: true });
  writeFileSync(hookPath, script, "utf8");
  console.log(`Wrote hook -> ${hookPath}`);
  console.log("\nRegister it in .claude/settings.local.json (personal, gitignored):\n");
  console.log(generateSettingsSnippet(hookPath));
  console.log("Then restart Claude Code in this workspace (hooks register at session start).");
}

function cmdValidate(args: string[]): void {
  const reg = loadRegistry(args);
  const issues = validateRegistry(reg);

  // Cross-check roster names against a Claude Code agents directory: a routed
  // subagent_type with no .claude/agents/<name>.md definition fails at dispatch
  // time, so catch the misconfig here instead.
  const agentsDir = flag(args, "--agents-dir") ?? ".claude/agents";
  if (existsSync(agentsDir)) {
    const defined = new Set(
      readdirSync(agentsDir)
        .filter((f) => f.endsWith(".md"))
        .map((f) => f.slice(0, -".md".length)),
    );
    for (const a of reg.agents) {
      if (!defined.has(a.name))
        issues.push({
          level: "warning",
          message: `agent '${a.name}' has no ${agentsDir}/${a.name}.md — subagent_type must match a defined agent`,
        });
    }
  } else if (flag(args, "--agents-dir")) {
    issues.push({ level: "warning", message: `agents dir not found: ${agentsDir}` });
  }

  if (issues.length === 0) {
    console.log(`Registry v${reg.version} OK — ${reg.agents.length} agents, no issues.`);
    return;
  }
  for (const i of issues) console.log(`  [${i.level}] ${i.message}`);
  if (issues.some((i) => i.level === "error")) process.exit(1);
}

function cmdStats(args: string[]): void {
  const paths = storePaths(flag(args, "--state") ?? ".agentloop");
  const decisions = readDecisions(paths);
  const outcomes = readOutcomes(paths);
  const routed = decisions.filter((d) => d.mode === "route");
  const byAgent = new Map<string, number>();
  for (const d of routed) if (d.chosen) byAgent.set(d.chosen, (byAgent.get(d.chosen) ?? 0) + 1);
  const successes = outcomes.filter((o) => o.success).length;

  console.log(`decisions: ${decisions.length}  (routed ${routed.length}, inline ${decisions.length - routed.length})`);
  console.log(`outcomes:  ${outcomes.length}  (success ${successes}, corrected ${outcomes.length - successes})`);
  if (byAgent.size) {
    console.log("routed by agent:");
    for (const [a, n] of [...byAgent].sort((x, y) => y[1] - x[1])) console.log(`  ${a}: ${n}`);
  }
}

const HELP = `agentloop — adaptive multi-agent orchestration

Usage:
  agentloop init [--force]              Scaffold agentloop.config.json
  agentloop route "<prompt>" [--json]   Route a prompt and log the decision
  agentloop outcome [<id>|--last] (--success | --corrected <agent>)
                                        Record how a routed decision went (feeds learning)
  agentloop directive [--no-loop]       Print the re-injected routing directive
  agentloop learn [--dry-run] [--rate]  Adapt signal weights from logged outcomes
  agentloop patterns [--apply]          Mine new routing signals from the log
  agentloop evolve [--dry-run]          Capture patterns from usage, then reweight (cold-start friendly)
  agentloop gen-hook [--out <dir>]      Emit a Claude Code dispatch-router.cjs
  agentloop validate [--agents-dir <d>] Validate the registry (+ cross-check .claude/agents)
  agentloop stats                       Summarize the decision log

Common flags: --config <path> (default agentloop.config.json), --state <dir> (default .agentloop)`;

function main(): void {
  const [, , cmd, ...args] = process.argv;
  switch (cmd) {
    case "init": return cmdInit(args);
    case "route": return cmdRoute(args);
    case "outcome": return cmdOutcome(args);
    case "directive": return cmdDirective(args);
    case "learn": return cmdLearn(args);
    case "patterns": return cmdPatterns(args);
    case "evolve": return cmdEvolve(args);
    case "gen-hook": return cmdGenHook(args);
    case "validate": return cmdValidate(args);
    case "stats": return cmdStats(args);
    case "help":
    case "--help":
    case "-h":
    case undefined:
      console.log(HELP);
      return;
    default:
      console.error(`Unknown command: ${cmd}\n`);
      console.log(HELP);
      process.exit(1);
  }
}

main();
