/**
 * Append-only JSONL store for routing decisions and their outcomes.
 *
 * This is the only place in the learning path that touches the filesystem.
 * Two files under a state directory (default `.agentloop/`):
 *   decisions.jsonl  — one RouteDecision per line
 *   outcomes.jsonl   — one Outcome per line
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Outcome, RouteDecision } from "../types.js";

export interface StorePaths {
  dir: string;
  decisions: string;
  outcomes: string;
}

export function storePaths(dir = ".agentloop"): StorePaths {
  return {
    dir,
    decisions: join(dir, "decisions.jsonl"),
    outcomes: join(dir, "outcomes.jsonl"),
  };
}

function ensureDir(file: string): void {
  const d = dirname(file);
  if (!existsSync(d)) mkdirSync(d, { recursive: true });
}

function appendLine(file: string, obj: unknown): void {
  ensureDir(file);
  appendFileSync(file, JSON.stringify(obj) + "\n", "utf8");
}

function readJsonl<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  const text = readFileSync(file, "utf8");
  const out: T[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed) as T);
    } catch {
      // Skip a corrupt line rather than losing the whole log.
    }
  }
  return out;
}

export function appendDecision(paths: StorePaths, d: RouteDecision): void {
  appendLine(paths.decisions, d);
}

export function appendOutcome(paths: StorePaths, o: Outcome): void {
  appendLine(paths.outcomes, o);
}

export function readDecisions(paths: StorePaths): RouteDecision[] {
  return readJsonl<RouteDecision>(paths.decisions);
}

export function readOutcomes(paths: StorePaths): Outcome[] {
  return readJsonl<Outcome>(paths.outcomes);
}

/** Join decisions to their outcomes (inner join on decisionId). */
export interface LabeledDecision {
  decision: RouteDecision;
  outcome: Outcome;
}

export function labeledDecisions(paths: StorePaths): LabeledDecision[] {
  const decisions = readDecisions(paths);
  const byId = new Map(decisions.map((d) => [d.id, d]));
  const out: LabeledDecision[] = [];
  for (const o of readOutcomes(paths)) {
    const d = byId.get(o.decisionId);
    if (d) out.push({ decision: d, outcome: o });
  }
  return out;
}
