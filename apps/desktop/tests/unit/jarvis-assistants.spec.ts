import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  AssistantStore,
  assistantInstructions,
  findAssistant,
  parseAssistant,
} from "../../electron/jarvis/assistants";
import { activeAssistantId, ASSISTANT_ENTRY } from "../../electron/jarvis/assistants-extension";

const BUILTIN_DIR = join(__dirname, "..", "..", "resources", "assistants");

const minimal = {
  id: "essai",
  version: 1,
  name: "Essai",
  business: {
    reason: "Vérifier le format.",
    mission: "Tester.",
    whenToCall: ["Un test"],
    instructions: "Réponds « ok ».",
  },
};

test.describe("assistants (D25, #92)", () => {
  test("les assistants livrés sont valides et ne restreignent qu'à des outils connus", () => {
    const store = new AssistantStore(BUILTIN_DIR, join(tmpdir(), "jarvis-aucun-dossier"));
    expect(store.loadErrors()).toEqual([]);
    expect(store.list().map((assistant) => assistant.id)).toEqual([
      "developpement",
      "documents",
      "serveurs",
      "tableurs",
    ]);
    const known = new Set([
      "read",
      "write",
      "edit",
      "bash",
      "grep",
      "find",
      "ls",
      "host_command",
      "office_open",
      "office_read",
      "office_run",
      "office_export",
      "office_convert",
    ]);
    for (const assistant of store.list()) {
      for (const tool of assistant.technical.tools ?? []) expect(known.has(tool)).toBe(true);
    }
  });

  test("le format refuse les clés inconnues et les champs mal formés", () => {
    expect(parseAssistant(minimal, "user").technical).toEqual({});
    expect(() => parseAssistant({ ...minimal, droits: "root" }, "user")).toThrow(/clé inconnue/);
    expect(() => parseAssistant({ ...minimal, technical: { network: ["*"] } }, "user")).toThrow(
      /technical.network/,
    );
    expect(() => parseAssistant({ ...minimal, id: "Pas bon" }, "user")).toThrow(/id/);
    expect(() =>
      parseAssistant({ ...minimal, business: { ...minimal.business, whenToCall: [] } }, "user"),
    ).toThrow(/whenToCall/);
    expect(() =>
      parseAssistant({ ...minimal, technical: { model: "sans-fournisseur" } }, "user"),
    ).toThrow(/fournisseur\/modèle/);
    expect(() =>
      parseAssistant({ ...minimal, technical: { thinking: "maximal" } }, "user"),
    ).toThrow(/thinking/);
  });

  test("un assistant de l'utilisateur remplace celui livré ; un fichier invalide est signalé", async () => {
    const dir = await mkdtemp(join(tmpdir(), "jarvis-assistants-"));
    try {
      await mkdir(join(dir, "user"));
      await writeFile(
        join(dir, "user", "serveurs.json"),
        JSON.stringify({ ...minimal, id: "serveurs", version: 7, name: "Mes serveurs" }),
      );
      await writeFile(join(dir, "user", "casse.json"), "{");
      const store = new AssistantStore(BUILTIN_DIR, join(dir, "user"));
      expect(store.get("serveurs")).toMatchObject({ version: 7, origin: "user" });
      expect(store.loadErrors()).toHaveLength(1);
      expect(store.loadErrors()[0]?.file).toContain("casse.json");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("recherche par identifiant ou par nom, sans casse ni accents", () => {
    const store = new AssistantStore(BUILTIN_DIR, join(tmpdir(), "jarvis-aucun-dossier"));
    const list = store.list();
    expect(findAssistant(list, "developpement")?.id).toBe("developpement");
    expect(findAssistant(list, "@Développement")?.id).toBe("developpement");
    expect(findAssistant(list, "spreadsheets")?.id).toBe("tableurs");
    expect(findAssistant(list, "inconnu")).toBeUndefined();
  });

  test("les instructions reprennent la fiche métier", () => {
    const text = assistantInstructions(parseAssistant(minimal, "user"));
    expect(text).toContain("Assistant actif : Essai");
    expect(text).toContain("Raison métier : Vérifier le format.");
    expect(text).toContain("Réponds « ok ».");
  });

  test("l'assistant actif est la dernière entrée de la branche ; « off » le retire", () => {
    const entry = (id: string | null) => ({
      type: "custom",
      customType: ASSISTANT_ENTRY,
      data: { id },
    });
    expect(activeAssistantId([])).toBeUndefined();
    expect(activeAssistantId([entry("serveurs"), { type: "message" }])).toBe("serveurs");
    expect(activeAssistantId([entry("serveurs"), entry("documents")])).toBe("documents");
    expect(activeAssistantId([entry("serveurs"), entry(null)])).toBeUndefined();
  });
});
