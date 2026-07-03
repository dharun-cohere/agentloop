import assert from "node:assert/strict";
import { test } from "node:test";
import { makeRegistry } from "../src/registry.js";
import { route } from "../src/router.js";
import { adapt } from "../src/learning/adapt.js";
import { evolve } from "../src/learning/evolve.js";
import type { AgentType } from "../src/types.js";
import type { LabeledDecision } from "../src/learning/store.js";

// A deliberately SPARSE registry: each agent has one thin signal that does NOT
// cover the vocabulary of most prompts. This is the cold-start case where plain
// adapt() flatlines.
function sparseAgents(): AgentType[] {
  return [
    {
      name: "billing",
      description: "billing",
      remit: "billing",
      tools: ["Read"],
      model: "sonnet",
      signals: [{ id: "bi", keywords: ["refund"], weight: 2 }],
    },
    {
      name: "technical",
      description: "tech support",
      remit: "tech",
      tools: ["Read"],
      model: "sonnet",
      signals: [{ id: "t", keywords: ["airflow"], weight: 2 }],
    },
  ];
}

// Prompts whose correct-agent keyword ("charge" for billing) is NOT in any
// signal, so nothing fires for the correct agent under the sparse registry.
function usage(reg: ReturnType<typeof makeRegistry>): LabeledDecision[] {
  const rows: Array<[string, string]> = [
    ["you double charged my card again", "billing"],
    ["there is a duplicate charge on my statement", "billing"],
    ["i was charged twice for one order", "billing"],
    ["the sync job crashed overnight", "technical"],
    ["the nightly sync job is failing", "technical"],
    ["sync job keeps crashing on startup", "technical"],
  ];
  return rows.map(([prompt, correct], i) => {
    const d = route(prompt, reg, { ts: i + 1 });
    const success = d.chosen === correct;
    return {
      decision: d,
      outcome: {
        decisionId: d.id,
        ts: i + 1,
        success,
        correctedTo: success ? undefined : correct,
      },
    };
  });
}

function accuracy(reg: ReturnType<typeof makeRegistry>, rows: Array<[string, string]>): number {
  let ok = 0;
  for (const [prompt, correct] of rows) {
    const d = route(prompt, reg, { ts: 1 });
    if (d.chosen === correct) ok++;
  }
  return ok / rows.length;
}

const TEST: Array<[string, string]> = [
  ["please refund the extra charge", "billing"],
  ["i see a charge i did not make", "billing"],
  ["the etl job crashed", "technical"],
  ["airflow job failing at midnight", "technical"],
];

test("plain adapt flatlines on a sparse registry (regression witness)", () => {
  const reg = makeRegistry(sparseAgents());
  const before = accuracy(reg, TEST);
  let cur = reg;
  for (let e = 0; e < 10; e++) cur = adapt(cur, usage(cur), { learningRate: 0.5 }).registry;
  const after = accuracy(cur, TEST);
  // adapt has no fired signal for the correct agent on uncovered prompts -> no lift.
  assert.equal(after, before, "adapt should not move accuracy on a sparse registry");
});

test("evolve captures patterns from usage, then adapt makes it stick", () => {
  const reg = makeRegistry(sparseAgents());
  const before = accuracy(reg, TEST);
  const { registry: grown, captured } = evolve(reg, usage(reg), {
    mine: { minSupport: 2, minLift: 1.5 },
    adaptEpochs: 5,
  });
  const after = accuracy(grown, TEST);

  assert.ok(captured.length > 0, "evolve should capture new signals from usage");
  assert.ok(after > before, "evolve should lift accuracy where plain adapt could not");
  // A charge-related token should have been auto-captured for billing.
  const billing = grown.agents.find((a) => a.name === "billing")!;
  assert.ok(
    billing.signals.some(
      (s) => s.learned && (s.keywords ?? []).some((k) => k.startsWith("charg")),
    ),
    "billing should gain a learned charge-stem signal",
  );
});

test("evolve with mine:false degrades to plain multi-epoch adapt", () => {
  const reg = makeRegistry(sparseAgents());
  const { captured } = evolve(reg, usage(reg), { mine: false, adaptEpochs: 3 });
  assert.equal(captured.length, 0, "no capture when mining is disabled");
});
