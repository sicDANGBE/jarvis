import { defineFacet } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { Type } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerDesktopView } from "@jarvis/extension-ui";
import { Git, initialState, type GitAction, type GitState } from "./contract.ts";
import { Repository } from "./repository.ts";

const LABELS: Record<GitAction["type"], string> = {
  refresh: "Lecture du dépôt",
  stage: "Mise à jour de l'index",
  commit: "Validation",
  fetch: "Vérification du dépôt distant",
  pull: "Récupération",
  push: "Envoi",
  switch: "Changement de branche",
  create: "Création de la branche",
  suggest: "Demande à l'agent",
};

/**
 * The folder's Git work in a side panel: stage, commit, pull, push, branches and history, with the
 * user's own `git`. The panel confirms before anything leaves the computer; the agent can only
 * suggest a message, never commit or push through this package.
 */
export default function gitExtension(pi: ExtensionAPI): void {
  let cwd: string | null = null;
  let snapshot = initialState();
  let lifetime = new AbortController();
  let queue: Promise<void> = Promise.resolve();
  const listeners = new Set<(state: GitState) => void>();
  const publish = (change: Partial<GitState>) => {
    snapshot = { ...snapshot, ...change };
    for (const listener of listeners) listener(snapshot);
  };

  const perform = async (action: GitAction): Promise<void> => {
    if (!cwd) throw new Error("La discussion est encore en cours de chargement.");
    const signal = lifetime.signal;
    const repository = new Repository(cwd, signal);
    publish({ busy: LABELS[action.type], error: null, notice: null });
    let notice: string | null = null;
    let failure: string | null = null;
    try {
      if (action.type === "stage") await repository.stage(action.paths, action.staged);
      else if (action.type === "commit") {
        await repository.commit(action.message);
        publish({ suggestion: null });
        notice = "Commit créé.";
      } else if (action.type === "fetch") await repository.fetch();
      else if (action.type === "pull") {
        await repository.pull();
        notice = "Votre branche est à jour.";
      } else if (action.type === "push") {
        await repository.push();
        notice = "Branche envoyée.";
      } else if (action.type === "switch") await repository.switchTo(action.branch);
      else if (action.type === "create") await repository.create(action.branch);
      else if (action.type === "suggest") {
        const summary = await repository.stagedSummary();
        pi.sendUserMessage(
          [
            "Propose un message de commit pour les modifications indexées de ce dépôt.",
            "Lis-les avec `git diff --cached`, suis le style des commits récents (`git log -5`), puis appelle l'outil git_propose_message. Ne valide et n'envoie rien.",
            `Fichiers :\n${summary}`,
          ].join("\n\n"),
          { deliverAs: "followUp" },
        );
        notice = "L'agent prépare un message dans la discussion.";
      }
    } catch (error) {
      if (signal.aborted) return;
      failure = error instanceof Error ? error.message : String(error);
    }
    try {
      const next = await repository.read();
      if (!signal.aborted)
        publish({ ...next, status: "ready", busy: null, notice, error: failure });
    } catch (error) {
      if (signal.aborted) return;
      const message = error instanceof Error ? error.message : String(error);
      publish({ ...initialState(), status: "error", error: failure ?? message });
    }
  };
  // One command at a time: Git locks its index.
  const run = (action: GitAction): Promise<void> => {
    const next = queue.then(() => perform(action));
    queue = next.catch(() => undefined);
    return next;
  };
  const refreshIfShown = () => {
    if (listeners.size > 0) void run({ type: "refresh" }).catch(() => undefined);
  };

  pi.on("session_start", (_event, ctx) => {
    lifetime.abort();
    lifetime = new AbortController();
    cwd = ctx.cwd;
    snapshot = initialState();
    refreshIfShown();
  });
  pi.on("agent_end", refreshIfShown);
  pi.on("session_shutdown", () => {
    lifetime.abort();
    cwd = null;
  });

  pi.registerTool({
    name: "git_propose_message",
    label: "Proposer un message de commit",
    description:
      "Fills in the commit message field of the user's Git panel. Nothing is committed: the user reads, edits and confirms it. Use it when asked for a commit message.",
    parameters: Type.Object({ message: Type.String({ minLength: 1, maxLength: 5000 }) }),
    execute: async (_id, { message }) => {
      publish({ suggestion: message.trim() });
      return {
        content: [{ type: "text", text: "Message proposé dans le panneau Git." }],
        details: undefined,
      };
    },
  });

  registerDesktopView(pi, {
    id: "git",
    title: "Git",
    source: import.meta.url,
    frontend: new URL("./dist/desktop.js", import.meta.url),
    backend: () =>
      defineFacet({
        id: "jarvis.git.backend",
        setup(env) {
          const state = env.replicatedState(snapshot);
          const listener = (next: GitState) => state.replace(BACKGROUND_CONTEXT, next);
          listeners.add(listener);
          env.own(() => {
            listeners.delete(listener);
          });
          env.provide(Git, {
            state,
            async run(action, context) {
              context.abortSignal?.throwIfAborted();
              await run(action);
            },
          });
        },
      }),
  });
}
