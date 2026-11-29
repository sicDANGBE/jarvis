/**
 * Secrets dans les outils (issue #14, décision D5).
 *
 * L'agent écrit `{{secret:nom}}` dans les arguments d'un outil, jamais la valeur. Juste avant
 * l'exécution, cette extension :
 * - vérifie que le secret existe et que l'utilisateur en a autorisé l'usage (pour cette
 *   discussion, ce projet, ou une fois après un dialogue) ; sinon l'appel est bloqué ;
 * - remplace la référence par la valeur dans les arguments que Pi passe à l'outil. Pi en a fait
 *   une copie (`structuredClone`) : le message de l'assistant, enregistré dans la session et
 *   renvoyé au modèle, garde la référence.
 * Après l'exécution, toute valeur connue du coffre est masquée dans le résultat (`[secret:nom]`)
 * avant qu'il soit enregistré ou montré au modèle.
 */
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

import type { SecretGrantAnswer } from "../../contracts/vault";
import type { GrantContext, SecretGrants } from "./secret-grants";
import type { SecretVault } from "./secret-vault";

const REFERENCE = /\{\{secret:([a-z0-9._-]{1,64})\}\}/g;

export interface SecretUseRequest extends GrantContext {
  readonly secret: string;
  readonly toolName: string;
}

export interface SecretAccess {
  readonly secret: string;
  readonly toolName: string;
  readonly sessionId: string;
  readonly decision: "allowed" | "denied";
  readonly decidedBy: "user" | "rule";
  readonly reason?: string;
}

export interface SecretsExtensionDeps {
  /** Le coffre ouvert, ou undefined s'il est fermé. */
  readonly vault: () => Promise<SecretVault | undefined>;
  readonly grants: SecretGrants;
  /** Demande l'accord de l'utilisateur. */
  readonly ask: (request: SecretUseRequest) => Promise<SecretGrantAnswer>;
  /**
   * Clé de l'autorisation « projet » pour un dossier (issue #19) : `projet:<id>` quand le dossier
   * appartient à un projet, qui couvre alors tous ses dossiers ; sinon le dossier lui-même.
   */
  readonly projectKey?: (cwd: string) => string;
  /** Chaque accès à un secret, nom seulement, pour le journal d'audit (issue #31). */
  readonly onAccess?: (access: SecretAccess) => void;
  /** Lève une erreur quand l'accès doit être refusé (journal d'audit en fail-closed). */
  readonly beforeAccess?: () => void;
}

/** Noms des secrets référencés dans n'importe quelle chaîne des arguments. */
export function secretReferences(value: unknown, names = new Set<string>()): Set<string> {
  if (typeof value === "string") {
    for (const match of value.matchAll(REFERENCE)) names.add(match[1] as string);
  } else if (Array.isArray(value)) {
    for (const item of value) secretReferences(item, names);
  } else if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) secretReferences(item, names);
  }
  return names;
}

/** Applique `transform` à chaque chaîne d'un objet, en place. */
function mapStringsInPlace(value: unknown, transform: (text: string) => string): unknown {
  if (typeof value === "string") return transform(value);
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      value[index] = mapStringsInPlace(item, transform);
    });
  } else if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) record[key] = mapStringsInPlace(record[key], transform);
  }
  return value;
}

/** Copie profonde dont chaque chaîne passe par `transform`. */
function mapStrings(value: unknown, transform: (text: string) => string): unknown {
  return mapStringsInPlace(structuredClone(value), transform);
}

export function createSecretsExtension(deps: SecretsExtensionDeps): ExtensionFactory {
  return (pi) => {
    pi.on("tool_call", async (event, ctx) => {
      const names = secretReferences(event.input);
      if (names.size === 0) return undefined;
      try {
        deps.beforeAccess?.();
      } catch (error) {
        return { block: true, reason: (error as Error).message };
      }
      const vault = await deps.vault();
      if (!vault) {
        return {
          block: true,
          reason: "Le coffre-fort est fermé : aucun secret ne peut être utilisé sur ce poste.",
        };
      }
      const context: GrantContext = {
        sessionId: ctx.sessionManager.getSessionId(),
        projectPath: deps.projectKey?.(ctx.cwd) ?? ctx.cwd,
      };
      for (const secret of names) {
        if (!vault.has(secret)) {
          return {
            block: true,
            reason: `Secret inconnu : ${secret}. Demande à l'utilisateur de l'ajouter dans Réglages › Coffre-fort.`,
          };
        }
        const access = { secret, toolName: event.toolName, sessionId: context.sessionId };
        if (deps.grants.isGranted(secret, context)) {
          deps.onAccess?.({ ...access, decision: "allowed", decidedBy: "rule" });
          continue;
        }
        const answer = await deps.ask({ secret, toolName: event.toolName, ...context });
        if (answer === "deny") {
          deps.onAccess?.({ ...access, decision: "denied", decidedBy: "user" });
          return { block: true, reason: `L'utilisateur a refusé l'usage du secret ${secret}.` };
        }
        deps.onAccess?.({ ...access, decision: "allowed", decidedBy: "user", reason: answer });
        if (answer !== "once") deps.grants.grant(secret, answer, context);
      }
      mapStringsInPlace(event.input, (text) => vault.resolveReferences(text, names).text);
      return undefined;
    });

    pi.on("tool_result", async (event) => {
      const vault = await deps.vault();
      if (!vault || vault.list().length === 0) return undefined;
      const redact = (text: string) => vault.redact(text);
      return {
        // Images are left as they are: only text can carry a value.
        content: event.content.map((part) =>
          part.type === "text" ? { ...part, text: redact(part.text) } : part,
        ),
        ...(event.details === undefined ? {} : { details: mapStrings(event.details, redact) }),
        ...(event.structuredContent === undefined
          ? {}
          : {
              structuredContent: mapStrings(
                event.structuredContent,
                redact,
              ) as typeof event.structuredContent,
            }),
      };
    });
  };
}
