import assert from "node:assert/strict";
import test from "node:test";
import { turnStatsFromBranch } from "../dist/session-usage.js";

const usage = (input: number, output: number, cacheRead: number, cost: number) => ({
  input,
  output,
  cacheRead,
  cacheWrite: 0,
  totalTokens: input + output + cacheRead,
  cost: { total: cost },
});

await test("sums each turn's replies, tool calls and duration (issue #24)", () => {
  const stats = turnStatsFromBranch([
    { type: "message", id: "u1", message: { role: "user", content: "a", timestamp: 1_000 } },
    {
      type: "message",
      id: "a1",
      message: {
        role: "assistant",
        provider: "agence",
        model: "m1",
        timestamp: 2_000,
        usage: usage(100, 20, 50, 0.01),
        content: [{ type: "toolCall", id: "t1", name: "read", arguments: {} }],
      },
    },
    { type: "message", id: "r1", message: { role: "toolResult", toolCallId: "t1" } },
    {
      type: "message",
      id: "a2",
      message: {
        role: "assistant",
        provider: "agence",
        model: "m1",
        timestamp: 4_500,
        usage: usage(200, 30, 100, 0.02),
        content: [{ type: "text", text: "ok" }],
      },
    },
    { type: "model_change", id: "x" },
    { type: "message", id: "u2", message: { role: "user", content: "b", timestamp: 9_000 } },
  ]);
  assert.equal(stats.length, 2);
  assert.deepEqual(stats[0], {
    userMessageId: "u1",
    provider: "agence",
    model: "m1",
    tokens: { input: 300, output: 50, cacheRead: 150, cacheWrite: 0 },
    costUsd: 0.03,
    toolCalls: 1,
    durationMs: 3_500,
  });
  assert.equal(stats[1]?.userMessageId, "u2");
  assert.equal(stats[1]?.durationMs, undefined);
  assert.equal(stats[1]?.toolCalls, 0);
});
