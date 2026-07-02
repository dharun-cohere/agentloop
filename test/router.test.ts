import assert from "node:assert/strict";
import { test } from "node:test";
import { makeRegistry } from "../src/registry.js";
import { decisionId, route, scoreAgents } from "../src/router.js";
import type { AgentType } from "../src/types.js";

const agents: AgentType[] = [
  {
    name: "builder",
    description: "builds",
    remit: "build",
    tools: ["Edit"],
    model: "sonnet",
    signals: [{ id: "b", keywords: ["build", "implement"], weight: 2 }],
  },
  {
    name: "reviewer",
    description: "reviews",
    remit: "review",
    tools: ["Read"],
    model: "sonnet",
    signals: [{ id: "r", keywords: ["review", "audit"], weight: 2 }],
  },
];
const reg = makeRegistry(agents, { defaultAgent: "builder" });

test("routes to the highest-scoring agent", () => {
  const d = route("review this pull request", reg, { ts: 1000 });
  assert.equal(d.mode, "route");
  assert.equal(d.chosen, "reviewer");
});

test("skip prompts choose no agent", () => {
  const d = route("what is in this file?", reg, { ts: 1000 });
  assert.equal(d.mode, "skip");
  assert.equal(d.chosen, null);
});

test("falls back to defaultAgent when nothing scores", () => {
  const d = route("migrate the database schema", reg, { ts: 1000 });
  // 'migrate' routes (strong verb) but no signal fires -> default agent
  assert.equal(d.mode, "route");
  assert.equal(d.chosen, "builder");
});

test("scores are sorted descending", () => {
  const scores = scoreAgents("build and review", reg);
  assert.ok(scores[0]!.score >= scores[1]!.score);
});

test("decisionId is deterministic", () => {
  assert.equal(decisionId(1000, "hello"), decisionId(1000, "hello"));
  assert.notEqual(decisionId(1000, "hello"), decisionId(1000, "world"));
});
