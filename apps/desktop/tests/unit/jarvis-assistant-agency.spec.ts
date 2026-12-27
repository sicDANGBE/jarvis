import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { ProjectAssistants } from "../../electron/jarvis/assistant-projects";
import { AssistantWorkshop } from "../../electron/jarvis/assistant-workshop";
import { AssistantStore, narrowToAgency } from "../../electron/jarvis/assistants";
import { parseLocalDevConfig } from "../../electron/jarvis/local-config";

const BUILTIN_DIR = join(__dirname, "..", "..", "resources", "assistants");

const excel = {
  id: "expert-excel",
  version: 3,
  name: { fr: "Expert Excel", en: "Excel expert" },
  business: {
    reason: "Tableaux de l'agence.",
    mission: "Construire et vérifier les classeurs.",
    whenToCall: ["Un tableau"],
    instructions: "Suis le gabarit de l'agence.",
  },
  technical: {
    model: "agence/modele",
    tools: ["read", "office_read", "office_write"],
    folders: ["~/Documents/agence"],
    network: ["intranet.agence.lan"],
    budget: { turnCost: 0.5 },
  },
};

function folders() {
  const root = mkdtempSync(join(tmpdir(), "jarvis-agency-"));
  const userDir = join(root, "assistants");
  mkdirSync(userDir);
  return { root, userDir };
}

test.describe("assistants de l'agence et mémoire par projet (#44)", () => {
  test("la configuration fournit des assistants validés, sans doublon", () => {
    const config = parseLocalDevConfig({ assistants: [excel] });
    expect(config.assistants?.map((assistant) => [assistant.id, assistant.origin])).toEqual([
      ["expert-excel", "agency"],
    ]);
    expect(() => parseLocalDevConfig({ assistants: [excel, excel] })).toThrow(/en double/);
    expect(() =>
      parseLocalDevConfig({ assistants: [{ ...excel, technical: { tools: "bash" } }] }),
    ).toThrow(/assistants\[0\].*technical\.tools/);
    expect(() => parseLocalDevConfig({ assistants: {} })).toThrow(/assistants/);
  });

  test("un assistant de l'agence remplace celui de Jarvis ; l'utilisateur ne peut que restreindre", () => {
    const { root, userDir } = folders();
    try {
      const agency = parseLocalDevConfig({
        assistants: [excel, { ...excel, id: "documents", version: 9 }],
      }).assistants!;
      const store = new AssistantStore(
        BUILTIN_DIR,
        userDir,
        () => [],
        () => agency,
      );
      expect(store.get("documents")?.origin).toBe("agency");
      expect(store.get("documents")?.version).toBe(9);
      expect(store.get("tableurs")?.origin).toBe("builtin");

      // A user file written by hand that widens the assistant is narrowed when read.
      writeFileSync(
        join(userDir, "expert-excel.json"),
        JSON.stringify({
          ...excel,
          version: 4,
          technical: {
            model: "autre/modele",
            tools: ["read", "bash", "office_write"],
            folders: ["~"],
            network: ["*.exemple.com"],
          },
        }),
      );
      store.reload();
      const narrowed = store.get("expert-excel")!;
      expect(narrowed.technical).toEqual({
        model: "agence/modele",
        tools: ["read", "office_write"],
        folders: ["~/Documents/agence"],
        network: ["intranet.agence.lan"],
        budget: { turnCost: 0.5 },
      });

      // The workshop refuses to save a version with more tools, and accepts fewer.
      const workshop = new AssistantWorkshop(store);
      expect(() => workshop.save({ ...excel, technical: { tools: ["read", "bash"] } })).toThrow(
        /outils non permis \(bash\)/,
      );
      expect(() => workshop.save({ ...excel, technical: {} })).toThrow(/parmi les siens/);
      const saved = workshop.save({
        ...excel,
        business: { ...excel.business, instructions: "Format court." },
        technical: { tools: ["read"] },
      });
      expect(saved.version).toBe(5);
      expect(store.get("expert-excel")?.technical.tools).toEqual(["read"]);
      expect(store.get("expert-excel")?.technical.model).toBe("agence/modele");
      expect(store.get("expert-excel")?.business.instructions).toBe("Format court.");
      // Removing the user's version brings the agency's back.
      workshop.remove("expert-excel");
      expect(store.get("expert-excel")?.origin).toBe("agency");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("sans liste d'outils chez l'agence, l'utilisateur choisit librement", () => {
    const open = { ...excel, technical: {} };
    const agency = parseLocalDevConfig({ assistants: [open] }).assistants![0]!;
    const user = { ...agency, origin: "user" as const, technical: { tools: ["bash"] } };
    expect(narrowToAgency(user, agency).technical.tools).toEqual(["bash"]);
  });

  test("le dernier assistant choisi est retenu par dossier, dans un fichier 0600", () => {
    const { root } = folders();
    try {
      const file = join(root, "assistant-projects.json");
      const projects = new ProjectAssistants(file);
      expect(projects.get("/srv/projet")).toBeUndefined();
      projects.set("/srv/projet/", "expert-excel");
      projects.set("/srv/autre", "documents");
      expect(new ProjectAssistants(file).get("/srv/projet")).toBe("expert-excel");
      projects.set("/srv/projet", undefined);
      const reread = new ProjectAssistants(file);
      expect(reread.get("/srv/projet")).toBeUndefined();
      expect(reread.get("/srv/autre")).toBe("documents");
      if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
      writeFileSync(file, "pas du JSON");
      expect(new ProjectAssistants(file).get("/srv/autre")).toBeUndefined();
      expect(readFileSync(file, "utf8")).toBe("pas du JSON");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
