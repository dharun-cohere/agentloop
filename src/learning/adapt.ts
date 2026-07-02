/**
 * Online weight adaptation — the "learn to adapt as the project grows" loop.
 *
 * Given a registry and a batch of labeled decisions (each decision paired with
 * an outcome), nudge signal weights so future routing is more likely to agree
 * with the observed outcomes. This is a lightweight perceptron-style update, not
 * a training framework: transparent, deterministic, and easy to audit.
 *
 * Rules per labeled decision:
 *   success + chosen == agent      -> reinforce the signals that fired (+reward)
 *   failure + correctedTo == other -> penalize the wrong agent's fired signals,
 *                                     reward the correct agent's fired signals
 *
 * Pure: returns a NEW registry with an incremented version. The input is not
 * mutated.
 */

import { compileSignal } from "../classifier.js";
import type { LabeledDecision } from "./store.js";
import type { AgentType, Registry } from "../types.js";

export const MIN_WEIGHT = 0.1;
export const MAX_WEIGHT = 10;

export interface AdaptOptions {
  /** Step size. Default 0.5. */
  learningRate?: number;
  /** Reward multiplier for confirmed-correct routes. Default 0.5. */
  reward?: number;
  /** Penalty multiplier for wrong routes. Default 1.0. */
  penalty?: number;
}

export interface AdaptResult {
  registry: Registry;
  /** Human-readable log of every weight change. */
  changes: string[];
}

function clamp(w: number): number {
  return Math.max(MIN_WEIGHT, Math.min(MAX_WEIGHT, w));
}

function cloneRegistry(reg: Registry): Registry {
  return JSON.parse(JSON.stringify(reg)) as Registry;
}

/** Which of an agent's signals fire on a prompt. */
function firedSignalIds(agent: AgentType, prompt: string): Set<string> {
  const ids = new Set<string>();
  for (const s of agent.signals) if (compileSignal(s).test(prompt)) ids.add(s.id);
  return ids;
}

export function adapt(
  registry: Registry,
  labeled: LabeledDecision[],
  opts: AdaptOptions = {},
): AdaptResult {
  const lr = opts.learningRate ?? 0.5;
  const reward = opts.reward ?? 0.5;
  const penalty = opts.penalty ?? 1.0;

  const next = cloneRegistry(registry);
  const byName = new Map(next.agents.map((a) => [a.name, a]));
  const changes: string[] = [];

  const bump = (agentName: string, prompt: string, delta: number) => {
    const agent = byName.get(agentName);
    if (!agent) return;
    const fired = firedSignalIds(agent, prompt);
    for (const s of agent.signals) {
      if (!fired.has(s.id)) continue;
      const before = s.weight;
      s.weight = clamp(s.weight + delta);
      if (s.weight !== before)
        changes.push(
          `${agentName}.${s.id}: ${before.toFixed(2)} -> ${s.weight.toFixed(2)} (${delta >= 0 ? "+" : ""}${delta.toFixed(2)})`,
        );
    }
  };

  for (const { decision, outcome } of labeled) {
    if (decision.mode === "skip") continue; // nothing to learn from an inline answer
    const prompt = decision.prompt;

    if (outcome.success && decision.chosen) {
      bump(decision.chosen, prompt, lr * reward);
    } else if (!outcome.success && outcome.correctedTo) {
      if (decision.chosen && decision.chosen !== outcome.correctedTo)
        bump(decision.chosen, prompt, -lr * penalty);
      bump(outcome.correctedTo, prompt, lr * (1 + reward));
    }
  }

  if (changes.length) next.version = registry.version + 1;
  return { registry: next, changes };
}
