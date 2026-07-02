/**
 * Registry construction, validation, and (de)serialization.
 */

import { DEFAULT_TRIVIALITY } from "./classifier.js";
import type { AgentType, Registry } from "./types.js";

/** Build a registry from a list of agents, filling defaults. */
export function makeRegistry(
  agents: AgentType[],
  opts: { defaultAgent?: string; version?: number } = {},
): Registry {
  const reg: Registry = {
    version: opts.version ?? 1,
    triviality: { ...DEFAULT_TRIVIALITY },
    agents,
  };
  if (opts.defaultAgent) reg.defaultAgent = opts.defaultAgent;
  return reg;
}

export interface ValidationIssue {
  level: "error" | "warning";
  message: string;
}

/** Structurally validate a registry. Returns issues; empty = healthy. */
export function validateRegistry(reg: Registry): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!Array.isArray(reg.agents) || reg.agents.length === 0) {
    issues.push({ level: "error", message: "registry has no agents" });
    return issues;
  }

  const names = new Set<string>();
  for (const a of reg.agents) {
    if (!a.name) issues.push({ level: "error", message: "agent with empty name" });
    if (names.has(a.name))
      issues.push({ level: "error", message: `duplicate agent name: ${a.name}` });
    names.add(a.name);

    if (!a.tools || a.tools.length === 0)
      issues.push({ level: "warning", message: `agent ${a.name} has no tools allowlist` });
    if (!a.model)
      issues.push({ level: "warning", message: `agent ${a.name} has no model` });
    if (!a.signals || a.signals.length === 0)
      issues.push({ level: "warning", message: `agent ${a.name} has no routing signals` });

    const sigIds = new Set<string>();
    for (const s of a.signals ?? []) {
      if (sigIds.has(s.id))
        issues.push({ level: "error", message: `agent ${a.name} has duplicate signal id ${s.id}` });
      sigIds.add(s.id);
      if ((s.pattern == null || s.pattern === "") && (!s.keywords || s.keywords.length === 0))
        issues.push({ level: "error", message: `agent ${a.name} signal ${s.id} has neither pattern nor keywords` });
    }
  }

  if (reg.defaultAgent && !names.has(reg.defaultAgent))
    issues.push({ level: "error", message: `defaultAgent '${reg.defaultAgent}' is not a defined agent` });

  return issues;
}

/** Parse + validate a registry from JSON text. Throws on structural errors. */
export function parseRegistry(json: string): Registry {
  const raw = JSON.parse(json) as Registry;
  if (!raw.triviality) raw.triviality = { ...DEFAULT_TRIVIALITY };
  if (raw.version == null) raw.version = 1;
  const issues = validateRegistry(raw);
  const errors = issues.filter((i) => i.level === "error");
  if (errors.length) {
    throw new Error(
      "invalid registry:\n" + errors.map((e) => "  - " + e.message).join("\n"),
    );
  }
  return raw;
}

export function serializeRegistry(reg: Registry): string {
  return JSON.stringify(reg, null, 2) + "\n";
}
