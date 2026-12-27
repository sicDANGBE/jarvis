/**
 * Édition de `jarvis-config.json` depuis l'application (issue #43).
 *
 * Seule une version de développement, avec un utilisateur administrateur, peut écrire ce fichier ;
 * en production la configuration vient du serveur de l'agence. Le texte est validé avec le même
 * parseur qu'au démarrage avant d'être écrit (écriture atomique, droits 0600) ; la version
 * précédente est gardée dans `jarvis-config.json.bak`. Le texte est enregistré tel quel : la
 * mise en forme et l'ordre des clés choisis par l'utilisateur sont conservés.
 */
import { parseServerBlock } from "./init-server";
import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { AppConfigCheck } from "../../contracts/app-config";
import { CONFIG_SCHEMA_FILE } from "./config-schema";
import { LOCAL_CONFIG_FILE, parseLocalDevConfig } from "./local-config";

export const MAX_CONFIG_TEXT_LENGTH = 256 * 1024;

export const STARTER_CONFIG = `{
  "$schema": "./${CONFIG_SCHEMA_FILE}",
  "egress": { "mode": "intranet", "hosts": [] }
}
`;

export function localConfigPath(userDataDir: string): string {
  return join(userDataDir, LOCAL_CONFIG_FILE);
}

export function readLocalConfigText(userDataDir: string): { text: string; exists: boolean } {
  try {
    return { text: readFileSync(localConfigPath(userDataDir), "utf8"), exists: true };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { text: STARTER_CONFIG, exists: false };
    }
    throw error;
  }
}

/** Même validation qu'au démarrage, plus des avertissements sur les pratiques risquées. */
export function checkLocalConfigText(text: string): AppConfigCheck {
  if (text.length > MAX_CONFIG_TEXT_LENGTH) {
    return { ok: false, error: "Le fichier dépasse 256 Ko." };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: `JSON invalide : ${(error as Error).message}` };
  }
  try {
    const config = parseLocalDevConfig(raw);
    // Initialization server (issue #100): checked here too, read at every start.
    if (raw !== null && typeof raw === "object" && "server" in raw) {
      parseServerBlock((raw as { server: unknown }).server);
    }
    const warnings: string[] = [];
    if (config.llm?.apiKey && !config.llm.apiKey.startsWith("$")) {
      warnings.push(
        "llm.apiKey contient une clé en clair : préférez une référence $VARIABLE, la clé restera hors du fichier.",
      );
    }
    if (config.egress.mode === "open") {
      warnings.push("egress.mode « open » autorise tout Internet ; à réserver au développement.");
    }
    return { ok: true, warnings };
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
}

/** Valide puis écrit le fichier ; lève une erreur lisible si le texte est refusé. */
export function saveLocalConfigText(userDataDir: string, text: string): AppConfigCheck {
  const check = checkLocalConfigText(text);
  if (!check.ok) throw new Error(check.error);
  const path = localConfigPath(userDataDir);
  if (existsSync(path)) copyFileSync(path, `${path}.bak`);
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, text, { mode: 0o600 });
  renameSync(temporary, path);
  return check;
}
