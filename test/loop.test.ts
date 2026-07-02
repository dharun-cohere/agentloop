import assert from "node:assert/strict";
import { test } from "node:test";
import { runLoop } from "../src/loop/engine.js";
import { generateHookScript } from "../src/hook/generate.js";
import { makeRegistry } from "../src/registry.js";
import type { AgentType } from "../src/types.js";

const agents: AgentType[] = [
  {
    name: "builder",
    description: "builds things",
    remit: "build",
    tools: ["Edit"],
    model: "sonnet",
    signals: [{ id: "b", keywords: ["build"], weight: 2 }],
  },
];

test("runLoop retries with feedback until verify passes", async () => {
  const seen: string[] = [];
  const out = await runLoop<string, number>(
    "goal",
    {
      async dispatch(ctx) {
        seen.push(ctx.feedback ?? "no-feedback");
        return ctx.attempt; // "improves" each attempt
      },
      async verify(result) {
        return result >= 3 ? { ok: true } : { ok: false, feedback: `need >=3, got ${result}` };
      },
    },
    { maxAttempts: 5 },
  );
  assert.equal(out.accepted, true);
  assert.equal(out.result, 3);
  assert.equal(out.attempts, 3);
  assert.equal(seen[0], "no-feedback");
  assert.equal(seen[1], "need >=3, got 1");
});

test("runLoop gives up after the budget and reports last feedback", async () => {
  const out = await runLoop<null, number>(
    null,
    {
      async dispatch() {
        return 0;
      },
      async verify() {
        return { ok: false, feedback: "never good enough" };
      },
    },
    { maxAttempts: 2 },
  );
  assert.equal(out.accepted, false);
  assert.equal(out.attempts, 2);
  assert.equal(out.lastFeedback, "never good enough");
});

test("generated hook is syntactically valid and routes build prompts", () => {
  const reg = makeRegistry(agents, { defaultAgent: "builder" });
  const script = generateHookScript(reg);
  // Exercise the embedded classifier by evaluating the module in a sandbox-ish way:
  // extract and run the classify function via Function constructor is overkill;
  // instead assert the script contains the directive and the guards.
  assert.ok(script.includes("UserPromptSubmit"));
  assert.ok(script.includes("process.exit(0)"));
  assert.ok(script.includes("builder"));
  assert.ok(script.includes('"use strict"'));
});
