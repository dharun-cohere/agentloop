import assert from "node:assert/strict";
import { test } from "node:test";
import { makeRegistry } from "../src/registry.js";
import { route } from "../src/router.js";
import { adapt } from "../src/learning/adapt.js";
import { applyProposals, minePatterns } from "../src/learning/patterns.js";
import type { AgentType } from "../src/types.js";
import type { LabeledDecision } from "../src/learning/store.js";

function baseAgents(): AgentType[] {
  return [
    {
      name: "builder",
      description: "builds",
      remit: "build",
      tools: ["Edit"],
      model: "sonnet",
      signals: [{ id: "b", keywords: ["build"], weight: 2 }],
    },
    {
      name: "reviewer",
      description: "reviews",
      remit: "review",
      tools: ["Read"],
      model: "sonnet",
      signals: [{ id: "r", keywords: ["review"], weight: 2 }],
    },
  ];
}

test("adapt reinforces confirmed-correct routes", () => {
  const reg = makeRegistry(baseAgents());
  const d = route("build the feature", reg, { ts: 1 });
  const labeled: LabeledDecision[] = [
    { decision: d, outcome: { decisionId: d.id, ts: 2, success: true } },
  ];
  const { registry: next, changes } = adapt(reg, labeled, { learningRate: 1, reward: 1 });
  assert.ok(changes.length > 0);
  const w = next.agents[0]!.signals[0]!.weight;
  assert.ok(w > 2, "builder signal weight should increase");
  assert.equal(next.version, reg.version + 1);
});

test("adapt penalizes wrong routes and rewards the correction", () => {
  const reg = makeRegistry(baseAgents());
  // Prompt fires BOTH signals so 'chosen' vs 'correctedTo' both have fired signals.
  const d = route("build and review it", reg, { ts: 1 });
  const labeled: LabeledDecision[] = [
    {
      decision: { ...d, chosen: "builder" },
      outcome: { decisionId: d.id, ts: 2, success: false, correctedTo: "reviewer" },
    },
  ];
  const { registry: next } = adapt(reg, labeled, { learningRate: 1, penalty: 1, reward: 1 });
  const builderW = next.agents[0]!.signals[0]!.weight;
  const reviewerW = next.agents[1]!.signals[0]!.weight;
  assert.ok(builderW < 2, "wrong agent weight should drop");
  assert.ok(reviewerW > 2, "corrected agent weight should rise");
});

test("minePatterns surfaces discriminative new tokens", () => {
  const reg = makeRegistry(baseAgents());
  const labeled: LabeledDecision[] = [];
  // Three confirmed reviewer prompts all mention "security" (not yet a signal).
  for (let i = 0; i < 3; i++) {
    const d = route(`review the security posture ${i}`, reg, { ts: i });
    labeled.push({ decision: d, outcome: { decisionId: d.id, ts: i, success: true } });
  }
  // Some builder noise.
  const b = route("build the widget", reg, { ts: 99 });
  labeled.push({ decision: b, outcome: { decisionId: b.id, ts: 99, success: true } });

  const proposals = minePatterns(reg, labeled, { minSupport: 3, minLift: 1.5 });
  assert.ok(proposals.some((p) => p.agent === "reviewer" && p.keyword === "security"));

  const next = applyProposals(reg, proposals);
  assert.equal(next.version, reg.version + 1);
  const reviewer = next.agents.find((a) => a.name === "reviewer")!;
  assert.ok(reviewer.signals.some((s) => s.learned && (s.keywords ?? []).includes("security")));
});
