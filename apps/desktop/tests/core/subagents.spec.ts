import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import {
  startScriptedOpenAiServer,
  type ScriptedChatRequest,
  type ScriptedReply,
} from "../helpers/scripted-openai-server";

const lastUser = (request: ScriptedChatRequest) =>
  [...request.messages].reverse().find((message) => message.role === "user")?.content ?? "";
/** Tool results since the latest user message. */
const toolResults = (request: ScriptedChatRequest) => {
  const index = request.messages.map((message) => message.role).lastIndexOf("user");
  return request.messages.slice(index + 1).filter((message) => message.role === "tool");
};
// 1000 prompt and 500 completion tokens at $1000 and $2000 per million: $2.00 a reply.
const USAGE = { prompt: 1000, completion: 500 };

async function launch(
  name: string,
  script: (request: ScriptedChatRequest) => ScriptedReply,
  env = {},
) {
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const server = await startScriptedOpenAiServer(script);
  await seedAgentDir(agentDir, {
    withOpenAiAuth: false,
    withDefaultModel: false,
    enabledModels: ["scripted-test/scripted"],
  });
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "scripted-test",
      defaultModel: "scripted",
      enabledModels: ["scripted-test/scripted"],
    }),
  );
  await writeFile(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        "scripted-test": {
          baseUrl: server.baseUrl,
          api: "openai-completions",
          apiKey: "unused",
          models: [
            {
              id: "scripted",
              contextWindow: 100_000,
              maxTokens: 1_000,
              cost: { input: 1000, output: 2000, cacheRead: 0, cacheWrite: 0 },
            },
          ],
        },
      },
    }),
  );
  const workspace = await makeWorkspace(name);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: env,
  });
  return { harness, server, workspace };
}

// Issue #88: sub-agents run in the background; the parent keeps going and receives each report
// as a message; the bar shows each one's cost, tokens and cache rate; nesting stops at 2 levels.
test("three sub-agents run in parallel and report to a parent that never waits", async () => {
  test.setTimeout(240_000);
  const { harness, server } = await launch("subagents", (request) => {
    if (!request.toolNames.includes("read")) return { text: "Titled thread" };
    const user = lastUser(request);
    const results = toolResults(request);
    if (user.startsWith("Le sous-agent")) {
      const title = /« (.*?) »/.exec(user)?.[1] ?? "?";
      return { text: `Pris en compte : ${title}` };
    }
    if (user.includes("Lance trois sous-agents")) {
      const tasks = [
        "Sous-tâche A : compter les lignes",
        "Sous-tâche B : vérifier les dates",
        "Sous-tâche C : lister les clients",
      ];
      if (results.length < tasks.length) {
        return { tool: "create_child_thread", args: { prompt: tasks[results.length]! } };
      }
      return { text: "Trois sous-agents lancés, je continue." };
    }
    if (user.startsWith("Sous-tâche B")) {
      if (results.length === 0) {
        return { tool: "create_child_thread", args: { prompt: "Petite-fille B1 : relire" } };
      }
      return { text: "Rapport B : dates vérifiées.", usage: USAGE, delayMs: 4000 };
    }
    if (user.startsWith("Petite-fille B1")) {
      if (results.length === 0) {
        return {
          tool: "create_child_thread",
          args: { prompt: "Arrière-petite-fille : trop loin" },
        };
      }
      return {
        text: results[0]!.content.includes("level")
          ? "Rapport B1 : fait ici, sans aller plus loin."
          : "B1 inattendu",
        usage: USAGE,
      };
    }
    if (user.startsWith("Sous-tâche")) {
      return { text: `Rapport ${user.charAt(11)} : terminé.`, usage: USAGE, delayMs: 4000 };
    }
    return { text: "Plain answer" };
  });
  try {
    const window = await harness.firstWindow();
    const transcript = window.getByTestId("transcript");
    await createNamedThread(window, "Parent");
    const composer = window.getByTestId("composer");
    await composer.fill("Lance trois sous-agents en parallèle");
    await composer.press("Enter");

    // The parent ends its turn while its sub-agents still work.
    await expect(transcript).toContainText("Trois sous-agents lancés", { timeout: 60_000 });
    const bar = window.getByTestId("subagent-bar");
    await expect(bar).toContainText("sub-agent(s) in the background");
    await expect(
      bar.getByTestId("subagent-row").filter({ hasText: "Working" }).first(),
    ).toBeVisible();

    // Each report reaches the parent as a message, and the parent answers it.
    for (const letter of ["A", "B", "C"]) {
      await expect(transcript).toContainText(`Pris en compte : Sous-tâche ${letter}`, {
        timeout: 90_000,
      });
    }
    const reports = server.requests
      .map(lastUser)
      .filter((text) => text.startsWith("Le sous-agent « Sous-tâche"));
    expect(new Set(reports).size).toBe(3);
    expect(reports.find((text) => text.includes("Sous-tâche A"))).toContain(
      "<<<\nRapport A : terminé.\n>>>",
    );

    // The grandchild ran (2 levels); its own child was refused, so it did the work itself.
    const rows = bar.getByTestId("subagent-row");
    await expect(rows).toHaveCount(4);
    await expect(rows.filter({ hasText: "Petite-fille B1" })).toHaveAttribute(
      "style",
      /calc\(1 \*/,
    );
    await expect
      .poll(() => server.requests.some((request) => lastUser(request).startsWith("Arrière-petite")))
      .toBe(false);

    // Each sub-agent's cost is its session's cost: one reply of $2.00.
    const rowA = rows.filter({ hasText: "Sous-tâche A" });
    await expect(rowA).toContainText("Done, report sent");
    await expect(rowA.getByTestId("subagent-usage")).toHaveText("$2.00 · 2k tokens · cache 0%");
    const state = await getDesktopState(window);
    const childA = state.childThreadLinks.find((link) => link.title.startsWith("Sous-tâche A"))!;
    expect(
      state.sessionUsageBySession[`${childA.childWorkspaceId}:${childA.childSessionId}`]?.totals
        .cost,
    ).toBeCloseTo(2);
    await expect(window.getByTestId("subagent-total")).toHaveText("Total $8.00");
  } finally {
    await harness.close();
    await server.close();
  }
});

test("a sub-agent's approval request is answered from the parent thread", async () => {
  test.setTimeout(180_000);
  const { harness, server, workspace } = await launch(
    "subagents-approval",
    (request) => {
      if (!request.toolNames.includes("read")) return { text: "Titled thread" };
      const user = lastUser(request);
      const results = toolResults(request);
      if (user.startsWith("Le sous-agent")) return { text: "Compte rendu reçu." };
      if (user.includes("Délègue")) {
        return results.length === 0
          ? { tool: "create_child_thread", args: { prompt: "Sous-tâche : écrire un fichier" } }
          : { text: "Délégué." };
      }
      if (user.startsWith("Sous-tâche")) {
        return results.length === 0
          ? { tool: "bash", args: { command: "echo fait > preuve.txt" } }
          : { text: `Rapport : ${results[0]!.content.trim() || "commande lancée"}` };
      }
      return { text: "Plain answer" };
    },
    { JARVIS_APPROVAL_DEFAULT_MODE: "ask" },
  );
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Parent");
    const composer = window.getByTestId("composer");
    await composer.fill("Délègue l'écriture du fichier");
    await composer.press("Enter");
    // Starting a sub-agent is itself a write the user approves in the thread.
    const dialog = window.getByTestId("extension-dialog");
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await dialog.getByRole("button", { name: "Allow once" }).click();
    await expect(window.getByTestId("transcript")).toContainText("Délégué.", { timeout: 60_000 });

    // The child's command waits for the user: the question shows on the parent's bar.
    const bar = window.getByTestId("subagent-bar");
    const question = bar.getByRole("group");
    await expect(question).toBeVisible({ timeout: 60_000 });
    await expect(question).toContainText("Allow bash?");
    await question.getByRole("button", { name: "Allow once" }).click();
    await expect(question).toHaveCount(0);
    await expect(window.getByTestId("transcript")).toContainText("Compte rendu reçu.", {
      timeout: 60_000,
    });
    const report = server.requests
      .map(lastUser)
      .find((text) => text.startsWith("Le sous-agent « Sous-tâche"));
    expect(report).toContain("<<<\nRapport :");
    // The command ran after the approval, in the discussion's folder.
    expect((await readFile(join(workspace, "preuve.txt"), "utf8")).trim()).toBe("fait");
  } finally {
    await harness.close();
    await server.close();
  }
});
