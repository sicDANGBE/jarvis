import test from "node:test";
import assert from "node:assert/strict";
import { partialToolText } from "../dist/session-supervisor.js";

// A tool's progress update (`onUpdate`) reaches the tool card as text (team mode, issue #98).
await test("a tool's progress update gives its text", () => {
  assert.equal(partialToolText("50 %"), "50 %");
  assert.equal(
    partialToolText({
      content: [
        { type: "text", text: "1. Tableurs : en cours" },
        { type: "image", data: "…" },
        { type: "text", text: "2. Documents : en attente" },
      ],
      details: {},
    }),
    "1. Tableurs : en cours\n2. Documents : en attente",
  );
  assert.equal(partialToolText({ content: [] }), undefined);
  assert.equal(partialToolText(0.5), undefined);
  assert.equal(partialToolText(null), undefined);
  const long = partialToolText("x".repeat(5000) + "fin");
  assert.equal(long?.length, 2001);
  assert.ok(long?.startsWith("…") && long.endsWith("fin"));
});
