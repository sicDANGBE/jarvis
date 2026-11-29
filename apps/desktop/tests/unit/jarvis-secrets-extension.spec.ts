import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import type { SecretGrantAnswer } from "../../contracts/vault";
import { SecretGrants } from "../../electron/jarvis/secret-grants";
import { SecretVault } from "../../electron/jarvis/secret-vault";
import {
  createSecretsExtension,
  secretReferences,
  type SecretUseRequest,
} from "../../electron/jarvis/secrets-extension";

type Handler = (event: Record<string, unknown>, ctx: unknown) => Promise<unknown>;

const plainCipher = {
  encrypt: (plain: string) => Buffer.from(plain),
  decrypt: (data: Buffer) => data.toString(),
};

async function setup(answers: SecretGrantAnswer[] = [], projectKey?: (cwd: string) => string) {
  const dir = mkdtempSync(join(tmpdir(), "jarvis-secrets-"));
  const vault = new SecretVault(join(dir, "vault.json"), plainCipher);
  await vault.load();
  await vault.set("token", "tok-123456789");
  const grants = new SecretGrants(join(dir, "grants.json"));
  const asked: SecretUseRequest[] = [];
  const handlers = new Map<string, Handler>();
  const factory = createSecretsExtension({
    vault: () => Promise.resolve(vault),
    grants,
    ...(projectKey ? { projectKey } : {}),
    ask: (request) => {
      asked.push(request);
      return Promise.resolve(answers.shift() ?? "deny");
    },
  });
  await factory({ on: (name: string, handler: Handler) => handlers.set(name, handler) } as never);
  const ctx = { cwd: "/projets/site", sessionManager: { getSessionId: () => "session-1" } };
  const call = (input: Record<string, unknown>) =>
    (handlers.get("tool_call") as Handler)({ toolName: "bash", toolCallId: "c1", input }, ctx);
  const result = (text: string) =>
    (handlers.get("tool_result") as Handler)(
      { toolName: "bash", content: [{ type: "text", text }], details: { output: text } },
      ctx,
    );
  return { dir, grants, asked, call, result };
}

test.describe("secrets dans les outils", () => {
  test("repère les références dans toutes les chaînes des arguments", () => {
    expect([
      ...secretReferences({ command: "curl -u {{secret:a}}", env: ["{{secret:b.c}}", 3] }),
    ]).toEqual(["a", "b.c"]);
  });

  test("sans autorisation, demande ; un refus bloque l'appel sans rien substituer", async () => {
    const { call, asked } = await setup(["deny"]);
    const input = { command: "echo {{secret:token}}" };
    expect(await call(input)).toMatchObject({ block: true });
    expect(asked).toEqual([
      { secret: "token", toolName: "bash", sessionId: "session-1", projectPath: "/projets/site" },
    ]);
    expect(input.command).toBe("echo {{secret:token}}");
  });

  test("une autorisation ponctuelle substitue sans être enregistrée", async () => {
    const { call, asked, grants } = await setup(["once", "deny"]);
    const input = { command: "echo {{secret:token}}" };
    expect(await call(input)).toBeUndefined();
    expect(input.command).toBe("echo tok-123456789");
    expect(grants.list()).toEqual([]);
    expect(await call({ command: "echo {{secret:token}}" })).toMatchObject({ block: true });
    expect(asked).toHaveLength(2);
  });

  test("une autorisation de projet évite le dialogue et reste révocable", async () => {
    const { call, asked, grants, dir } = await setup(["project"]);
    await call({ command: "{{secret:token}}" });
    const input = { command: "{{secret:token}}" };
    expect(await call(input)).toBeUndefined();
    expect(input.command).toBe("tok-123456789");
    expect(asked).toHaveLength(1);
    expect(new SecretGrants(join(dir, "grants.json")).list()).toMatchObject([
      { secret: "token", scope: "project", target: "/projets/site" },
    ]);
    grants.revoke("token", "project", "/projets/site");
    expect(grants.isGranted("token", { sessionId: "x", projectPath: "/projets/site" })).toBe(false);
  });

  test("une autorisation de projet couvre tous les dossiers du projet", async () => {
    const { call, asked, grants } = await setup(["project"], () => "projet:p1");
    await call({ command: "{{secret:token}}" });
    expect(grants.list()).toMatchObject([{ scope: "project", target: "projet:p1" }]);
    // Un autre dossier du même projet n'est pas redemandé.
    expect(grants.isGranted("token", { sessionId: "autre", projectPath: "projet:p1" })).toBe(true);
    expect(asked).toHaveLength(1);
  });

  test("un secret inconnu bloque l'appel sans dialogue", async () => {
    const { call, asked } = await setup();
    expect(await call({ command: "{{secret:absent}}" })).toMatchObject({
      block: true,
      reason: expect.stringContaining("Secret inconnu") as unknown,
    });
    expect(asked).toEqual([]);
  });

  test("masque la valeur dans le résultat et ses détails", async () => {
    const { result } = await setup();
    expect(await result("sortie tok-123456789 fin")).toEqual({
      content: [{ type: "text", text: "sortie [secret:token] fin" }],
      details: { output: "sortie [secret:token] fin" },
    });
  });
});
