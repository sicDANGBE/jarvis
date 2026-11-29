import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { SessionDriverEvent } from "@jarvis/session-driver";

import { TurnLog } from "../../electron/jarvis/turn-log";

const sessionRef = { workspaceId: "w", sessionId: "s1" };
const at = "2026-11-29T00:00:00.000Z";

test("le journal des tours note début, échec et outils sans aucun contenu", () => {
  const path = join(mkdtempSync(join(tmpdir(), "jarvis-turns-")), "logs", "turns.log");
  const echoed: string[] = [];
  const log = new TurnLog(path, (line) => echoed.push(line));
  const snapshot = (status: string) => ({ ref: sessionRef, status, title: "Titre secret" });
  log.record({
    type: "sessionUpdated",
    sessionRef,
    timestamp: at,
    snapshot: snapshot("running"),
  } as unknown as SessionDriverEvent);
  log.record({
    type: "sessionUpdated",
    sessionRef,
    timestamp: at,
    snapshot: snapshot("running"),
  } as unknown as SessionDriverEvent);
  log.record({
    type: "toolFinished",
    sessionRef,
    timestamp: at,
    callId: "c",
    success: true,
    output: "sortie secrète",
  } as unknown as SessionDriverEvent);
  log.record({
    type: "runFailed",
    sessionRef,
    timestamp: at,
    error: { message: "The conversation is too long for the model", code: "CONTEXT_OVERFLOW" },
  } as SessionDriverEvent);
  const lines = readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(lines.map((line) => line.event)).toEqual(["turn-start", "tool-finished", "turn-failed"]);
  expect(lines[2]).toMatchObject({ session: "s1", code: "CONTEXT_OVERFLOW" });
  const all = readFileSync(path, "utf8");
  expect(all).not.toContain("secret");
  expect(echoed).toHaveLength(3);
});
