import assert from "node:assert/strict";
import test from "node:test";
import { CONTEXT_PART_KINDS, estimateParts, scaleParts } from "../dist/session-context.js";

const source = {
  systemPrompt: [
    "You are Jarvis.",
    "<project_context>\nAlways answer in French.\n</project_context>",
    "<skills>\n<available_skills><skill><name>excel</name></skill></available_skills>\n</skills>",
  ].join("\n"),
  tools: [{ name: "read", description: "Read a file", parameters: { type: "object" } }],
  messages: [
    { role: "system", content: "replayed system prompt, counted once" },
    {
      role: "user",
      content: [
        { type: "text", text: "Voici le plan" },
        { type: "image", data: "aGVsbG8=", mimeType: "image/png" },
      ],
      timestamp: 1,
    },
    {
      role: "assistant",
      content: [{ type: "text", text: "Je le lis." }],
      timestamp: 2,
    },
    {
      role: "toolResult",
      toolCallId: "c1",
      toolName: "read",
      content: [{ type: "text", text: "x".repeat(4000) }],
      timestamp: 3,
    },
    { role: "compactionSummary", summary: "Earlier, the user asked for a budget.", timestamp: 0 },
  ],
};

await test("each source of the context is estimated on its own (issue #82)", () => {
  const parts = estimateParts(source);
  assert.ok(parts.memory > 0, "project instructions are memory");
  assert.ok(parts.skills > 0, "the skills section is its own part");
  assert.ok(parts.system > 0);
  assert.ok(parts.tools > 0);
  assert.ok(parts.messages > 0);
  assert.ok(parts.attachments > 0, "an image is an attachment, not a message");
  assert.ok(parts.toolResults >= 1000, "tool outputs are their own part");
  assert.ok(parts.summary > 0);
});

await test("the parts add up to exactly the gauge's count", () => {
  const estimates = estimateParts(source);
  for (const total of [0, 1, 7, 1234, 108_000, 127_999]) {
    const parts = scaleParts(estimates, total);
    assert.deepEqual(
      parts.map((part) => part.kind),
      CONTEXT_PART_KINDS,
    );
    assert.equal(
      parts.reduce((sum, part) => sum + part.tokens, 0),
      total,
    );
    assert.ok(parts.every((part) => Number.isInteger(part.tokens) && part.tokens >= 0));
  }
  // The shares follow the estimates.
  const parts = scaleParts(estimates, 100_000);
  const toolResults = parts.find((part) => part.kind === "toolResults")!.tokens;
  const messages = parts.find((part) => part.kind === "messages")!.tokens;
  assert.ok(toolResults > messages);
});

await test("an empty estimate still adds up", () => {
  const empty = Object.fromEntries(CONTEXT_PART_KINDS.map((kind) => [kind, 0]));
  const parts = scaleParts(empty as never, 500);
  assert.equal(
    parts.reduce((sum, part) => sum + part.tokens, 0),
    500,
  );
});
