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
import {
  activeAssistantId,
  ASSISTANT_ENTRY,
  parseAssistantMention,
  PROPOSE_TOOL,
  recognitionCatalog,
} from "../../electron/jarvis/assistants-extension";
import { isValidSettingValue, recognitionFor } from "../../electron/jarvis/managed-settings";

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
      "recherche",
      "schemas",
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
      "start_watch",
      "list_watches",
      "stop_watch",
      "office_open",
      "office_read",
      "office_run",
      "office_export",
      "office_convert",
      "drawio_open",
      "drawio_export",
      "ocr_read",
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

  test("la fiche technique accepte des dossiers, des hôtes et un budget valides (#99)", () => {
    const technical = parseAssistant(
      {
        ...minimal,
        technical: {
          folders: ["rapports", "rapports", "/srv/partage", "~/Documents"],
          network: ["Intranet.Agence.fr", "*.agence.fr", "10.0.0.5"],
          budget: { turnTokens: 20_000, conversationCost: 0.5 },
        },
      },
      "user",
    ).technical;
    expect(technical).toEqual({
      folders: ["rapports", "/srv/partage", "~/Documents"],
      network: ["intranet.agence.fr", "*.agence.fr", "10.0.0.5"],
      budget: { turnTokens: 20_000, conversationCost: 0.5 },
    });
    const refused = (value: Record<string, unknown>) => () =>
      parseAssistant({ ...minimal, technical: value }, "user");
    expect(refused({ folders: ["../voisin"] })).toThrow(/technical.folders/);
    expect(refused({ folders: [""] })).toThrow(/technical.folders/);
    expect(refused({ network: ["https://exemple.fr"] })).toThrow(/technical.network/);
    expect(refused({ network: ["*.*.fr"] })).toThrow(/technical.network/);
    expect(refused({ budget: {} })).toThrow(/au moins un plafond/);
    expect(refused({ budget: { turnTokens: 1.5 } })).toThrow(/turnTokens/);
    expect(refused({ budget: { turnCost: -1 } })).toThrow(/turnCost/);
    expect(refused({ budget: { turnCost: null } })).toThrow(/turnCost/);
    expect(refused({ budget: { monthly: 3 } })).toThrow(/clé inconnue/);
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
    expect(findAssistant(list, "@schemas")?.id).toBe("schemas");
    expect(findAssistant(list, "Diagrams")?.id).toBe("schemas");
    expect(findAssistant(list, "recherche documentaire")?.id).toBe("recherche");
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

  test("activation (#93) : mention @nom en tête de message", () => {
    expect(parseAssistantMention("@serveurs vérifie le disque")).toEqual({
      name: "serveurs",
      rest: "vérifie le disque",
    });
    expect(parseAssistantMention("  @documents  ")).toEqual({ name: "documents", rest: "" });
    expect(parseAssistantMention("écris à @serveurs")).toBeUndefined();
    expect(parseAssistantMention("@")).toBeUndefined();
  });

  test("activation (#93) : mode de reconnaissance par assistant, sinon général", () => {
    expect(recognitionFor("serveurs", "delegate", [])).toBe("delegate");
    expect(recognitionFor("serveurs", "delegate", ["serveurs=never"])).toBe("never");
    expect(recognitionFor("documents", "never", ["serveurs=propose"])).toBe("never");
    expect(recognitionFor("serveurs", "n'importe quoi", [])).toBe("propose");
    expect(isValidSettingValue("assistants.recognition", "delegate")).toBe(true);
    expect(isValidSettingValue("assistants.recognition", "toujours")).toBe(false);
    expect(
      isValidSettingValue("assistants.recognitionByAssistant", [
        "serveurs=never",
        "tableurs=delegate",
      ]),
    ).toBe(true);
    expect(isValidSettingValue("assistants.recognitionByAssistant", ["Serveurs=never"])).toBe(
      false,
    );
    expect(isValidSettingValue("assistants.recognitionByAssistant", ["serveurs=oui"])).toBe(false);
  });

  test("activation (#93) : le catalogue présente chaque assistant en une ligne", () => {
    const store = new AssistantStore(BUILTIN_DIR, join(tmpdir(), "jarvis-assistants-absent"));
    const assistants = store.list();
    const catalog = recognitionCatalog(assistants, (assistant) => String(assistant.id));
    expect(catalog).toContain(PROPOSE_TOOL);
    for (const assistant of assistants) {
      expect(catalog).toContain(`- ${assistant.id} (`);
    }
    expect(catalog.split("\n")).toHaveLength(2 + assistants.length);
  });
});
