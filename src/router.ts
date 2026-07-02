/**
 * Routing: score every agent type against a prompt and pick the best fit.
 * Pure — no clock, no filesystem. The caller supplies id + timestamp.
 */

import { classifyMode, compileSignal } from "./classifier.js";
import type { AgentScore, Registry, RouteDecision } from "./types.js";

/** FNV-1a 32-bit hash — a tiny, deterministic id source (no Math.random). */
export function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Deterministic decision id from timestamp + prompt. */
export function decisionId(ts: number, prompt: string): string {
  return `d_${ts.toString(36)}_${fnv1a(prompt)}`;
}

/** Score each agent, highest first. Tiny priority term breaks exact ties. */
export function scoreAgents(prompt: string, registry: Registry): AgentScore[] {
  const scores = registry.agents.map((a): AgentScore => {
    let score = 0;
    const matched: string[] = [];
    for (const s of a.signals) {
      if (compileSignal(s).test(prompt)) {
        score += s.weight;
        matched.push(s.id);
      }
    }
    score += (a.priority ?? 0) * 1e-6;
    return { agent: a.name, score, matched };
  });
  scores.sort((x, y) => y.score - x.score);
  return scores;
}

export interface RouteOptions {
  /** Epoch millis for the decision. Required — keeps routing deterministic. */
  ts: number;
}

/**
 * Route one prompt. When the triviality gate says "skip", `chosen` is null and
 * the main thread answers inline. Otherwise the top-scoring agent wins; if
 * nothing scores above zero, the registry's `defaultAgent` (if any) is used.
 */
export function route(
  prompt: string,
  registry: Registry,
  opts: RouteOptions,
): RouteDecision {
  const mode = classifyMode(prompt, registry.triviality);
  const scores = scoreAgents(prompt, registry);
  const top = scores[0];

  let chosen: string | null = null;
  if (mode === "route") {
    chosen = top && top.score > 0 ? top.agent : registry.defaultAgent ?? null;
  }

  return {
    id: decisionId(opts.ts, prompt),
    ts: opts.ts,
    prompt,
    mode,
    chosen,
    scores,
    registryVersion: registry.version,
  };
}
