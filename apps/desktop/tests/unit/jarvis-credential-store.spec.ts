import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  EncryptedCredentialStore,
  moveModelsJsonKeys,
} from "../../electron/jarvis/encrypted-credential-store";
import { TEST_ONLY_CIPHER } from "../../electron/jarvis/vault-service";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "jarvis-credentials-"));
  const paths = { encryptedPath: join(dir, "auth.json.enc"), legacyPath: join(dir, "auth.json") };
  const open = () => new EncryptedCredentialStore({ ...paths, cipher: TEST_ONLY_CIPHER });
  return { dir, paths, open };
}

test.describe("identifiants des fournisseurs chiffrés", () => {
  test("importe auth.json en clair, le supprime et ne laisse que du chiffré", async () => {
    const { paths, open } = setup();
    writeFileSync(
      paths.legacyPath,
      JSON.stringify({ openai: { type: "api_key", key: "sk-clair-123456" } }),
    );
    const store = open();
    expect(await store.read("openai")).toEqual({ type: "api_key", key: "sk-clair-123456" });
    expect(existsSync(paths.legacyPath)).toBe(false);
    expect(readFileSync(paths.encryptedPath, "utf8")).not.toContain("sk-clair-123456");
    expect(statSync(paths.encryptedPath).mode & 0o777).toBe(0o600);
    expect(await open().list()).toEqual([{ providerId: "openai", type: "api_key" }]);
  });

  test("modifie et supprime en série, et relit après redémarrage", async () => {
    const { open } = setup();
    const store = open();
    await Promise.all([
      store.modify("a", () => Promise.resolve({ type: "api_key", key: "cle-a" })),
      store.modify("b", () => Promise.resolve({ type: "api_key", key: "cle-b" })),
    ]);
    expect(await store.modify("a", () => Promise.resolve(undefined))).toEqual({
      type: "api_key",
      key: "cle-a",
    });
    await store.delete("a");
    expect(await open().list()).toEqual([{ providerId: "b", type: "api_key" }]);
  });

  test("déplace les clés littérales de models.json, garde les références", async () => {
    const { dir, open } = setup();
    const modelsPath = join(dir, "models.json");
    writeFileSync(
      modelsPath,
      JSON.stringify({
        providers: {
          local: { baseUrl: "http://10.0.0.2/v1", apiKey: "cle-locale-987654", models: [] },
          agence: { baseUrl: "https://llm.agence.fr/v1", apiKey: "$LLM_KEY", models: [] },
          vide: { baseUrl: "http://x/v1", apiKey: "unused", models: [] },
        },
      }),
    );
    const store = open();
    expect(await moveModelsJsonKeys(modelsPath, store)).toEqual(["local"]);
    const models = readFileSync(modelsPath, "utf8");
    expect(models).not.toContain("cle-locale-987654");
    expect(models).toContain("$LLM_KEY");
    expect(await store.read("local")).toEqual({ type: "api_key", key: "cle-locale-987654" });
    expect(await moveModelsJsonKeys(modelsPath, store)).toEqual([]);
  });
});
