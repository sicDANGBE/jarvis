import { expect, test } from "@playwright/test";

import { redactDeep } from "../../electron/jarvis/redact-deep";

test("the context panel masks the vault's values everywhere (issue #82)", () => {
  const redact = (text: string) => text.replaceAll("s3cr3t-value", "••••");
  const details = {
    tokens: 12,
    raw: {
      systemPrompt: "key s3cr3t-value",
      tools: [{ name: "fetch", parameters: { default: "s3cr3t-value" } }],
      messages: [{ role: "user", content: [{ type: "text", text: "use s3cr3t-value" }] }],
    },
  };
  const masked = redactDeep(details, redact);
  expect(JSON.stringify(masked)).not.toContain("s3cr3t-value");
  expect(masked.tokens).toBe(12);
  expect(masked.raw.messages[0]?.content[0]?.text).toBe("use ••••");
  // The original is left as it was.
  expect(details.raw.systemPrompt).toBe("key s3cr3t-value");
});
