/**
 * Core data model for agentloop.
 *
 * Everything here is plain data. The pure modules (classifier, router, adapt,
 * patterns) operate over these shapes and never touch the filesystem or the
 * clock — timestamps and ids are supplied by the caller so routing is
 * deterministic and testable.
 */

/** Whether a prompt should be routed to a specialist or handled inline. */
export type ClassifyMode = "route" | "skip";

/**
 * A weighted cue that a given agent type should handle a prompt.
 *
 * Provide either a raw `pattern` (a JS regex source) or a `keywords` list
 * (compiled to a case-insensitive whole-word alternation). `weight` is the
 * score contributed to the owning agent when the signal matches; adaptation
 * nudges this value over time.
 */
export interface Signal {
  /** Stable id, unique within its agent type. Used by adaptation + logs. */
  id: string;
  /** Raw regex source. Mutually exclusive with `keywords`. */
  pattern?: string;
  /** Convenience: compiled to `\b(a|b|c)\b`. Mutually exclusive with `pattern`. */
  keywords?: string[];
  /** Score added to the agent when this matches. Kept >= MIN_WEIGHT by adapt(). */
  weight: number;
  /** If true, the pattern must match at the start of the prompt. */
  anchored?: boolean;
  /** Set when the signal was proposed by the pattern miner rather than hand-authored. */
  learned?: boolean;
}

/** A specialist agent type: its remit, its hard tool limits, and its cues. */
export interface AgentType {
  /** subagent_type name, e.g. "data-engineer". */
  name: string;
  /** One-line description for humans and directive text. */
  description: string;
  /** Longer remit / scope statement. */
  remit: string;
  /** Restricted tool allowlist — the real enforcement boundary. */
  tools: string[];
  /** Model to run this agent under, e.g. "sonnet". */
  model: string;
  /** Higher wins ties between equal scores. Default 0. */
  priority?: number;
  /** Weighted classification cues. */
  signals: Signal[];
}

/** Regex sources driving the route-vs-skip triviality gate. */
export interface TrivialityConfig {
  /** Strong build/change verbs (whole word, anywhere) — always route. */
  strong: string;
  /** Leading read/lookup verbs (anchored) — skip if the prompt is short. */
  leadRead: string;
  /** Leading calculation cues (anchored) — skip if short. */
  calc: string;
  /** Softer action verbs (anywhere) — route. */
  action: string;
  /** Length under which a leading-read/calc prompt is handled inline. */
  shortLimit: number;
  /**
   * Mode when no rule matches. Default "route" (dispatch-biased, as in the
   * original hook). Set "skip" for interactive sessions where over-dispatch
   * on simple asks is worse than under-dispatch.
   */
  fallback?: ClassifyMode;
}

/** A complete orchestration policy. */
export interface Registry {
  /** Bumped every time adaptation rewrites weights. */
  version: number;
  triviality: TrivialityConfig;
  agents: AgentType[];
  /** Fallback agent when mode="route" but nothing scores > 0. */
  defaultAgent?: string;
}

/** One agent's computed score for a prompt. */
export interface AgentScore {
  agent: string;
  score: number;
  /** ids of the signals that matched. */
  matched: string[];
}

/** The result of routing a single prompt. */
export interface RouteDecision {
  id: string;
  /** Caller-supplied epoch millis. */
  ts: number;
  prompt: string;
  mode: ClassifyMode;
  /** Agent name, or null when mode="skip" (handled inline). */
  chosen: string | null;
  /** All agents, highest score first. */
  scores: AgentScore[];
  registryVersion: number;
}

/** Feedback on a past decision, used by the learning loop. */
export interface Outcome {
  decisionId: string;
  ts: number;
  /** Did the chosen agent handle it well? */
  success: boolean;
  /** The agent it SHOULD have gone to, when success is false. */
  correctedTo?: string | null;
  note?: string;
}

/** A new-signal suggestion emitted by the pattern miner. */
export interface SignalProposal {
  agent: string;
  keyword: string;
  /** How much more likely this token is in prompts for `agent` vs the rest. */
  lift: number;
  /** Number of decisions supporting the proposal. */
  support: number;
  suggestedWeight: number;
}
