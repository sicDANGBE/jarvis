import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { runCommand, validateCommand } from "../../electron/jarvis/run-command";

test.describe("commande proposée par l'agent", () => {
  test("renvoie le code retour et la sortie, dans le dossier, secrets masqués", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "jarvis-run-"));
    const run = await runCommand({
      command: "pwd; echo jeton=tok-123; echo erreur >&2; exit 3",
      cwd,
      timeoutMs: 10_000,
      redact: (text) => text.replaceAll("tok-123", "[secret:jeton]"),
    });
    expect(run.exitCode).toBe(3);
    expect(run.output).toContain(cwd);
    expect(run.output).toContain("jeton=[secret:jeton]");
    expect(run.output).toContain("erreur");
    expect(run.output).not.toContain("tok-123");
  });

  test("garde la fin d'une longue sortie et arrête une commande trop longue", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "jarvis-run-"));
    const long = await runCommand({ command: "seq 1 20000", cwd, timeoutMs: 10_000 });
    expect(long.truncated).toBe(true);
    expect(long.output.trimEnd().endsWith("20000")).toBe(true);
    const slow = await runCommand({ command: "sleep 5", cwd, timeoutMs: 300 });
    expect(slow.timedOut).toBe(true);
  });

  test("refuse une commande vide ou invalide", () => {
    expect(() => validateCommand("  ")).toThrow(/vide/);
    expect(() => validateCommand("echo a\0b")).toThrow(/invalide/);
  });
});
