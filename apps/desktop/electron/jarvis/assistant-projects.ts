/*
 * Assistant retenu par projet (issue #44) : le dernier choisi par l'utilisateur dans un dossier
 * est repris par les nouvelles discussions de ce dossier. Fichier local, droits 0600.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MAX_PROJECTS = 500;

export class ProjectAssistants {
  private choices: Record<string, string>;

  constructor(private readonly file: string) {
    this.choices = readChoices(file);
  }

  /** L'assistant retenu pour ce dossier, s'il y en a un. */
  get(folder: string): string | undefined {
    return this.choices[resolve(folder)];
  }

  /** Retient le choix de l'utilisateur ; undefined revient à Jarvis seul. */
  set(folder: string, assistantId: string | undefined): void {
    const key = resolve(folder);
    if (this.choices[key] === assistantId) return;
    const next = { ...this.choices };
    delete next[key];
    if (assistantId) next[key] = assistantId;
    const keys = Object.keys(next);
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX_PROJECTS))) delete next[old];
    this.choices = next;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const temporary = `${this.file}.${process.pid}.tmp`;
      writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
      renameSync(temporary, this.file);
    } catch (error) {
      console.warn("[assistants] project choice not saved", error);
    }
  }
}

function readChoices(file: string): Record<string, string> {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}
