/**
 * Schéma JSON de la configuration (`resources/jarvis-config.schema.json`).
 *
 * Il est copié à côté de `jarvis-config.json`, dans `<userData>`, pour que l'éditeur propose
 * l'autocomplétion et la documentation des champs (`"$schema": "./jarvis-config.schema.json"`).
 * Jarvis ne remplace que ce fichier de schéma, qui lui appartient : la configuration de
 * l'utilisateur n'est jamais réécrite par une mise à jour.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const CONFIG_SCHEMA_FILE = "jarvis-config.schema.json";

/** Copie le schéma livré avec l'application s'il manque ou diffère ; renvoie le chemin écrit. */
export function installConfigSchema(options: {
  readonly sourcePath: string;
  readonly userDataDir: string;
}): string | undefined {
  const target = join(options.userDataDir, CONFIG_SCHEMA_FILE);
  const schema = readFileSync(options.sourcePath, "utf8");
  let current: string | undefined;
  try {
    current = readFileSync(target, "utf8");
  } catch {
    current = undefined;
  }
  if (current === schema) return undefined;
  mkdirSync(options.userDataDir, { recursive: true });
  writeFileSync(target, schema, { mode: 0o644 });
  return target;
}
