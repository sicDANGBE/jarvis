import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  missionStats,
  parseMissionInput,
  type MissionInput,
  type MissionRun,
} from "../../contracts/missions";
import { assertScheduledTaskSchedule } from "../../contracts/scheduled-tasks";
import {
  MissionService,
  missionStepMessage,
  type MissionHost,
  type MissionThreadRef,
} from "../../electron/jarvis/missions";

const TIMING = { pollMs: 10, runTimeoutMs: 5_000, tickMs: 60_000, settleMs: 50 };

/** A thread that replies to each message after a short "running" phase. */
class FakeHost implements MissionHost {
  readonly threads = new Map<
    string,
    { status: "idle" | "running"; messages: string[]; replies: { id: string; text: string }[] }
  >();
  private counter = 0;

  async startThread(workspaceId: string, _title: string, text: string): Promise<MissionThreadRef> {
    const sessionId = `s${(this.counter += 1)}`;
    this.threads.set(sessionId, { status: "idle", messages: [], replies: [] });
    const ref = { workspaceId, sessionId };
    await this.sendToThread(ref, text);
    return ref;
  }

  async sendToThread(ref: MissionThreadRef, text: string): Promise<void> {
    const thread = this.threads.get(ref.sessionId)!;
    thread.messages.push(text);
    thread.status = "running";
    setTimeout(() => {
      thread.replies.push({
        id: `r${thread.replies.length + 1}`,
        text: `Compte rendu ${thread.messages.length}`,
      });
      thread.status = "idle";
    }, 30);
  }

  threadStatus(ref: MissionThreadRef) {
    return this.threads.get(ref.sessionId)?.status ?? "missing";
  }

  lastReply(ref: MissionThreadRef) {
    return this.threads.get(ref.sessionId)?.replies.at(-1);
  }

  async threadUsage(ref: MissionThreadRef) {
    const count = this.threads.get(ref.sessionId)?.messages.length ?? 0;
    return { costUsd: 0.01 * count, tokens: 100 * count };
  }

  hasAssistant(id: string): boolean {
    return id === "documents" || id === "tableurs";
  }
}

const mission: MissionInput = {
  title: "Comptes rendus du lundi",
  workspaceId: "w1",
  trigger: { kind: "manual" },
  steps: [
    { assistantId: "documents", instruction: "Mets au propre les notes de la réunion." },
    { assistantId: "tableurs", instruction: "Ajoute les actions au tableau de suivi." },
  ],
  deliverable: "Un compte rendu et le tableau à jour",
  rules: [],
};

async function until<T>(read: () => T | undefined, timeoutMs = 4000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

let dir: string;
test.beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jarvis-missions-"));
});
test.afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("a run chains its assistants in one thread and keeps the last reply as its report", async () => {
  const host = new FakeHost();
  const service = new MissionService(join(dir, "missions.json"), host, TIMING);
  await service.start();
  const created = await service.create(mission);
  const run = await service.runNow(created.id);
  expect(run.status).toBe("running");
  const done = await until(() =>
    service.state().runs.find((entry) => entry.id === run.id && entry.status === "done"),
  );
  const thread = host.threads.get(done.sessionId!)!;
  expect(thread.messages).toHaveLength(2);
  expect(thread.messages[0]).toMatch(
    /^@documents Mission « Comptes rendus du lundi » — étape 1\/2\./,
  );
  expect(thread.messages[0]).toContain("Livrable attendu : Un compte rendu et le tableau à jour");
  expect(thread.messages[1]).toMatch(/^@tableurs .*étape 2\/2/);
  expect(done.report).toBe("Compte rendu 2");
  expect(done.costUsd).toBeCloseTo(0.02);
  expect(done.tokens).toBe(200);
  service.stop();

  // Saved on disk; a run cut short by a quit reads back as interrupted.
  const saved = JSON.parse(await readFile(join(dir, "missions.json"), "utf8")) as {
    missions: unknown[];
    runs: MissionRun[];
  };
  expect(saved.missions).toHaveLength(1);
  saved.runs.push({
    ...saved.runs[0],
    id: "00000000-0000-0000-0000-000000000000",
    status: "running",
  });
  await writeFile(join(dir, "missions.json"), JSON.stringify(saved));
  const reopened = new MissionService(join(dir, "missions.json"), new FakeHost(), TIMING);
  await reopened.start();
  const interrupted = reopened.state().runs.find((entry) => entry.id.startsWith("0000"));
  expect(interrupted?.status).toBe("failed");
  reopened.stop();
});

test("reactions: validate, correct in the same thread, redo with a note, never again as a rule", async () => {
  const host = new FakeHost();
  const service = new MissionService(join(dir, "missions.json"), host, TIMING);
  await service.start();
  const created = await service.create({ ...mission, steps: [mission.steps[0]!] });
  const first = await service.runNow(created.id);
  await until(() =>
    service.state().runs.find((run) => run.id === first.id && run.status === "done"),
  );

  await expect(service.react({ runId: first.id, kind: "correct" })).rejects.toThrow(/note/);
  await service.react({ runId: first.id, kind: "correct", note: "Le titre est faux." });
  const corrected = await until(() =>
    service.state().runs.find((run) => run.id === first.id && run.status === "done"),
  );
  expect(corrected.reaction?.kind).toBe("correct");
  const thread = host.threads.get(corrected.sessionId!)!;
  expect(thread.messages[1]).toContain("Correction de l'utilisateur : Le titre est faux.");
  expect(corrected.report).toBe("Compte rendu 2");

  await service.react({ runId: first.id, kind: "never", note: "Ne jamais citer les noms." });
  expect(service.state().missions[0]!.rules).toEqual(["Ne jamais citer les noms."]);

  await service.react({ runId: first.id, kind: "redo", note: "Plus court." });
  const redo = await until(() =>
    service.state().runs.find((run) => run.cause === "redo" && run.status === "done"),
  );
  const redoThread = host.threads.get(redo.sessionId!)!;
  expect(redoThread.messages[0]).toContain("Consigne de l'utilisateur : Plus court.");
  expect(redoThread.messages[0]).toContain("- Ne jamais citer les noms.");

  await service.react({ runId: redo.id, kind: "validate" });
  const stats = missionStats(service.state().runs);
  expect(stats).toMatchObject({ runs: 2, reacted: 2, validated: 1, validationRate: 0.5 });
  service.stop();
});

test("a schedule fires when due, a watched folder fires once per new file", async () => {
  const host = new FakeHost();
  const service = new MissionService(join(dir, "missions.json"), host, TIMING);
  await service.start();
  const scheduled = await service.create({
    ...mission,
    steps: [mission.steps[0]!],
    trigger: { kind: "schedule", schedule: { kind: "interval", everyMs: 60_000 } },
  });
  expect(scheduled.nextRunAt).toBeDefined();
  await service.tick(new Date(Date.now() + 30_000));
  expect(service.state().runs).toHaveLength(0);
  await service.tick(new Date(Date.now() + 61_000));
  expect(service.state().runs.filter((run) => run.cause === "schedule")).toHaveLength(1);

  const inbox = join(dir, "inbox");
  await import("node:fs/promises").then((fs) => fs.mkdir(inbox));
  await writeFile(join(inbox, "ancien.txt"), "déjà là");
  await service.create({
    ...mission,
    steps: [mission.steps[0]!],
    trigger: { kind: "folder", path: inbox },
  });
  await writeFile(join(inbox, ".cache"), "ignoré");
  await writeFile(join(inbox, "notes.txt"), "nouveau");
  const folderRun = await until(() =>
    service.state().runs.find((run) => run.cause === "folder" && run.status === "done"),
  );
  expect(folderRun.file).toBe(join(inbox, "notes.txt"));
  expect(host.threads.get(folderRun.sessionId!)!.messages[0]).toContain(
    `Nouveau fichier : ${join(inbox, "notes.txt")}`,
  );
  await writeFile(join(inbox, "notes.txt"), "modifié");
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(service.state().runs.filter((run) => run.cause === "folder")).toHaveLength(1);
  service.stop();
});

test("missions are validated: steps, assistants, triggers and rules", async () => {
  const parse = (raw: unknown) => parseMissionInput(raw, assertScheduledTaskSchedule);
  expect(parse(mission)).toEqual(mission);
  expect(() => parse({ ...mission, steps: [] })).toThrow(/at least one step/);
  expect(() =>
    parse({ ...mission, steps: [mission.steps[0], { instruction: "Sans assistant" }] }),
  ).toThrow(/step 2 needs an assistant/);
  expect(() => parse({ ...mission, trigger: { kind: "folder", path: "relatif" } })).toThrow(
    /absolute/,
  );
  expect(() =>
    parse({
      ...mission,
      trigger: { kind: "schedule", schedule: { kind: "once", at: "2030-01-01" } },
    }),
  ).toThrow(/repeats/);
  expect(() => parse({ ...mission, trigger: { kind: "webhook" } })).toThrow(/trigger/);
  expect(parse({ ...mission, rules: ["  ", "Pas de pièce jointe"] }).rules).toEqual([
    "Pas de pièce jointe",
  ]);

  const service = new MissionService(join(dir, "missions.json"), new FakeHost(), TIMING);
  await service.start();
  await expect(
    service.create({ ...mission, steps: [{ assistantId: "inconnu", instruction: "x" }] }),
  ).rejects.toThrow(/unknown assistant/);
  service.stop();

  const runs: MissionRun[] = [];
  expect(missionStats(runs)).toEqual({ runs: 0, reacted: 0, validated: 0, costUsd: 0 });
  expect(
    missionStepMessage({ ...mission, steps: [{ instruction: "Fais le point." }] }, {}, 0),
  ).not.toMatch(/^@/);
});
