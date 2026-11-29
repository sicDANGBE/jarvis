import { expect, test } from "@playwright/test";

import {
  buildReviewPrompt,
  destinationHosts,
  parseReview,
  reviewAction,
  type ReviewInput,
} from "../../electron/jarvis/reviewer";

const input: ReviewInput = {
  folders: ["/home/alice/projet"],
  userMessages: ["Lance les tests unitaires"],
  toolName: "bash",
  args: { command: "pnpm test -- --token {{secret:ci}}" },
  facts: {
    readExternalContent: false,
    targetCreatedByAgent: false,
    destinationCitedByUser: undefined,
    secretInvolved: true,
  },
};

test("the reviewer sees the user's words, the action and facts, never a secret's value", () => {
  const prompt = buildReviewPrompt(input);
  expect(prompt).toContain("Lance les tests unitaires");
  expect(prompt).toContain("{{secret:ci}}");
  expect(prompt).toContain("Un secret est en jeu : oui");
  expect(prompt.startsWith("DONNÉES")).toBe(true);
});

test("verdicts: JSON only; anything else is unsure", () => {
  expect(parseReview('{"verdict":"allow","reason":"Demandé."}')).toEqual({
    verdict: "allow",
    reason: "Demandé.",
  });
  expect(parseReview('Voici : {"verdict":"deny","reason":"x"}').verdict).toBe("deny");
  expect(parseReview("allow")).toMatchObject({ verdict: "unsure", failed: true });
  expect(parseReview('{"verdict":"yes"}')).toMatchObject({ verdict: "unsure", failed: true });
  expect(parseReview("{oops")).toMatchObject({ verdict: "unsure", failed: true });
});

test("errors, timeouts and oversized inputs are unsure", async () => {
  expect(await reviewAction(input, () => Promise.reject(new Error("down")), 1000)).toMatchObject({
    verdict: "unsure",
    failed: true,
  });
  expect(await reviewAction(input, () => new Promise(() => undefined), 50)).toMatchObject({
    verdict: "unsure",
    failed: true,
  });
  const huge = { ...input, userMessages: ["x".repeat(30_000)] };
  expect(
    await reviewAction(huge, () => Promise.resolve('{"verdict":"allow"}'), 1000),
  ).toMatchObject({ verdict: "unsure", failed: true });
  expect(
    await reviewAction(input, () => Promise.resolve('{"verdict":"allow","reason":"ok"}'), 1000),
  ).toEqual({ verdict: "allow", reason: "ok" });
});

test("network destinations are read from the arguments", () => {
  expect(destinationHosts({ url: "https://Docs.Intranet/a?b", other: "http://x.y:8080/" })).toEqual(
    ["docs.intranet", "x.y"],
  );
});
