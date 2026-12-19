import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  atelierInstructions,
  atelierState,
  ATELIER_ENTRY,
} from "../../electron/jarvis/assistant-atelier";
import {
  AssistantWorkshop,
  parseEditedAssistant,
  trialSystemPrompt,
} from "../../electron/jarvis/assistant-workshop";
import {
  AssistantStore,
  packageAssistantDirs,
  parseAssistant,
} from "../../electron/jarvis/assistants";
import { readPackageManifest } from "../../electron/jarvis/package-manifest";

const BUILTIN_DIR = join(__dirname, "..", "..", "resources", "assistants");

const comptesRendus = {
  id: "comptes-rendus",
  version: 1,
  name: { fr: "Comptes rendus" },
  business: {
    reason: { fr: "Rédiger les comptes rendus de réunion de l'agence." },
    mission: "Transformer des notes en compte rendu clair.",
    whenToCall: ["Mettre au propre des notes de réunion"],
    instructions: "Classe les décisions, puis les actions avec leur responsable.",
    trials: [{ request: "Voici mes notes : …", expected: "Décisions puis actions" }],
  },
};

let root: string;
let workshop: AssistantWorkshop;
let piSettings: string;

test.beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "jarvis-workshop-"));
  piSettings = join(root, "agent", "settings.json");
  const store = new AssistantStore(BUILTIN_DIR, join(root, "assistants"), () =>
    packageAssistantDirs(piSettings),
  );
  workshop = new AssistantWorkshop(store);
});

test.afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

test.describe("atelier d'assistants (A3, #94)", () => {
  test("chaque enregistrement est une nouvelle version, gardée ; revenir l'enregistre à nouveau", () => {
    expect(workshop.save(comptesRendus).version).toBe(1);
    const second = workshop.save({
      ...comptesRendus,
      business: { ...comptesRendus.business, mission: "Deuxième mission." },
    });
    expect(second.version).toBe(2);
    expect(workshop.history("comptes-rendus").map((entry) => entry.version)).toEqual([2, 1]);
    const restored = workshop.restore("comptes-rendus", 1);
    expect(restored.version).toBe(3);
    expect(restored.business.mission).toBe(comptesRendus.business.mission);
    expect(workshop.history("comptes-rendus")).toHaveLength(3);
    expect(workshop.state().assistants.find((a) => a.id === "comptes-rendus")?.version).toBe(3);
  });

  test("remplacer un assistant livré : la version suit la sienne ; le retirer le rend", () => {
    const shipped = workshop.state().assistants.find((a) => a.id === "serveurs");
    expect(shipped?.origin).toBe("builtin");
    const mine = workshop.save({ ...shipped, name: { fr: "Mes serveurs" } });
    expect(mine.version).toBe(shipped!.version + 1);
    expect(workshop.state().shipped.serveurs).toBe(shipped!.version);
    workshop.remove("serveurs");
    const back = workshop.state().assistants.find((a) => a.id === "serveurs");
    expect(back?.origin).toBe("builtin");
    // L'historique reste : la version de l'utilisateur est restaurable.
    expect(workshop.history("serveurs")).toHaveLength(1);
  });

  test("le brouillon de l'entretien attend la relecture ; l'enregistrer le retire", () => {
    workshop.saveDraft({ ...comptesRendus, version: 7 });
    let state = workshop.state();
    expect(state.drafts.map((draft) => draft.id)).toEqual(["comptes-rendus"]);
    expect(state.assistants.some((a) => a.id === "comptes-rendus")).toBe(false);
    workshop.save(state.drafts[0]);
    state = workshop.state();
    expect(state.drafts).toHaveLength(0);
    expect(state.assistants.some((a) => a.id === "comptes-rendus")).toBe(true);
    expect(() => workshop.saveDraft({ ...comptesRendus, id: "Pas Valide" })).toThrow(/id/);
  });

  test("export en paquet .tgz, import du paquet et d'un fichier .json", async () => {
    workshop.save(comptesRendus);
    const archive = join(root, "export.tgz");
    await workshop.exportPackage("comptes-rendus", archive);
    expect(existsSync(archive)).toBe(true);

    // Ailleurs : l'import valide puis enregistre une nouvelle version.
    const other = new AssistantWorkshop(
      new AssistantStore(BUILTIN_DIR, join(root, "other", "assistants")),
    );
    const imported = await other.importFile(archive);
    expect(imported.map((a) => `${a.id}@${a.version}`)).toEqual(["comptes-rendus@1"]);
    const json = join(root, "un.json");
    await writeFile(json, JSON.stringify({ ...comptesRendus, id: "autre" }));
    expect((await other.importFile(json))[0]?.id).toBe("autre");
    await expect(other.importFile(join(root, "x.exe"))).rejects.toThrow(/\.json|\.tgz/);
  });

  test("un paquet peut ne livrer que des assistants ; activé partout, ils sont chargés", async () => {
    const pkg = join(root, "pkg");
    await mkdir(join(pkg, "assistants"), { recursive: true });
    await writeFile(
      join(pkg, "package.json"),
      JSON.stringify({
        name: "assistants-agence",
        version: "1.0.0",
        jarvis: { assistants: "./assistants" },
      }),
    );
    await writeFile(join(pkg, "assistants", "comptes-rendus.json"), JSON.stringify(comptesRendus));
    expect(readPackageManifest(pkg).adds.assistants).toEqual(["comptes-rendus"]);
    await mkdir(join(root, "agent"), { recursive: true });
    await writeFile(piSettings, JSON.stringify({ packages: [pkg] }));
    const state = workshop.state();
    expect(state.assistants.find((a) => a.id === "comptes-rendus")?.origin).toBe("package");
    // Un chemin qui sort du paquet est refusé.
    await writeFile(
      join(pkg, "package.json"),
      JSON.stringify({ name: "assistants-agence", jarvis: { assistants: "../ailleurs" } }),
    );
    expect(() => readPackageManifest(pkg)).toThrow(/sort du dossier/);
    expect(packageAssistantDirs(piSettings)).toEqual([]);
  });

  test("jeu d'essai : 5 cas au plus ; l'essai se fait sans outils, avec la fiche métier", () => {
    const trials = Array.from({ length: 6 }, (_, i) => ({ request: `Demande ${i}` }));
    expect(() =>
      parseAssistant({ ...comptesRendus, business: { ...comptesRendus.business, trials } }, "user"),
    ).toThrow(/5 cas/);
    const edited = parseEditedAssistant({ ...comptesRendus, origin: "builtin", version: 9 });
    expect(edited.version).toBe(1);
    const prompt = trialSystemPrompt(edited);
    expect(prompt).toContain("tu n'as aucun outil");
    expect(prompt).toContain("Assistant actif : Comptes rendus");
  });

  test("entretien : ouvert puis fermé par une entrée de session ; consignes et outils", () => {
    const entry = (data: unknown) => ({ type: "custom", customType: ATELIER_ENTRY, data });
    expect(atelierState([])).toBeUndefined();
    expect(atelierState([entry({ open: true, base: "serveurs" })])).toEqual({
      open: true,
      base: "serveurs",
    });
    expect(atelierState([entry({ open: true }), entry({ open: false })])).toBeUndefined();
    const text = atelierInstructions(
      [{ name: "read", description: "Read a file. More." }],
      undefined,
    );
    expect(text).toContain("UNE question à la fois");
    expect(text).toContain("- read : Read a file.");
    expect(text).toContain("draft_assistant");
  });
});

test("le fichier enregistré ne porte pas l'origine", async () => {
  workshop.save(comptesRendus);
  const text = await readFile(join(root, "assistants", "comptes-rendus.json"), "utf8");
  expect(JSON.parse(text)).not.toHaveProperty("origin");
});
