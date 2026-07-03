/**
 * agentloop — adaptive multi-agent orchestration.
 *
 * Public API barrel. Import from "agentloop":
 *
 *   import { route, makeRegistry, adapt, minePatterns, buildDirective } from "agentloop";
 */

export type {
  AgentScore,
  AgentType,
  ClassifyMode,
  Outcome,
  Registry,
  RouteDecision,
  Signal,
  SignalProposal,
  TrivialityConfig,
} from "./types.js";

export { DEFAULT_TRIVIALITY, classifyMode, compileSignal, escapeRegex } from "./classifier.js";
export { decisionId, fnv1a, route, scoreAgents } from "./router.js";
export type { RouteOptions } from "./router.js";
export {
  makeRegistry,
  parseRegistry,
  serializeRegistry,
  validateRegistry,
} from "./registry.js";
export type { ValidationIssue } from "./registry.js";

// Learning
export { adapt, MAX_WEIGHT, MIN_WEIGHT } from "./learning/adapt.js";
export type { AdaptOptions, AdaptResult } from "./learning/adapt.js";
export { applyProposals, minePatterns, tokenize } from "./learning/patterns.js";
export type { MineOptions } from "./learning/patterns.js";
export { evolve } from "./learning/evolve.js";
export type { EvolveOptions, EvolveResult } from "./learning/evolve.js";
export {
  appendDecision,
  appendOutcome,
  labeledDecisions,
  readDecisions,
  readOutcomes,
  storePaths,
} from "./learning/store.js";
export type { LabeledDecision, StorePaths } from "./learning/store.js";

// Loop engineering
export { buildDirective } from "./loop/directive.js";
export type { DirectiveOptions } from "./loop/directive.js";
export { runLoop } from "./loop/engine.js";
export type {
  LoopContext,
  LoopHooks,
  LoopOptions,
  LoopOutcome,
  Verdict,
} from "./loop/engine.js";

// Hook generation
export { generateHookScript, generateSettingsSnippet } from "./hook/generate.js";
