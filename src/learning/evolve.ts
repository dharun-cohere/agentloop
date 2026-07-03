/**
 * evolve — the online learning loop step: capture patterns from usage, THEN
 * reweight. This is the entrypoint you call as the project is used.
 *
 * Why this exists
 * ---------------
 * `adapt()` is a perceptron-style reweighter: it can only nudge signals that
 * already FIRE on a prompt (see adapt.ts — `if (!fired.has(s.id)) continue`).
 * On a cold or sparse registry, a misrouted prompt often matches NONE of the
 * correct agent's signals, so adaptation has no lever to pull and flatlines —
 * you can run it for any number of epochs and accuracy never moves.
 *
 * The fix is not to change what `adapt()` does, but to give it something to
 * work with first. `evolve()` runs one integrated step:
 *
 *   1. MINE  — discover tokens in the usage log that discriminate for an agent
 *              but aren't yet in any of its signals, and fold them in as new
 *              `learned` signals. This grows coverage automatically from usage.
 *   2. ADAPT — now that the correct agents actually fire, reweight so the router
 *              prefers them. Runs `adaptEpochs` passes (each re-routes with the
 *              current registry against the labeled batch, then nudges weights).
 *
 * Mining first is what makes adaptation effective on cold starts: coverage
 * appears, then weights sharpen it. Both stages are pure — `evolve()` returns a
 * NEW registry and never touches the clock, the filesystem, or its inputs.
 */

import { adapt } from "./adapt.js";
import { applyProposals, minePatterns } from "./patterns.js";
import { scoreAgents } from "../router.js";
import type { AdaptOptions } from "./adapt.js";
import type { MineOptions } from "./patterns.js";
import type { LabeledDecision } from "./store.js";
import type { Registry, SignalProposal } from "../types.js";

export interface EvolveOptions {
  /**
   * Pattern-mining thresholds, or `false` to skip the capture stage entirely
   * (making `evolve` behave like plain multi-epoch `adapt`). Default: mine with
   * the library defaults.
   */
  mine?: MineOptions | false;
  /**
   * Weight-adaptation options, or `false` to skip reweighting (capture only).
   * Default: adapt with the library defaults.
   */
  adapt?: AdaptOptions | false;
  /**
   * How many adaptation passes to run over the labeled batch after mining.
   * Each pass re-routes with the current registry and nudges once. Default 1.
   */
  adaptEpochs?: number;
}

export interface EvolveResult {
  /** The grown-and-reweighted registry. Version is bumped by each stage that changes it. */
  registry: Registry;
  /** New signals captured from usage this step (empty when mining is disabled or found nothing). */
  captured: SignalProposal[];
  /** Human-readable weight changes from the adaptation stage. */
  changes: string[];
}

/**
 * One online learning step. Call it as decisions accumulate (e.g. every N
 * logged outcomes, or on a schedule) with the labeled decisions so far. Routing
 * improves as the project grows, without hand-editing the registry.
 */
export function evolve(
  registry: Registry,
  labeled: LabeledDecision[],
  opts: EvolveOptions = {},
): EvolveResult {
  // 1. Capture: mine discriminative tokens from usage and fold them in.
  let captured: SignalProposal[] = [];
  let reg = registry;
  if (opts.mine !== false) {
    captured = minePatterns(registry, labeled, opts.mine ?? {});
    reg = applyProposals(registry, captured);
  }

  // 2. Reweight: now that the right agents fire, sharpen the weights.
  const changes: string[] = [];
  if (opts.adapt !== false) {
    const epochs = Math.max(1, opts.adaptEpochs ?? 1);
    for (let e = 0; e < epochs; e++) {
      const relabeled = relabel(reg, labeled);
      const result = adapt(reg, relabeled, opts.adapt ?? {});
      reg = result.registry;
      changes.push(...result.changes);
    }
  }

  return { registry: reg, captured, changes };
}

/**
 * Re-derive the labeled batch against the *current* registry so each adapt pass
 * reinforces this registry's own firing signals — including the freshly mined
 * ones. The ground truth (which agent was correct) is preserved from the
 * original outcome; only the decision's routing under the new weights changes.
 *
 * A skip decision carries no correct-agent label, so it can only be re-derived
 * from its own outcome and is passed through unchanged.
 */
function relabel(reg: Registry, labeled: LabeledDecision[]): LabeledDecision[] {
  // Local import avoided to keep the module graph flat; route is cheap + pure.
  return labeled.map((l) => {
    const correct = correctAgentOf(l);
    if (correct == null) return l; // skip / unlabeled — nothing to re-derive against
    // Reuse the recorded prompt + a stable synthetic decision under `reg`.
    const chosen = topAgent(reg, l.decision.prompt);
    return {
      decision: { ...l.decision, chosen, registryVersion: reg.version },
      outcome: {
        ...l.outcome,
        success: chosen === correct,
        correctedTo: chosen === correct ? undefined : correct,
      },
    };
  });
}

function correctAgentOf(l: LabeledDecision): string | null {
  if (l.decision.mode === "skip") return null;
  if (l.outcome.success && l.decision.chosen) return l.decision.chosen;
  if (!l.outcome.success && l.outcome.correctedTo) return l.outcome.correctedTo;
  return null;
}

/**
 * Highest-scoring agent for a prompt under a registry, mirroring route()'s
 * choice rule: top signal-score wins, else fall back to the default agent.
 */
function topAgent(reg: Registry, prompt: string): string | null {
  const scores = scoreAgents(prompt, reg);
  const top = scores[0];
  return top && top.score > 0 ? top.agent : reg.defaultAgent ?? null;
}
