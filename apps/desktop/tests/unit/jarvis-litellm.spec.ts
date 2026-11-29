import { expect, test } from "@playwright/test";

import {
  liteLlmRoute,
  parseLiteLlmKeyInfo,
  parseLiteLlmModelInfo,
} from "../../electron/jarvis/litellm";

test("LiteLLM /model/info gives limits, prices per million tokens and capabilities (issue #58)", () => {
  const details = parseLiteLlmModelInfo({
    data: [
      {
        model_name: "mistral-large",
        model_info: {
          max_input_tokens: 131072,
          max_output_tokens: 8192,
          input_cost_per_token: 0.000002,
          output_cost_per_token: 0.000006,
          cache_read_input_token_cost: 0.0000002,
          supports_vision: false,
          supports_reasoning: true,
        },
      },
      { model_name: "embeddings", model_info: { mode: "embedding" } },
      { model_name: "no-info" },
    ],
  });
  expect(details).toEqual({
    "mistral-large": {
      contextWindow: 131072,
      maxTokens: 8192,
      images: false,
      reasoning: true,
      cost: { input: 2, output: 6, cacheRead: 0.2, cacheWrite: 0 },
    },
  });
  expect(parseLiteLlmModelInfo({ data: [{ id: "x" }] })).toEqual({});
  expect(parseLiteLlmModelInfo("not json")).toEqual({});
});

test("LiteLLM /key/info gives the key's spend and budget", () => {
  expect(
    parseLiteLlmKeyInfo({
      key: "sk-…",
      info: {
        spend: 42.5,
        max_budget: 50,
        budget_duration: "30d",
        budget_reset_at: "2026-12-01T00:00:00Z",
      },
    }),
  ).toEqual({ spendUsd: 42.5, maxBudgetUsd: 50, period: "30d", resetsAt: "2026-12-01T00:00:00Z" });
  expect(parseLiteLlmKeyInfo({ info: { spend: 3 } })).toEqual({ spendUsd: 3 });
  expect(parseLiteLlmKeyInfo({ data: [] })).toBeUndefined();
});

test("management routes sit beside /v1", () => {
  expect(liteLlmRoute("https://llm.agence/v1/", "/model/info")).toEqual([
    "https://llm.agence/model/info",
    "https://llm.agence/v1/model/info",
  ]);
  expect(liteLlmRoute("https://llm.agence", "/key/info")).toEqual(["https://llm.agence/key/info"]);
});
