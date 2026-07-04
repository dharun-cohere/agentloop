import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyMode, compileSignal, DEFAULT_TRIVIALITY } from "../src/classifier.js";

test("empty and slash prompts skip", () => {
  assert.equal(classifyMode(""), "skip");
  assert.equal(classifyMode("   "), "skip");
  assert.equal(classifyMode("/help"), "skip");
});

test("strong build verbs always route", () => {
  assert.equal(classifyMode("implement the auth flow"), "route");
  assert.equal(classifyMode("read the plan and refactor X"), "route");
  assert.equal(classifyMode("please fix the failing test"), "route");
});

test("short leading reads are inline", () => {
  assert.equal(classifyMode("what is this function?"), "skip");
  assert.equal(classifyMode("list the files in src"), "skip");
  assert.equal(classifyMode("explain dispatcher.md"), "skip");
});

test("'what does X' is NOT treated as a trivial read (matches source hook)", () => {
  // The read-verb group only covers what's/is/are/was — 'what does' falls through
  // to the default and routes, exactly as the original dispatch-router does.
  assert.equal(classifyMode("what does this function do?"), "route");
});

test("calculations are inline", () => {
  assert.equal(classifyMode("calculate 2 + 2"), "skip");
  assert.equal(classifyMode("how much is 5 * 7"), "skip");
});

test("softer action verbs route", () => {
  assert.equal(classifyMode("update the readme with usage"), "route");
  assert.equal(classifyMode("set up the CI pipeline"), "route");
});

test("a long read still routes", () => {
  const long = "explain " + "x".repeat(300);
  assert.equal(classifyMode(long), "route");
});

test("compileSignal builds whole-word keyword regex", () => {
  const re = compileSignal({ id: "s", keywords: ["deploy", "ci"], weight: 1 });
  assert.ok(re.test("please deploy now"));
  assert.ok(!re.test("decisive")); // 'ci' must be a whole word, not a substring
});

test("compileSignal honors anchored", () => {
  const re = compileSignal({ id: "s", keywords: ["review"], weight: 1, anchored: true });
  assert.ok(re.test("review this diff"));
  assert.ok(!re.test("please review this diff"));
});

test("triviality fallback flips the unmatched default to inline", () => {
  const inlineBiased = { ...DEFAULT_TRIVIALITY, fallback: "skip" as const };
  // No rule matches this prompt: default config routes, fallback=skip answers inline.
  assert.equal(classifyMode("what does this function do?"), "route");
  assert.equal(classifyMode("what does this function do?", inlineBiased), "skip");
  // Strong verbs still route regardless of the fallback.
  assert.equal(classifyMode("fix the login bug", inlineBiased), "route");
  // Explicit fallback="route" matches the default behavior.
  const routeBiased = { ...DEFAULT_TRIVIALITY, fallback: "route" as const };
  assert.equal(classifyMode("what does this function do?", routeBiased), "route");
});
