/**
 * Journal des tours de l'agent (issue #52), pour comprendre une réponse qui semble perdue.
 *
 * Une ligne JSON par événement dans `<userData>/logs/turns.log` (et sur la sortie d'erreur) :
 * discussion, début, fin, échec avec son code (LENGTH, CONTEXT_OVERFLOW, ERROR…), message mis en
 * file, outil terminé. **Jamais le contenu des messages** ni les arguments ou sorties des outils
 * (règle de confidentialité). Le fichier tourne à 1 Mo (une ancienne version gardée).
 */
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname } from "node:path";

import type { SessionDriverEvent } from "@jarvis/session-driver";

const MAX_BYTES = 1024 * 1024;

export class TurnLog {
  private readonly running = new Set<string>();

  constructor(
    private readonly filePath: string,
    private readonly echo: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
  ) {}

  record(event: SessionDriverEvent): void {
    const session = event.sessionRef.sessionId;
    const key = `${event.sessionRef.workspaceId}:${session}`;
    switch (event.type) {
      case "sessionUpdated": {
        const running = event.snapshot.status === "running";
        if (running && !this.running.has(key)) {
          this.running.add(key);
          this.write({ event: "turn-start", session });
        } else if (!running) {
          this.running.delete(key);
        }
        return;
      }
      case "runCompleted":
        this.running.delete(key);
        this.write({ event: "turn-end", session });
        return;
      case "runFailed":
        this.running.delete(key);
        this.write({
          event: "turn-failed",
          session,
          code: event.error.code ?? "UNKNOWN",
          // Provider and gateway errors name the failure, not the conversation.
          error: event.error.message.slice(0, 300),
        });
        return;
      case "queuedMessageStarted":
        this.write({ event: "queued-message-started", session });
        return;
      case "toolFinished":
        this.write({ event: "tool-finished", session, success: event.success });
        return;
      case "sessionClosed":
        this.running.delete(key);
        this.write({ event: "session-closed", session });
        return;
      default:
        return;
    }
  }

  private write(fields: Record<string, unknown>): void {
    const line = JSON.stringify({ at: new Date().toISOString(), ...fields });
    try {
      mkdirSync(dirname(this.filePath), { recursive: true, mode: 0o700 });
      try {
        if (statSync(this.filePath).size > MAX_BYTES)
          renameSync(this.filePath, `${this.filePath}.1`);
      } catch {
        // No file yet.
      }
      appendFileSync(this.filePath, `${line}\n`, { mode: 0o600 });
    } catch (error) {
      console.error("[jarvis] turn log not written", error);
    }
    this.echo(`jarvis: ${line}`);
  }
}
