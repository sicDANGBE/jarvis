import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";

/** A LiteLLM-like gateway: model list, model limits and prices, the key's budget. */
async function startLiteLlm() {
  const server = createServer((request, response) => {
    const json = (body: unknown) => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (request.url === "/v1/models")
      return json({ data: [{ id: "mistral-large" }, { id: "qwen" }] });
    if (request.url === "/model/info") {
      return json({
        data: [
          {
            model_name: "mistral-large",
            model_info: {
              max_input_tokens: 131072,
              max_output_tokens: 8192,
              input_cost_per_token: 0.000002,
              output_cost_per_token: 0.000006,
              supports_vision: true,
            },
          },
        ],
      });
    }
    if (request.url === "/key/info") {
      return json({ info: { spend: 42, max_budget: 50, budget_duration: "30d" } });
    }
    response.writeHead(404);
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// Issue #58: behind LiteLLM, a model's limits and prices are filled in without typing; a model the
// gateway says nothing about is filled in by hand; the key's budget shows in Usage, with a warning.
test("model limits and prices from the gateway, typed by hand, and the key's budget", async () => {
  test.setTimeout(120_000);
  const gateway = await startLiteLlm();
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  await seedAgentDir(agentDir, { enabledModels: [] });
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [await makeWorkspace("model-limits")],
    scrubProviderEnv: true,
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await window.keyboard.press(desktopShortcut(","));
    await window.getByRole("button", { name: "Providers", exact: true }).click();
    await window.getByRole("button", { name: "Add endpoint", exact: true }).click();
    const dialog = window.getByTestId("custom-endpoint-dialog");
    await dialog.getByLabel("Provider ID").fill("agence-llm");
    await dialog.getByLabel("Base URL").fill(gateway.baseUrl);
    await dialog.getByLabel("API key").fill("sk-test-budget");
    await dialog.getByRole("button", { name: "Detect models", exact: true }).click();
    await dialog.getByLabel("Enable mistral-large", { exact: true }).check();
    await dialog.getByLabel("Enable qwen", { exact: true }).check();

    // Prefilled from the gateway.
    const mistral = dialog.getByTestId("model-details").filter({ hasText: "mistral-large" });
    await expect(mistral).toContainText("Limits and prices from the gateway");
    await expect(mistral.getByLabel("Context (tokens) — mistral-large")).toHaveValue("131072");
    await expect(mistral.getByLabel("Input ($/M tokens) — mistral-large")).toHaveValue("2");
    await expect(mistral.getByLabel("mistral-large reads images")).toBeChecked();
    // Typed by hand for the model the gateway says nothing about.
    const qwen = dialog.getByTestId("model-details").filter({ hasText: "qwen" });
    await qwen.getByLabel("Context (tokens) — qwen").fill("32768");
    await qwen.getByLabel("Max output (tokens) — qwen").fill("4096");
    await dialog.getByRole("button", { name: "Add endpoint", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    // In the connected providers, Jarvis's endpoint is edited here, not « outside ».
    const row = window.locator(".settings-row").filter({ hasText: "Custom endpoint · connected" });
    await expect(row).toContainText("agence-llm");
    await row.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(dialog.getByLabel("Provider ID")).toHaveValue("agence-llm");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    const models = (
      JSON.parse(await readFile(join(agentDir, "models.json"), "utf8")) as {
        providers: Record<string, { models: Record<string, unknown>[] }>;
      }
    ).providers["agence-llm"]!.models;
    expect(models.find((model) => model.id === "mistral-large")).toMatchObject({
      contextWindow: 131072,
      maxTokens: 8192,
      input: ["text", "image"],
      cost: { input: 2, output: 6, cacheRead: 0, cacheWrite: 0 },
    });
    expect(models.find((model) => model.id === "qwen")).toMatchObject({
      contextWindow: 32768,
      maxTokens: 4096,
    });

    // The key's budget, with a warning past 80 %.
    await window.getByRole("button", { name: "Back to app" }).click();
    await window.getByRole("button", { name: /^Account:/ }).click();
    await window.getByRole("menuitem", { name: "Usage" }).click();
    const budgets = window.getByTestId("provider-budgets");
    await expect(budgets).toContainText("agence-llm");
    await expect(budgets).toContainText("$42.00 of $50.00");
    await expect(budgets.getByRole("alert")).toContainText("84%");
  } finally {
    await harness.close();
    await gateway.close();
  }
});
