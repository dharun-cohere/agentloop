/**
 * Directive construction — the text re-injected into context on every prompt.
 *
 * This is the "loop engineering" surface: rather than relying on a static
 * instruction the model may forget, the directive is regenerated from the live
 * registry each turn and placed back into context. It encodes the dispatch
 * policy AND the propose -> dispatch -> verify -> retry loop the main thread
 * should run.
 */

import type { Registry } from "../types.js";

export interface DirectiveOptions {
  /** Include the verify/retry loop guidance. Default true. */
  includeLoop?: boolean;
  /** Max verify->retry iterations to advertise. Default 2. */
  loopBudget?: number;
  /** Tag prefix shown in the injected text. Default "[agentloop]". */
  tag?: string;
}

/** Build the routing + loop directive for a registry. */
export function buildDirective(
  registry: Registry,
  opts: DirectiveOptions = {},
): string {
  const tag = opts.tag ?? "[agentloop]";
  const includeLoop = opts.includeLoop ?? true;
  const budget = opts.loopBudget ?? 2;

  const lines: string[] = [
    `${tag} Non-trivial request — route it, do not solo it.`,
    "Act as the DISPATCHER: do not do the substantive work in the main thread.",
    "1. Pick the best-fit specialist and invoke it via the Agent tool (subagent_type = a name below), handing off the full task and context.",
    "2. Multi-role request -> decompose, dispatch the parts in parallel, then integrate.",
    "3. A build goes to a builder, then to a reviewer before it is considered done.",
    "4. You remain the lead — a specialist's output is a draft until you have verified it.",
  ];

  if (includeLoop) {
    lines.push(
      "",
      `Loop (max ${budget} verify->retry cycles per task):`,
      "  a. PROPOSE  — restate the goal and the acceptance check before dispatching.",
      "  b. DISPATCH — hand off to the specialist.",
      "  c. VERIFY   — check the result against the acceptance check yourself.",
      `  d. RETRY    — if it fails, feed the specific gap back and re-dispatch, up to the budget; then escalate to the human instead of looping forever.`,
    );
  }

  lines.push("", "Roster (subagent_type -> remit):");
  const width = Math.max(...registry.agents.map((a) => a.name.length));
  for (const a of registry.agents) {
    lines.push(`- ${a.name.padEnd(width)} : ${a.description}`);
  }

  lines.push(
    "",
    "Trivial reads/calculations are exempt and never trigger this directive.",
  );

  return lines.join("\n");
}
