import { appendFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

async function useScriptedModel(agentDir: string, baseUrl: string): Promise<void> {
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
          baseUrl,
          api: "openai-completions",
          apiKey: "unused",
          models: [{ id: "scripted", contextWindow: 100_000, maxTokens: 1_000 }],
        },
      },
    }),
  );
}

// The agent follows a job by itself: it starts a watch without approval, a line in the log wakes
// it in the same discussion, and the user can stop a watch from there.
test("the agent starts a watch alone, reacts to an event and stops it; the user can stop one", async () => {
  test.setTimeout(180_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspace = await makeWorkspace("watches");
  const log = join(workspace, "envoi.log");
  await writeFile(log, "12 vidéos envoyées\n");
  const server = await startScriptedOpenAiServer((request) => {
    const last = request.messages.at(-1)!;
    const user = [...request.messages].reverse().find((entry) => entry.role === "user")!.content;
    if (!request.toolNames.includes("start_watch")) return { text: "Titled thread" };
    if (last.role === "tool") {
      if (last.content.includes("started")) return { text: "Je suis l'envoi, vous pouvez partir." };
      return { text: "Envoi terminé : je n'ai plus rien à suivre." };
    }
    if (user.startsWith("[Veille Jarvis]")) {
      return { tool: "stop_watch", args: { watch_id: /watch_id ([0-9a-f-]{36})/.exec(user)![1]! } };
    }
    return {
      tool: "start_watch",
      args: {
        title: "Envoi des vidéos",
        instruction: "Vérifie que tout est envoyé.",
        path: "envoi.log",
        contains: ["TERMINÉ"],
        max_hours: 2,
      },
    };
  });
  await useScriptedModel(agentDir, server.baseUrl);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    testMode: "background",
    // « Demander »: a watch still starts without a request.
    envOverrides: { JARVIS_APPROVAL_DEFAULT_MODE: "ask", JARVIS_UI_LOCALE: undefined },
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Envoi");
    const composer = window.getByTestId("composer");
    const transcript = window.getByTestId("transcript");
    const bar = window.getByTestId("watch-bar");

    await composer.fill("Suis l'envoi des vidéos tout seul");
    await composer.press("Enter");
    await expect(transcript).toContainText("vous pouvez partir", { timeout: 30_000 });
    await expect(bar).toContainText("Jarvis suit « Envoi des vidéos »");
    if (process.env.JARVIS_WATCH_SCREENSHOT) {
      await window.screenshot({ path: `${process.env.JARVIS_WATCH_SCREENSHOT}-suivi.png` });
    }

    // Nobody types: the log alone wakes the agent, which reports and ends its watch.
    await appendFile(log, "TERMINÉ\n");
    await expect(transcript).toContainText("je n'ai plus rien à suivre", { timeout: 30_000 });
    await expect(transcript).toContainText("Le texte « TERMINÉ » est apparu");
    await expect(bar).toHaveCount(0);

    await composer.fill("Suis le prochain envoi");
    await composer.press("Enter");
    await expect(bar).toBeVisible({ timeout: 30_000 });
    await bar.getByRole("button", { name: "Arrêter la veille « Envoi des vidéos »" }).click();
    await expect(bar).toHaveCount(0);
  } finally {
    await harness.close();
    await server.close();
  }
});

// The user approves one exact repair when the watch starts; nobody answers afterwards, and the
// command still runs outside the sandbox at the wake. Another one would wait for them.
test("a repair approved in advance runs at the wake, with nobody there", async () => {
  test.setTimeout(180_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspace = await makeWorkspace("watch-repair");
  const log = join(workspace, "envoi.log");
  const script = join(workspace, "reprise.sh");
  await writeFile(log, "12 vidéos envoyées\n");
  await writeFile(script, "echo relance-$((40+2))\n");
  const command = `bash ${script}`;
  const outputs: string[] = [];
  const server = await startScriptedOpenAiServer((request) => {
    const last = request.messages.at(-1)!;
    const user = [...request.messages].reverse().find((entry) => entry.role === "user")!.content;
    if (!request.toolNames.includes("start_watch")) return { text: "Titled thread" };
    const woken = user.startsWith("[Veille Jarvis]");
    if (last.role === "tool") {
      outputs.push(last.content);
      if (!woken) return { text: "Je suis l'envoi, vous pouvez partir." };
      return last.content.includes("relance-42")
        ? { tool: "host_command", args: { command: `${command} --force`, reason: "Forcer" } }
        : { text: "Envoi relancé." };
    }
    if (woken) return { tool: "host_command", args: { command, reason: "Relancer l'envoi" } };
    return {
      tool: "start_watch",
      args: {
        title: "Envoi des vidéos",
        instruction: "Si une erreur 502 arrive, relance l'envoi.",
        path: "envoi.log",
        contains: ["502"],
        max_hours: 2,
        repair_command: command,
        repair_outside_sandbox: true,
      },
    };
  });
  await useScriptedModel(agentDir, server.baseUrl);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    testMode: "background",
    envOverrides: {
      JARVIS_APPROVAL_DEFAULT_MODE: "ask",
      JARVIS_APPROVAL_TIMEOUT_MS: "8000",
      JARVIS_UI_LOCALE: undefined,
    },
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Envoi");
    const composer = window.getByTestId("composer");
    const transcript = window.getByTestId("transcript");
    const bar = window.getByTestId("watch-bar");
    const card = window.getByTestId("extension-dialog");

    await composer.fill("Suis l'envoi et relance-le s'il casse");
    await composer.press("Enter");
    await expect(card).toContainText(command, { timeout: 30_000 });
    await expect(card).toContainText("hors du bac à sable");
    await expect(card.getByRole("button", { name: /Toujours/ })).toHaveCount(0);
    if (process.env.JARVIS_WATCH_SCREENSHOT) {
      await window.screenshot({ path: `${process.env.JARVIS_WATCH_SCREENSHOT}-accord.png` });
    }
    await card.getByRole("button", { name: "Autoriser pendant la veille" }).click();
    await expect(transcript).toContainText("vous pouvez partir", { timeout: 30_000 });
    await expect(bar).toContainText("encore 10 fois");
    await expect(bar).toContainText(command);
    if (process.env.JARVIS_WATCH_SCREENSHOT) {
      await window.screenshot({ path: `${process.env.JARVIS_WATCH_SCREENSHOT}-veille.png` });
    }

    // Nobody clicks any more.
    await appendFile(log, "HTTP 502\n");
    await expect(transcript).toContainText("Envoi relancé.", { timeout: 60_000 });
    expect(outputs[1]).toContain("relance-42");
    expect(outputs[2]).toContain("Personne n'a répondu");
    await expect(bar).toContainText("encore 9 fois");
  } finally {
    await harness.close();
    await server.close();
  }
});
