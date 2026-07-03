// agentloop evaluation harness.
//
// Usage: node eval/harness.mjs <registry.json> <dataset.json>
//
// dataset.json = [{ "prompt": "...", "expect": "<agent-name>" | "skip" }, ...]
//
// Reports, as JSON:
//   - cold routing accuracy (out of the box, no learning)
//   - warm accuracy after N epochs of online weight adaptation
//   - warm+patterns accuracy after mining new signals then re-learning
//   - skip-gate precision (trivial reads correctly answered inline)
//   - the loop engine's convergence on a synthetic verify/retry task
import { readFileSync } from "node:fs";
import {
  parseRegistry, route, adapt, minePatterns, applyProposals, evolve, runLoop,
} from "../dist/index.js";

const [, , regPath, dataPath] = process.argv;
const registry = parseRegistry(readFileSync(regPath, "utf8"));
const dataset = JSON.parse(readFileSync(dataPath, "utf8"));

const routeCases = dataset.filter((d) => d.expect !== "skip");
const skipCases = dataset.filter((d) => d.expect === "skip");

let TS = 1;
function evaluate(reg) {
  let rc = 0, sc = 0;
  const misroutes = [];
  for (const { prompt, expect } of dataset) {
    const d = route(prompt, reg, { ts: TS++ });
    const got = d.mode === "skip" ? "skip" : d.chosen;
    if (expect === "skip") { if (got === "skip") sc++; }
    else if (got === expect) rc++;
    else misroutes.push({ prompt, expect, got });
  }
  return {
    routeAcc: routeCases.length ? +(100 * rc / routeCases.length).toFixed(1) : null,
    skipAcc: skipCases.length ? +(100 * sc / skipCases.length).toFixed(1) : null,
    misroutes,
  };
}

// Online learning: each epoch re-routes with the current registry, gets
// corrected against the ground truth, and adapts once. Mirrors real usage.
function learn(startReg, epochs) {
  let reg = startReg;
  for (let e = 0; e < epochs; e++) {
    const labeled = [];
    for (const { prompt, expect } of routeCases) {
      const d = route(prompt, reg, { ts: TS++ });
      const success = d.chosen === expect;
      labeled.push({
        decision: d,
        outcome: { decisionId: d.id, ts: TS++, success, correctedTo: success ? undefined : expect },
      });
    }
    reg = adapt(reg, labeled, { learningRate: 0.5 }).registry;
  }
  return reg;
}

// Labeled set from the cold pass, for pattern mining.
function coldLabeled(reg) {
  const labeled = [];
  for (const { prompt, expect } of routeCases) {
    const d = route(prompt, reg, { ts: TS++ });
    labeled.push({
      decision: d,
      outcome: { decisionId: d.id, ts: TS++, success: d.chosen === expect, correctedTo: d.chosen === expect ? undefined : expect },
    });
  }
  return labeled;
}

const cold = evaluate(registry);
const warmReg = learn(registry, 10);
const warm = evaluate(warmReg);

const proposals = minePatterns(registry, coldLabeled(registry), { minSupport: 2, minLift: 1.5 });
const minedReg = learn(applyProposals(registry, proposals), 10);
const mined = evaluate(minedReg);

// evolve(): one call that captures patterns from usage AND reweights. On cold /
// sparse registries this is what makes adaptation effective (see README).
const evolvedReg = evolve(registry, coldLabeled(registry), {
  mine: { minSupport: 2, minLift: 1.5 },
  adaptEpochs: 10,
}).registry;
const evolved = evaluate(evolvedReg);

// Loop-engine convergence: an agent that needs 4 attempts to satisfy a check.
let attemptsSeen = 0;
const loop = await runLoop("task", {
  async dispatch(ctx) { attemptsSeen = ctx.attempt; return ctx.attempt; },
  async verify(r) { return r >= 4 ? { ok: true } : { ok: false, feedback: `need >=4, got ${r}` }; },
}, { maxAttempts: 6 });

console.log(JSON.stringify({
  dataset: dataPath,
  counts: { routeCases: routeCases.length, skipCases: skipCases.length, agents: registry.agents.length },
  cold: { routeAcc: cold.routeAcc, skipAcc: cold.skipAcc },
  warm: { routeAcc: warm.routeAcc, skipAcc: warm.skipAcc },
  minedPlusWarm: { routeAcc: mined.routeAcc, skipAcc: mined.skipAcc },
  evolveOneCall: { routeAcc: evolved.routeAcc, skipAcc: evolved.skipAcc },
  liftFromLearning: cold.routeAcc == null ? null : +(warm.routeAcc - cold.routeAcc).toFixed(1),
  liftFromPatterns: +(mined.routeAcc - warm.routeAcc).toFixed(1),
  liftFromEvolve: cold.routeAcc == null ? null : +(evolved.routeAcc - cold.routeAcc).toFixed(1),
  patternsProposed: proposals.length,
  topProposals: proposals.slice(0, 6),
  remainingMisroutes: mined.misroutes,
  loopEngine: { converged: loop.accepted, attempts: loop.attempts, budget: 6 },
}, null, 2));
