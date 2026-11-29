import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  STARTER_CONFIG,
  checkLocalConfigText,
  readLocalConfigText,
  saveLocalConfigText,
} from "../../electron/jarvis/config-editor";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "jarvis-config-editor-"));
}

test.describe("édition de la configuration depuis l'application", () => {
  test("propose un modèle de départ valide quand le fichier manque", () => {
    expect(readLocalConfigText(tempDir())).toEqual({ text: STARTER_CONFIG, exists: false });
    expect(checkLocalConfigText(STARTER_CONFIG)).toEqual({ ok: true, warnings: [] });
  });

  test("refuse un JSON invalide ou une configuration incorrecte", () => {
    expect(checkLocalConfigText("{ oups")).toMatchObject({ ok: false });
    expect(checkLocalConfigText('{ "egress": { "mode": "partout" } }')).toMatchObject({
      ok: false,
      error: expect.stringContaining("egress.mode") as unknown,
    });
  });

  test("avertit d'une clé en clair et d'un accès ouvert", () => {
    const result = checkLocalConfigText(
      JSON.stringify({
        egress: { mode: "open" },
        llm: { baseUrl: "https://llm.agence.fr/v1", apiKey: "sk-123", models: [{ id: "m" }] },
      }),
    );
    expect(result.ok).toBe(true);
    expect(result.ok && result.warnings).toHaveLength(2);
  });

  test("enregistre le texte tel quel, garde la version précédente et refuse l'invalide", () => {
    const dir = tempDir();
    const path = join(dir, "jarvis-config.json");
    writeFileSync(path, '{ "systemPrompt": "ancien" }');
    const text = '{\n  "systemPrompt": "nouveau"\n}\n';
    saveLocalConfigText(dir, text);
    expect(readFileSync(path, "utf8")).toBe(text);
    expect(readFileSync(`${path}.bak`, "utf8")).toBe('{ "systemPrompt": "ancien" }');
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(() => saveLocalConfigText(dir, "{ oups")).toThrow(/JSON invalide/);
    expect(readFileSync(path, "utf8")).toBe(text);
  });
});
