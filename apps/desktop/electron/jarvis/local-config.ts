/**
 * Configuration locale de développement (issue #3, décision D1).
 *
 * Une version de développement (non packagée, ou version de pré-release comme `1.0.6-nightly.3`)
 * lit `<userData>/jarvis-config.json` : même schéma que le bundle du serveur de l'agence, sans
 * signature, avec des dates facultatives.
 *
 * Mode local (issue #62, décision D21) : sans fournisseur d'identité configuré, la personne qui
 * utilise le poste en règle tout, version stable comprise.
 *
 * Une version de production (version stable `X.Y.Z` packagée) ignore ce fichier : un utilisateur
 * ne peut pas contourner la politique de l'agence en déposant un fichier.
 */
import { readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";

import { parseManagedConfig, type ManagedConfigBundle } from "./managed-config";
import type { NetworkPolicy } from "./network-gateway";
import { DEFAULT_NETWORK_POLICY } from "./network-gateway";

export const LOCAL_CONFIG_FILE = "jarvis-config.json";

export interface JarvisUser {
  readonly id: string;
  readonly displayName: string;
  readonly isAdmin: boolean;
  /** Utilisateur du poste, sans connexion (mode local). */
  readonly source: "local";
}

export type LocalConfigResult =
  | { readonly status: "production" }
  | { readonly status: "absent"; readonly path: string }
  | { readonly status: "invalid"; readonly path: string; readonly error: string }
  | { readonly status: "loaded"; readonly path: string; readonly config: ManagedConfigBundle };

/** Développement : application non packagée, ou version de pré-release (contient un tiret). */
export function isDevelopmentBuild(packaged: boolean, version: string): boolean {
  return !packaged || version.includes("-");
}

/** `managed` : l'agence fournit l'identité et les rôles. `local` : tout se règle sur le poste. */
export type JarvisMode = "local" | "managed";

export function jarvisMode(config: ManagedConfigBundle | undefined): JarvisMode {
  return config?.auth ? "managed" : "local";
}

export function localUser(name: string = safeUserName(), isAdmin = true): JarvisUser {
  return {
    id: isAdmin ? "local" : "local-user",
    displayName: name,
    isAdmin,
    source: "local",
  };
}

function safeUserName(): string {
  try {
    return userInfo().username || "Utilisateur";
  } catch {
    return "Utilisateur";
  }
}

/** Valide le contenu d'un fichier local : dates facultatives, intranet par défaut. */
export function parseLocalDevConfig(raw: unknown, now: Date = new Date()): ManagedConfigBundle {
  const record = (raw !== null && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const farFuture = new Date(now.getTime() + 10 * 365 * 24 * 3600 * 1000).toISOString();
  return parseManagedConfig({
    version: 1,
    issuedAt: now.toISOString(),
    expiresAt: farFuture,
    systemPrompt: "",
    egress: { mode: "intranet", hosts: [] },
    ...record,
  });
}

export function loadLocalDevConfig(options: {
  readonly userDataDir: string;
  readonly packaged: boolean;
  readonly version: string;
  readonly readFile?: (path: string) => string;
}): LocalConfigResult {
  if (!isDevelopmentBuild(options.packaged, options.version)) return { status: "production" };
  const path = join(options.userDataDir, LOCAL_CONFIG_FILE);
  let text: string;
  try {
    text = (options.readFile ?? ((file) => readFileSync(file, "utf8")))(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { status: "absent", path };
    return { status: "invalid", path, error: (error as Error).message };
  }
  try {
    return { status: "loaded", path, config: parseLocalDevConfig(JSON.parse(text)) };
  } catch (error) {
    return { status: "invalid", path, error: (error as Error).message };
  }
}

/**
 * Politique réseau effective : celle de la configuration (intranet seul sans configuration), ouverte
 * à Internet quand le réglage `network.internet` est actif (D16), ou aux seuls hôtes que l'utilisateur
 * a autorisés (`network.hosts`, issue #63), sauf si l'agence a tout coupé.
 */
export function networkPolicyFromConfig(
  config: ManagedConfigBundle | undefined,
  internetEnabled = false,
  userHosts: readonly string[] = [],
): NetworkPolicy {
  const base = baseNetworkPolicy(config);
  if (base.mode === "deny-all" || base.mode === "open") return base;
  if (internetEnabled) return { mode: "open", hosts: [] };
  return { mode: base.mode, hosts: [...base.hosts, ...userHosts] };
}

function baseNetworkPolicy(config: ManagedConfigBundle | undefined): NetworkPolicy {
  if (!config) return DEFAULT_NETWORK_POLICY;
  const egress = config.egress;
  switch (egress.mode) {
    case "intranet":
    case "allowlist":
      return { mode: egress.mode, hosts: egress.hosts };
    case "deny-all":
    case "open":
      return { mode: egress.mode, hosts: [] };
  }
}
