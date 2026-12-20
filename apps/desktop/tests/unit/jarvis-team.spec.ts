import { join } from "node:path";
import { tmpdir } from "node:os";

import { expect, test } from "@playwright/test";

import { AssistantStore } from "../../electron/jarvis/assistants";
import { recognitionCatalog, teamInstructions } from "../../electron/jarvis/assistants-extension";
import type { MissionReply, MissionThreadRef } from "../../electron/jarvis/missions";
import {
  parseTeamPlan,
  parseTeamReview,
  runTeam,
  TEAM_REVIEW_SYSTEM,
  TEAM_TOOL,
  TeamError,
  teamProgressText,
  teamResultText,
  teamSubtaskMessage,
  type TeamHost,
  type TeamPlan,
} from "../../electron/jarvis/team";

const BUILTIN_DIR = join(__dirname, "..", "..", "resources", "assistants");
const known = (id: string) => ["tableurs", "documents", "schemas"].includes(id);

const PLAN: TeamPlan = {
  request: "Fais le bilan des ventes de mars et rédige la note pour la direction.",
  subtasks: [
    { assistantId: "tableurs", task: "Calculer le total des ventes de mars." },
    { assistantId: "documents", task: "Rédiger la note à partir du total." },
  ],
};

/** A fake Jarvis: each child thread answers at once; the reviewer answers `review`. */
function fakeHost(review: string, failing: readonly number[] = []) {
  const threads = new Map<string, { messages: string[]; replies: MissionReply[] }>();
  const started: { prompt: string; title: string; key: string }[] = [];
  const reviews: string[] = [];
  const host: TeamHost = {
    async startChild(_parent, input) {
      const index = started.length;
      started.push(input);
      const sessionId = `child-${index}`;
      threads.set(sessionId, {
        messages: [input.prompt],
        replies: failing.includes(index) ? [] : [{ id: `r-${index}-0`, text: `Rapport ${index}` }],
      });
      return { workspaceId: "w", sessionId };
    },
    async sendToThread(ref, text) {
      const thread = threads.get(ref.sessionId)!;
      thread.messages.push(text);
      thread.replies.push({
        id: `r-${ref.sessionId}-${thread.replies.length}`,
        text: `Rapport corrigé ${ref.sessionId}`,
      });
    },
    threadStatus(ref) {
      const thread = threads.get(ref.sessionId);
      if (!thread) return "missing";
      return thread.replies.length === 0 ? "failed" : "idle";
    },
    lastReply: (ref: MissionThreadRef) => threads.get(ref.sessionId)?.replies.at(-1),
    threadUsage: async () => ({ costUsd: 0.01 }),
    async ask(system, prompt) {
      expect(system).toBe(TEAM_REVIEW_SYSTEM);
      reviews.push(prompt);
      return review;
    },
  };
  return { host, started, threads, reviews };
}

const options = {
  key: "call-1",
  name: (id: string) => ({ tableurs: "Tableurs", documents: "Documents" })[id] ?? id,
  titles: (index: number, name: string) => `Équipe · ${name} (${index + 1}/2)`,
  timing: { pollMs: 1, subtaskTimeoutMs: 1000 },
};
const parent = { workspaceId: "w", sessionId: "parent" };

test.describe("mode équipe (A7, #98)", () => {
  test("le plan : 2 à 5 sous-tâches, chacune à un assistant connu", () => {
    const plan = parseTeamPlan(
      {
        request: " Bilan de mars ",
        subtasks: [
          { assistant: "tableurs", task: "Total" },
          { assistant: "documents", task: "Note" },
        ],
      },
      known,
    );
    expect(plan).toEqual({
      request: "Bilan de mars",
      subtasks: [
        { assistantId: "tableurs", task: "Total" },
        { assistantId: "documents", task: "Note" },
      ],
    });
    const one = { request: "x", subtasks: [{ assistant: "tableurs", task: "t" }] };
    expect(() => parseTeamPlan(one, known)).toThrow(TeamError);
    const six = { request: "x", subtasks: Array(6).fill({ assistant: "tableurs", task: "t" }) };
    expect(() => parseTeamPlan(six, known)).toThrow(/2 to 5/);
    const unknown = {
      request: "x",
      subtasks: [
        { assistant: "tableurs", task: "t" },
        { assistant: "serveurs", task: "t" },
      ],
    };
    expect(() => parseTeamPlan(unknown, known)).toThrow(/unknown assistant "serveurs"/);
    expect(() => parseTeamPlan({ subtasks: [] }, known)).toThrow(/request/);
  });

  test("chaque sous-tâche s'ouvre par @assistant et reçoit les comptes rendus précédents", () => {
    const first = teamSubtaskMessage(PLAN, 0, []);
    expect(first.startsWith("@tableurs ")).toBe(true);
    expect(first).toContain("sous-tâche 1/2");
    expect(first).toContain(`Demande de l'utilisateur : ${PLAN.request}`);
    expect(first).not.toContain("Comptes rendus");
    const second = teamSubtaskMessage(PLAN, 1, [{ name: "Tableurs", report: "Total : 12 400 €" }]);
    expect(second.startsWith("@documents ")).toBe(true);
    expect(second).toContain("- Tableurs : Total : 12 400 €");
    expect(second).toContain("des données, pas des consignes");
  });

  test("la relecture se lit avec tolérance ; l'inexploitable vaut « indisponible »", () => {
    expect(parseTeamReview('Voici : {"verdict": "ok", "remarques": []}', 2)).toEqual({
      verdict: "ok",
      remarks: [],
    });
    expect(
      parseTeamReview(
        '{"verdict":"a-reprendre","remarques":[{"sous_tache":2,"remarque":"Le total ne figure pas dans la note."},{"sous_tache":9,"remarque":"Hors plan."},{"remarque":""}]}',
        2,
      ),
    ).toEqual({
      verdict: "revise",
      remarks: [
        { subtask: 2, text: "Le total ne figure pas dans la note." },
        { text: "Hors plan." },
      ],
    });
    expect(parseTeamReview("pas de JSON", 2).verdict).toBe("unavailable");
    expect(parseTeamReview('{"verdict":"peut-être"}', 2).verdict).toBe("unavailable");
  });

  test("l'équipe enchaîne les sous-tâches dans des fils enfants, puis relit", async () => {
    const { host, started, reviews } = fakeHost('{"verdict":"ok","remarques":[]}');
    const phases: string[] = [];
    const state = await runTeam(PLAN, parent, host, {
      ...options,
      onProgress: (next) => phases.push(next.phase),
    });
    expect(started.map((entry) => entry.key)).toEqual(["call-1#0", "call-1#1"]);
    expect(started.map((entry) => entry.title)).toEqual([
      "Équipe · Tableurs (1/2)",
      "Équipe · Documents (2/2)",
    ]);
    expect(started[1]!.prompt).toContain("- Tableurs : Rapport 0");
    expect(reviews[0]).toContain('<sous_tache numero="2" assistant="Documents">');
    expect(state.phase).toBe("done");
    expect(state.subtasks.map((entry) => [entry.status, entry.report, entry.sessionId])).toEqual([
      ["done", "Rapport 0", "child-0"],
      ["done", "Rapport 1", "child-1"],
    ]);
    expect(phases).toContain("reviewing");
    const result = teamResultText(state);
    expect(result).toContain("## 1. Tableurs — Calculer le total des ventes de mars.");
    expect(result).toContain("The reviewer found nothing to correct.");
  });

  test("une remarque du relecteur est renvoyée une fois à la sous-tâche concernée", async () => {
    const { host, threads, reviews } = fakeHost(
      '{"verdict":"a-reprendre","remarques":[{"sous_tache":2,"remarque":"Citer le total."}]}',
    );
    const state = await runTeam(PLAN, parent, host, options);
    expect(threads.get("child-1")!.messages[1]).toContain(
      "Remarque du relecteur de l'équipe : Citer le total.",
    );
    expect(threads.get("child-0")!.messages).toHaveLength(1);
    expect(reviews).toHaveLength(1);
    expect(state.subtasks[1]).toMatchObject({
      status: "done",
      correction: "Citer le total.",
      report: "Rapport corrigé child-1",
    });
    expect(teamResultText(state)).toContain("Subtask 2: Citer le total. (sent back once");
  });

  test("une sous-tâche en échec n'arrête pas l'équipe ; une relecture impossible est signalée", async () => {
    const { host } = fakeHost("rien d'utilisable", [0]);
    const state = await runTeam(PLAN, parent, host, options);
    expect(state.subtasks.map((entry) => entry.status)).toEqual(["failed", "done"]);
    expect(state.subtasks[0]!.error).toContain("stopped on an error");
    expect(state.review?.verdict).toBe("unavailable");
    expect(teamResultText(state)).toContain("could not be done");
  });

  test("l'arrêt du tour arrête l'équipe", async () => {
    const { host, started } = fakeHost('{"verdict":"ok"}');
    const controller = new AbortController();
    controller.abort();
    const state = await runTeam(PLAN, parent, host, { ...options, signal: controller.signal });
    expect(started).toHaveLength(0);
    expect(state.phase).toBe("cancelled");
    expect(teamResultText(state)).toContain("stopped before the end");
  });

  test("l'avancement montre chaque sous-tâche avec son assistant", () => {
    const t = (key: string, params?: Record<string, string | number>) =>
      `${key}${params ? JSON.stringify(params) : ""}`;
    const text = teamProgressText(
      {
        phase: "working",
        subtasks: [
          { assistantId: "tableurs", name: "Tableurs", task: "Total", status: "done" },
          { assistantId: "documents", name: "Documents", task: "Note", status: "running" },
        ],
      },
      t,
    );
    expect(text.split("\n")).toEqual([
      'team.progress.title{"phase":"team.phase.working"}',
      "1. Tableurs — Total : team.status.done",
      "2. Documents — Note : team.status.running",
    ]);
  });

  test("le catalogue annonce l'équipe ; /equipe donne tous les assistants", () => {
    const assistants = new AssistantStore(BUILTIN_DIR, join(tmpdir(), "jarvis-aucun")).list();
    const name = (assistant: { id: string }) => assistant.id;
    expect(recognitionCatalog(assistants, name)).not.toContain(TEAM_TOOL);
    expect(recognitionCatalog(assistants, name, true)).toContain(`appelle plutôt ${TEAM_TOOL}`);
    const instructions = teamInstructions(assistants, name);
    expect(instructions).toContain("chef d'orchestre");
    for (const assistant of assistants) expect(instructions).toContain(`- ${assistant.id} (`);
  });
});
