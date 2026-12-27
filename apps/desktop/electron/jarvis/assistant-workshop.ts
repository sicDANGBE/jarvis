/**
 * Atelier d'assistants (A3, issue #94) : enregistrer, versionner, essayer, partager.
 *
 * Dans `<userData>/assistants` :
 * - `<id>.json` : la version en vigueur de l'assistant de l'utilisateur ;
 * - `history/<id>/<version>.json` : chaque version enregistrée, jamais réécrite ; revenir à une
 *   version l'enregistre à nouveau sous un numéro neuf ;
 * - `drafts/<id>.json` : les brouillons de l'entretien guidé, en attente de relecture.
 *
 * Un import ne lit que du JSON (un fichier d'assistant, ou les assistants d'un paquet `.tgz`) :
 * aucun code n'est exécuté. L'export produit un paquet `.tgz` au format de `npm pack`, que la
 * page Paquets sait installer et qui ne contient que des assistants.
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import type {
  AssistantDefinition,
  AssistantVersionInfo,
  AssistantWorkshopState,
} from "../../contracts/assistants";
import {
  AssistantError,
  type AssistantStore,
  assistantInstructions,
  frenchText,
  packageAssistantsDir,
  parseAssistant,
  readAssistantFile,
  serializeAssistant,
  toolsBeyondAgency,
} from "./assistants";

const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const MAX_IMPORTED = 50;

export class AssistantWorkshop {
  constructor(private readonly store: AssistantStore) {}

  private get userDir(): string {
    return this.store.userDir;
  }

  private historyDir(id: string): string {
    return join(this.userDir, "history", checkedId(id));
  }

  private draftFile(id: string): string {
    return join(this.userDir, "drafts", `${checkedId(id)}.json`);
  }

  state(): AssistantWorkshopState {
    this.store.reload();
    const drafts: AssistantDefinition[] = [];
    const errors = [...this.store.loadErrors()];
    const draftsDir = join(this.userDir, "drafts");
    for (const name of existsSync(draftsDir) ? readdirSync(draftsDir).sort() : []) {
      if (!name.endsWith(".json")) continue;
      const file = join(draftsDir, name);
      try {
        drafts.push(readAssistantFile(file, "user"));
      } catch (error) {
        errors.push({ file, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return {
      assistants: this.store.list(),
      drafts,
      shipped: this.store.shippedAll(),
      errors,
    };
  }

  /** Les versions enregistrées d'un assistant de l'utilisateur, de la plus récente à la plus ancienne. */
  history(id: string): readonly AssistantVersionInfo[] {
    const dir = this.historyDir(id);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .map((name) => /^(\d+)\.json$/.exec(name))
      .filter((match): match is RegExpExecArray => match !== null)
      .map((match) => ({
        version: Number(match[1]),
        savedAt: statSync(join(dir, match[0])).mtime.toISOString(),
      }))
      .sort((a, b) => b.version - a.version);
  }

  version(id: string, version: number): AssistantDefinition {
    if (!Number.isSafeInteger(version) || version < 1) {
      throw new AssistantError("Version invalide.");
    }
    const file = join(this.historyDir(id), `${version}.json`);
    if (!existsSync(file)) throw new AssistantError(`La version ${version} n'existe pas.`);
    return readAssistantFile(file, "user");
  }

  /** Enregistre une nouvelle version ; le numéro suit la plus haute version connue. */
  save(raw: unknown): AssistantDefinition {
    const parsed = parseAssistant(withVersion(raw, 1), "user");
    const locked = this.store.agencyVersion(parsed.id);
    const beyond = locked ? toolsBeyondAgency(parsed, locked) : [];
    if (beyond.length > 0) {
      throw new AssistantError(
        beyond[0] === "*"
          ? "Assistant de l'agence : choisissez ses outils parmi les siens."
          : `Assistant de l'agence : outils non permis (${beyond.join(", ")}).`,
      );
    }
    this.store.reload();
    const known = [
      this.store.get(parsed.id)?.version ?? 0,
      this.store.shipped(parsed.id) ?? 0,
      ...this.history(parsed.id).map((entry) => entry.version),
    ];
    const assistant: AssistantDefinition = { ...parsed, version: Math.max(...known) + 1 };
    const text = serializeAssistant(assistant);
    mkdirSync(this.historyDir(assistant.id), { recursive: true });
    writeFileSync(join(this.historyDir(assistant.id), `${assistant.version}.json`), text, {
      flag: "wx",
    });
    writeFileSync(join(this.userDir, `${assistant.id}.json`), text);
    rmSync(this.draftFile(assistant.id), { force: true });
    this.store.reload();
    return assistant;
  }

  /** Le brouillon de l'entretien guidé : validé comme un assistant, mais pas encore en service. */
  saveDraft(raw: unknown): AssistantDefinition {
    const draft = parseAssistant(withVersion(raw, 1), "user");
    mkdirSync(join(this.userDir, "drafts"), { recursive: true });
    writeFileSync(this.draftFile(draft.id), serializeAssistant(draft));
    return draft;
  }

  discardDraft(id: string): void {
    rmSync(this.draftFile(id), { force: true });
  }

  /** Revenir à une version : elle est enregistrée à nouveau, l'historique reste entier. */
  restore(id: string, version: number): AssistantDefinition {
    return this.save(this.version(id, version));
  }

  /**
   * Retire l'assistant de l'utilisateur : celui de Jarvis ou du paquet, s'il existe, reprend sa
   * place. L'historique est gardé ; la dernière version reste restaurable.
   */
  remove(id: string): void {
    rmSync(join(this.userDir, `${checkedId(id)}.json`), { force: true });
    this.store.reload();
  }

  /** Exporte l'assistant en paquet `.tgz` installable (page Paquets) ou importable (atelier). */
  async exportPackage(id: string, target: string): Promise<void> {
    this.store.reload();
    const assistant = this.store.get(checkedId(id));
    if (!assistant) throw new AssistantError(`L'assistant « ${id} » n'existe pas.`);
    const staging = await mkdtemp(join(tmpdir(), "jarvis-assistant-export-"));
    try {
      const root = join(staging, "package");
      mkdirSync(join(root, "assistants"), { recursive: true });
      writeFileSync(
        join(root, "package.json"),
        `${JSON.stringify(
          {
            name: `jarvis-assistant-${assistant.id}`,
            version: `${assistant.version}.0.0`,
            description: frenchText(assistant.business.reason),
            jarvis: {
              title: assistant.name,
              description: assistant.business.reason,
              category: "other",
              assistants: "./assistants",
            },
          },
          null,
          2,
        )}\n`,
      );
      writeFileSync(
        join(root, "assistants", `${assistant.id}.json`),
        serializeAssistant(assistant),
      );
      await run("tar", ["-czf", target, "-C", staging, "package"]);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }

  /** Importe un fichier d'assistant `.json`, ou les assistants d'un paquet `.tgz`. */
  async importFile(file: string): Promise<readonly AssistantDefinition[]> {
    if (file.endsWith(".json")) return [this.save(readAssistantFile(file, "user"))];
    if (!/\.(?:tgz|tar\.gz)$/.test(file)) {
      throw new AssistantError("Choisissez un fichier d'assistant (.json) ou un paquet (.tgz).");
    }
    const staging = await mkdtemp(join(tmpdir(), "jarvis-assistant-import-"));
    try {
      await run("tar", ["-xzf", file, "-C", staging, "--no-same-owner"]);
      const root = existsSync(join(staging, "package", "package.json"))
        ? join(staging, "package")
        : staging;
      const dir = packageAssistantsDir(root);
      if (!dir)
        throw new AssistantError("Ce paquet ne contient pas d'assistant (jarvis.assistants).");
      const files = readdirSync(dir)
        .filter((name) => name.endsWith(".json"))
        .slice(0, MAX_IMPORTED);
      // Tout est lu et validé avant d'enregistrer quoi que ce soit.
      const read = files.map((name) => readAssistantFile(join(dir, name), "user"));
      if (read.length === 0) throw new AssistantError("Ce paquet ne contient pas d'assistant.");
      return read.map((assistant) => this.save(assistant));
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }
}

/** Le prompt système d'un essai : l'assistant répond comme en conversation, mais sans outils. */
export function trialSystemPrompt(assistant: AssistantDefinition): string {
  return [
    "Tu es Jarvis, l'assistant de bureau de l'agence. Ceci est un essai de l'atelier d'assistants : tu n'as aucun outil, aucun fichier n'est ouvert et rien n'est exécuté. Réponds à la demande comme tu le ferais en conversation ; quand tu aurais besoin d'un outil, dis brièvement ce que tu ferais et avec quoi, puis donne la réponse ou le livrable que tu peux déjà rédiger.",
    assistantInstructions(assistant),
  ].join("\n\n");
}

/** Une définition en cours d'édition (essai) : validée comme à l'enregistrement. */
export function parseEditedAssistant(raw: unknown): AssistantDefinition {
  return parseAssistant(withVersion(raw, 1), "user");
}

/** Une définition reçue du renderer ou du modèle : sa version est fixée par l'atelier. */
function withVersion(raw: unknown, version: number): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  const { origin: _origin, ...rest } = raw as Record<string, unknown>;
  return { ...rest, version };
}

function checkedId(id: string): string {
  if (!ID.test(id)) throw new AssistantError(`Identifiant d'assistant invalide : ${basename(id)}`);
  return id;
}

function run(command: string, args: readonly string[]): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    execFile(command, args, { timeout: 30_000 }, (error) => {
      if (error) reject(new AssistantError(`${command} a échoué : ${error.message}`));
      else resolvePromise();
    });
  });
}
