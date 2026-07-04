/**
 * The triviality gate: decide whether a prompt is routed to a specialist or
 * answered inline by the main thread. Generalized from the hand-written
 * classifier in the Grapeworks dispatch-router hook.
 *
 * The rule is "route unless the prompt is clearly a short read or calculation".
 */

import type { Signal, TrivialityConfig } from "./types.js";

/**
 * Default triviality regexes. These mirror the battle-tested sources from the
 * original hook — a registry may override any of them.
 */
export const DEFAULT_TRIVIALITY: TrivialityConfig = {
  strong:
    "\\b(build|implement|creat\\w*|fix|fixes|fixing|refactor\\w*|deploy\\w*|migrat\\w*|delet\\w*|remov\\w*|configur\\w*|install\\w*|scaffold\\w*|integrat\\w*|reconcil\\w*|backfill\\w*|ship|merge|rebase|audit\\w*|review\\w*|research\\w*|investigat\\w*|design\\w*|debug\\w*|commit\\w*|push)\\b",
  leadRead:
    "^(read|show|display|print|cat|open|view|look\\s+(at|up)|list|ls|what(?:'s| is| are| was)|explain|describe|summari[sz]\\w*|tell me|how many|count|when|where|who|which|is|are|does|do|why)\\b",
  calc: "^(calculate|comput\\w*|convert|how much|=\\s*[-\\d(]|[-\\d.]+\\s*[+\\-*/^%])",
  action:
    "\\b(add|updat\\w*|chang\\w*|edit|writ\\w*|run|execut\\w*|set[\\s-]?up|generat\\w*|wir(e|ing)|optimi[sz]\\w*|test\\w*|plan\\w*|analy[sz]\\w*|draft\\w*|dispatch\\w*|rout(e|ing))\\b",
  shortLimit: 280,
};

/**
 * Classify a prompt as "route" or "skip".
 *
 * Order matters, exactly as in the source hook:
 *  1. empty / slash-command  -> skip
 *  2. strong build verb       -> route (even mid-sentence)
 *  3. leading read/calc, short-> skip
 *  4. softer action verb      -> route
 *  5. otherwise               -> cfg.fallback (default "route")
 */
export function classifyMode(
  prompt: string,
  cfg: TrivialityConfig = DEFAULT_TRIVIALITY,
): "route" | "skip" {
  const t = String(prompt ?? "").trim();
  if (!t || t.startsWith("/")) return "skip";

  if (new RegExp(cfg.strong, "i").test(t)) return "route";

  const lead = new RegExp(cfg.leadRead, "i");
  const calc = new RegExp(cfg.calc, "i");
  if ((lead.test(t) || calc.test(t)) && t.length < cfg.shortLimit) return "skip";

  if (new RegExp(cfg.action, "i").test(t)) return "route";

  return cfg.fallback ?? "route";
}

/** Escape a literal string for safe inclusion in a regex. */
export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Compile a signal to a case-insensitive RegExp. Cached on the signal object
 * via a WeakMap so repeated routing does not recompile.
 */
const cache = new WeakMap<Signal, RegExp>();
export function compileSignal(s: Signal): RegExp {
  const hit = cache.get(s);
  if (hit) return hit;

  let source: string;
  if (s.pattern != null && s.pattern !== "") {
    source = s.pattern;
  } else {
    const kw = (s.keywords ?? []).map(escapeRegex).join("|");
    source = kw ? `\\b(${kw})\\b` : "(?!)"; // empty -> never matches
  }
  if (s.anchored && !source.startsWith("^")) source = "^" + source;

  const re = new RegExp(source, "i");
  cache.set(s, re);
  return re;
}
