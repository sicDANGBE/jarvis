import { join } from "node:path";
import type { CredentialStore } from "@earendil-works/pi-ai";
import {
  SessionManager,
  SettingsManager,
  createExtensionRuntime,
  createAgentSession,
  ModelRuntime,
  type CreateAgentSessionOptions,
  type ResourceLoader,
} from "@earendil-works/pi-coding-agent";
import { messageText } from "./session-supervisor-utils.js";

/**
 * A side conversation (decision D11): an in-memory pi session with no tools, so it has no access
 * to the workspace's files, seeded with an excerpt of the main conversation. It answers in
 * parallel without touching the main conversation's session.
 */
export interface SideConversation {
  /** Sends one question and resolves with the model's whole answer. */
  ask(question: string, signal?: AbortSignal): Promise<string>;
  dispose(): void;
}

export interface SideConversationOptions {
  readonly agentDir: string;
  /** Only used as the session's working directory; the session has no tools to read it. */
  readonly cwd: string;
  readonly systemPrompt: string;
  readonly credentialStore?: CredentialStore;
  readonly model?: { readonly provider: string; readonly modelId: string };
}

function resourceLoader(systemPrompt: string): ResourceLoader {
  return {
    getExtensions: () => ({ extensions: [], errors: [], runtime: createExtensionRuntime() }),
    getSkills: () => ({ skills: [], diagnostics: [] }),
    getPrompts: () => ({ prompts: [], diagnostics: [] }),
    getThemes: () => ({ themes: [], diagnostics: [] }),
    getAgentsFiles: () => ({ agentsFiles: [] }),
    getSystemPrompt: () => systemPrompt,
    getSystemPromptSource: () => undefined,
    getAppendSystemPrompt: () => [],
    getAppendSystemPromptSources: () => [],
    extendResources: () => {},
    reload: async () => {},
  };
}

function lastAssistant(messages: readonly unknown[]): Record<string, unknown> | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (
      typeof message === "object" &&
      message !== null &&
      (message as { role?: unknown }).role === "assistant"
    ) {
      return message as Record<string, unknown>;
    }
  }
  return undefined;
}

export async function createSideConversation(
  options: SideConversationOptions,
): Promise<SideConversation> {
  const modelRuntime = await ModelRuntime.create({
    ...(options.credentialStore
      ? { credentials: options.credentialStore }
      : { authPath: join(options.agentDir, "auth.json") }),
    modelsPath: join(options.agentDir, "models.json"),
    refreshOnCreate: false,
  });
  await modelRuntime.refresh({ allowNetwork: false });
  const createOptions: CreateAgentSessionOptions = {
    cwd: options.cwd,
    agentDir: options.agentDir,
    modelRuntime,
    resourceLoader: resourceLoader(options.systemPrompt),
    settingsManager: SettingsManager.inMemory({ compaction: { enabled: false } }),
    sessionManager: SessionManager.inMemory(),
    tools: [],
  };
  if (options.model) {
    const model = modelRuntime.getModel(options.model.provider, options.model.modelId);
    if (model) createOptions.model = model;
  }
  const { session } = await createAgentSession(createOptions);
  if (!session.model) {
    session.dispose();
    throw new Error("Aucun modèle disponible pour la conversation annexe.");
  }
  return {
    async ask(question, signal) {
      const abort = () => {
        session.abort().catch(() => undefined);
      };
      signal?.addEventListener("abort", abort, { once: true });
      try {
        await session.prompt(question, { source: "interactive" });
      } finally {
        signal?.removeEventListener("abort", abort);
      }
      const reply = lastAssistant(session.messages);
      if (!reply) throw new Error("La conversation annexe n'a pas répondu.");
      if (reply.stopReason === "error" && typeof reply.errorMessage === "string") {
        throw new Error(reply.errorMessage);
      }
      return messageText(reply);
    },
    dispose() {
      session.dispose();
    },
  };
}
