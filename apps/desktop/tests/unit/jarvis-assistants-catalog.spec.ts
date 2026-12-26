import {
  createWatchTools,
  type WatchesExtensionDeps,
} from "../../electron/jarvis/watches-extension";
import { createOcrTool, type OcrDriver } from "../../electron/jarvis/ocr-extension";
import { readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { trialSystemPrompt } from "../../electron/jarvis/assistant-workshop";
import { AssistantStore, MAX_TRIALS, frenchText } from "../../electron/jarvis/assistants";
import { recognitionCatalog } from "../../electron/jarvis/assistants-extension";
import { createDrawioTools, type DrawioDriver } from "../../electron/jarvis/drawio-extension";
import { HOST_COMMAND_TOOL } from "../../electron/jarvis/host-command";
import {
  createOfficeTools,
  type OfficeDriver,
  type OfficeEditorDriver,
} from "../../electron/jarvis/office-extension";

const BUILTIN_DIR = join(__dirname, "..", "..", "resources", "assistants");

/** Premier lot (A6, #97), dans l'ordre de priorité arrêté. */
const FIRST_LOT = ["serveurs", "documents", "tableurs", "developpement", "schemas", "recherche"];

/** Les outils qu'une fiche technique peut nommer : ceux de Pi et ceux que Jarvis enregistre. */
const KNOWN_TOOLS = new Set([
  "read",
  "write",
  "edit",
  "ls",
  "find",
  "grep",
  "bash",
  HOST_COMMAND_TOOL,
  ...createOfficeTools({
    convert: async () => "",
    editor: {} as OfficeEditorDriver,
  } as unknown as OfficeDriver).map((tool) => tool.name),
  ...createDrawioTools({} as DrawioDriver).map((tool) => tool.name),
  createOcrTool({} as OcrDriver).name,
  ...createWatchTools({} as WatchesExtensionDeps).map((tool) => tool.name),
]);

/** Outils qui écrivent, exécutent ou agissent hors du dossier : jamais pour un assistant en lecture. */
const WRITING_TOOLS = ["write", "edit", "bash", HOST_COMMAND_TOOL, "office_run", "office_convert"];

const store = new AssistantStore(BUILTIN_DIR, join(tmpdir(), "jarvis-aucun-dossier"));
const shipped = () => FIRST_LOT.map((id) => store.get(id)!);

test.describe("premier lot d'assistants (A6, #97)", () => {
  test("chaque fichier livré se charge sans erreur, sous le nom de son identifiant", () => {
    expect(store.loadErrors()).toEqual([]);
    const files = readdirSync(BUILTIN_DIR).filter((name) => name.endsWith(".json"));
    expect(files.map((name) => name.replace(/\.json$/, "")).sort()).toEqual([...FIRST_LOT].sort());
    for (const id of FIRST_LOT) {
      const raw = JSON.parse(readFileSync(join(BUILTIN_DIR, `${id}.json`), "utf8")) as {
        id: string;
      };
      expect(raw.id).toBe(id);
      expect(store.get(id)?.origin).toBe("builtin");
    }
  });

  test("les assistants revus sont à leur version", () => {
    expect(Object.fromEntries(shipped().map((a) => [a.id, a.version]))).toEqual({
      serveurs: 3,
      documents: 3,
      tableurs: 2,
      developpement: 3,
      schemas: 1,
      recherche: 2,
    });
  });

  test("chaque assistant a une raison métier et ses deux fiches complètes", () => {
    for (const assistant of shipped()) {
      const { business, technical } = assistant;
      expect(typeof assistant.name === "string" ? undefined : assistant.name.en).toBeTruthy();
      expect(assistant.icon).toBeTruthy();
      const reason = business.reason;
      expect(typeof reason === "string" ? undefined : reason.en, assistant.id).toBeTruthy();
      expect(frenchText(reason).length).toBeGreaterThan(30);
      expect(business.mission.length).toBeGreaterThan(30);
      expect(business.whenToCall.length).toBeGreaterThanOrEqual(3);
      expect(business.whenToCall.length).toBeLessThanOrEqual(6);
      expect(business.outOfScope.length).toBeGreaterThanOrEqual(2);
      expect(business.instructions.length).toBeGreaterThan(300);
      expect(business.deliverables.length).toBeGreaterThanOrEqual(2);
      expect(business.tone).toBeTruthy();
      expect(business.successCriteria.length).toBeGreaterThanOrEqual(3);
      expect(technical.thinking, assistant.id).toBeTruthy();
      expect(technical.tools?.length, assistant.id).toBeGreaterThan(0);
      // Aucun secret en clair : les consignes parlent de références {{secret:nom}}.
      expect(JSON.stringify(assistant)).not.toMatch(/password\s*[:=]|BEGIN [A-Z ]*PRIVATE KEY/i);
    }
  });

  test("les outils sont connus et au plus juste pour chaque métier", () => {
    for (const assistant of shipped()) {
      for (const tool of assistant.technical.tools ?? []) {
        expect(KNOWN_TOOLS.has(tool), `${assistant.id} : ${tool}`).toBe(true);
      }
    }
    const tools = (id: string) => new Set(store.get(id)?.technical.tools);
    // Seul Serveurs agit sur le poste hors du bac à sable, et il n'écrit pas de fichier.
    for (const assistant of shipped()) {
      expect(tools(assistant.id).has(HOST_COMMAND_TOOL), assistant.id).toBe(
        assistant.id === "serveurs",
      );
    }
    expect(tools("serveurs").has("write")).toBe(false);
    expect(tools("serveurs").has("edit")).toBe(false);
    // Recherche documentaire lit et ne modifie rien.
    for (const tool of WRITING_TOOLS) expect(tools("recherche").has(tool), tool).toBe(false);
    expect(tools("recherche").has("office_read")).toBe(true);
    expect(tools("recherche").has("ocr_read")).toBe(true);
    // Schémas a draw.io et pas la suite bureautique ni le terminal.
    expect([...tools("schemas")].filter((tool) => tool.startsWith("drawio_")).sort()).toEqual([
      "drawio_export",
      "drawio_open",
    ]);
    expect([...tools("schemas")].some((tool) => tool.startsWith("office_"))).toBe(false);
    expect(tools("schemas").has("bash")).toBe(false);
    // Documents n'a pas de terminal ; Développement n'a ni bureautique ni draw.io.
    expect(tools("documents").has("bash")).toBe(false);
    expect([...tools("developpement")].some((tool) => /^(office|drawio)_/.test(tool))).toBe(false);
    expect(tools("developpement").has("bash")).toBe(true);
  });

  test("chaque assistant a un jeu d'essai de 3 à 5 cas, chacun avec sa bonne réponse", () => {
    expect(MAX_TRIALS).toBe(5);
    for (const assistant of shipped()) {
      const trials = assistant.business.trials ?? [];
      expect(trials.length, assistant.id).toBeGreaterThanOrEqual(3);
      expect(trials.length, assistant.id).toBeLessThanOrEqual(5);
      expect(new Set(trials.map((trial) => trial.request)).size).toBe(trials.length);
      for (const trial of trials) {
        expect(trial.request.length).toBeGreaterThan(10);
        expect(trial.expected?.length ?? 0, trial.request).toBeGreaterThan(40);
      }
      // Au moins un cas vérifie que l'assistant reconnaît ce qui sort de son périmètre.
      expect(
        trials.some((trial) =>
          /périmètre|relève de|passer la main|ne (pousse|modifie|tranche)|n'exécute/.test(
            trial.expected ?? "",
          ),
        ),
        assistant.id,
      ).toBe(true);
    }
  });

  test("l'essai de l'atelier se fait sans outil, sous la fiche de l'assistant", () => {
    for (const assistant of shipped()) {
      const prompt = trialSystemPrompt(assistant);
      expect(prompt).toContain("tu n'as aucun outil");
      expect(prompt).toContain(`Assistant actif : ${frenchText(assistant.name)}`);
      expect(prompt).toContain(`Mission : ${assistant.business.mission}`);
    }
  });

  test("la reconnaissance reste courte et distingue chaque métier", () => {
    const catalog = recognitionCatalog(shipped(), (assistant) => frenchText(assistant.name));
    const lines = catalog.split("\n").filter((line) => line.startsWith("- "));
    expect(lines).toHaveLength(FIRST_LOT.length);
    // Environ 50 jetons par assistant (quatre caractères par jeton) : 90 au plus.
    for (const line of lines) expect(line.length, line).toBeLessThanOrEqual(360);
    // Chaque ligne porte les mots qui la font choisir, et aucun « quand m'appeler » n'est partagé.
    const words: Record<string, RegExp> = {
      serveurs: /serveur/i,
      documents: /courrier|compte rendu/i,
      tableurs: /tableau|formule/i,
      developpement: /bogue|code|logiciel/i,
      schemas: /schéma|organigramme/i,
      recherche: /retrouver|dossier/i,
    };
    for (const id of FIRST_LOT) {
      const line = lines.find((candidate) => candidate.startsWith(`- ${id} (`));
      expect(line, id).toMatch(words[id]!);
    }
    const cases = shipped().flatMap((assistant) => assistant.business.whenToCall);
    expect(new Set(cases).size).toBe(cases.length);
    // Les cas propres à un métier n'apparaissent pas dans le catalogue d'un autre.
    const lineOf = (id: string) => lines.find((line) => line.startsWith(`- ${id} (`))!;
    expect(lineOf("documents")).not.toMatch(/serveur|formule|schéma/i);
    expect(lineOf("tableurs")).not.toMatch(/courrier|serveur|schéma/i);
    expect(lineOf("recherche")).not.toMatch(/rédiger|formule/i);
  });
});
