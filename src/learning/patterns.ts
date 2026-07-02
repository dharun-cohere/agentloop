/**
 * Pattern mining — "identify the patterns and automatically apply them".
 *
 * Reads labeled decisions and finds tokens that are strongly associated with a
 * particular agent (high lift) but are NOT yet captured by that agent's
 * signals. Each such token becomes a SignalProposal that can be reviewed and
 * folded into the registry as a new `learned` signal.
 *
 * "Lift" here = P(token | routed-and-confirmed to agent A) / P(token | routed
 * to some other agent). A lift well above 1 means the token discriminates for A.
 */

import type { LabeledDecision } from "./store.js";
import type { AgentType, Registry, SignalProposal } from "../types.js";

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "to", "of", "in", "on", "for", "with",
  "is", "are", "was", "were", "be", "this", "that", "it", "as", "at", "by",
  "from", "please", "can", "you", "i", "we", "my", "our", "me", "do", "does",
  "then", "so", "up", "out", "all", "any", "if", "not", "no", "yes",
]);

export function tokenize(prompt: string): string[] {
  const seen = new Set<string>();
  for (const raw of prompt.toLowerCase().split(/[^a-z0-9_]+/)) {
    if (raw.length < 3) continue;
    if (STOPWORDS.has(raw)) continue;
    seen.add(raw); // set-of-words: presence, not count, per prompt
  }
  return [...seen];
}

function existingKeywords(agent: AgentType): Set<string> {
  const kws = new Set<string>();
  for (const s of agent.signals) for (const k of s.keywords ?? []) kws.add(k.toLowerCase());
  return kws;
}

export interface MineOptions {
  /** Minimum number of confirmed prompts for an agent before mining it. Default 3. */
  minSupport?: number;
  /** Minimum lift to propose a keyword. Default 2. */
  minLift?: number;
  /** Weight to suggest for new signals. Default 1. */
  suggestedWeight?: number;
}

/**
 * Consider only decisions whose outcome confirms an agent as correct: either a
 * success (chosen == correct agent) or a failure that names correctedTo.
 */
function confirmedAgent(l: LabeledDecision): string | null {
  if (l.decision.mode === "skip") return null;
  if (l.outcome.success && l.decision.chosen) return l.decision.chosen;
  if (!l.outcome.success && l.outcome.correctedTo) return l.outcome.correctedTo;
  return null;
}

export function minePatterns(
  registry: Registry,
  labeled: LabeledDecision[],
  opts: MineOptions = {},
): SignalProposal[] {
  const minSupport = opts.minSupport ?? 3;
  const minLift = opts.minLift ?? 2;
  const suggestedWeight = opts.suggestedWeight ?? 1;

  // Build per-agent token presence counts from confirmed decisions.
  const perAgentTokenCount = new Map<string, Map<string, number>>();
  const perAgentTotal = new Map<string, number>();
  let grandTotal = 0;

  for (const l of labeled) {
    const agent = confirmedAgent(l);
    if (!agent) continue;
    grandTotal++;
    perAgentTotal.set(agent, (perAgentTotal.get(agent) ?? 0) + 1);
    let counts = perAgentTokenCount.get(agent);
    if (!counts) {
      counts = new Map();
      perAgentTokenCount.set(agent, counts);
    }
    for (const tok of tokenize(l.decision.prompt))
      counts.set(tok, (counts.get(tok) ?? 0) + 1);
  }

  // Global token presence (across all confirmed decisions) for the baseline.
  const globalToken = new Map<string, number>();
  for (const counts of perAgentTokenCount.values())
    for (const [tok, n] of counts) globalToken.set(tok, (globalToken.get(tok) ?? 0) + n);

  const byName = new Map(registry.agents.map((a) => [a.name, a]));
  const proposals: SignalProposal[] = [];

  for (const [agentName, counts] of perAgentTokenCount) {
    const agentTotal = perAgentTotal.get(agentName) ?? 0;
    if (agentTotal < minSupport) continue;
    const agent = byName.get(agentName);
    const known = agent ? existingKeywords(agent) : new Set<string>();

    for (const [tok, inAgent] of counts) {
      if (known.has(tok)) continue;

      const pInAgent = inAgent / agentTotal;
      const globalCount = globalToken.get(tok) ?? 0;
      const otherCount = globalCount - inAgent;
      const otherTotal = grandTotal - agentTotal;
      // Smoothed baseline so a token seen only in this agent still gets finite lift.
      const pOther = (otherCount + 0.5) / (otherTotal + 1);
      const lift = pInAgent / pOther;

      if (lift >= minLift && inAgent >= minSupport) {
        proposals.push({
          agent: agentName,
          keyword: tok,
          lift: Number(lift.toFixed(2)),
          support: inAgent,
          suggestedWeight,
        });
      }
    }
  }

  proposals.sort((a, b) => b.lift - a.lift || b.support - a.support);
  return proposals;
}

/**
 * Fold accepted proposals into the registry as new `learned` signals (one
 * signal per agent, aggregating that agent's proposed keywords). Returns a NEW
 * registry with an incremented version. Pure.
 */
export function applyProposals(
  registry: Registry,
  proposals: SignalProposal[],
): Registry {
  if (proposals.length === 0) return registry;
  const next = JSON.parse(JSON.stringify(registry)) as Registry;
  const byName = new Map(next.agents.map((a) => [a.name, a]));
  const byAgent = new Map<string, SignalProposal[]>();
  for (const p of proposals) {
    const list = byAgent.get(p.agent) ?? [];
    list.push(p);
    byAgent.set(p.agent, list);
  }

  for (const [agentName, ps] of byAgent) {
    const agent = byName.get(agentName);
    if (!agent) continue;
    const id = `learned-v${next.version + 1}`;
    agent.signals.push({
      id,
      keywords: ps.map((p) => p.keyword),
      weight: ps[0]?.suggestedWeight ?? 1,
      learned: true,
    });
  }

  next.version = registry.version + 1;
  return next;
}
