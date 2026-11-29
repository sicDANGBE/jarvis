/**
 * Authentification des appels de l'agent vers l'agence (issue #18, décision D6).
 *
 * Pour chaque requête de l'agent vers un fournisseur de modèles, Pi émet `before_provider_headers`.
 * Cette extension y ajoute, quand l'adresse du modèle correspond à une destination de la
 * configuration (`auth.destinations`) :
 * - `Authorization: Bearer <jeton d'accès>` de l'utilisateur connecté (renouvelé par la session) ;
 * - les en-têtes configurés, où `{username}`, `{email}` et `{sub}` sont remplacés.
 * Aucune autre destination ne reçoit le jeton.
 */
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

import type { DesktopUser } from "../../contracts/user";
import { createHostMatcher } from "./egress-guard";

export interface RequestAuthRule {
  /** Hôtes concernés, même syntaxe que la liste d'hôtes autorisés : `hote`, `*.domaine`, `hote:port`. */
  readonly hosts: readonly string[];
  /** Ajoute le jeton d'accès de l'utilisateur connecté. */
  readonly bearer?: boolean;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface RequestAuthDeps {
  readonly rules: () => readonly RequestAuthRule[];
  readonly accessToken: () => string | undefined;
  readonly user: () => DesktopUser | undefined;
}

function fill(template: string, user: DesktopUser | undefined): string {
  return template.replace(
    /\{(username|email)\}/g,
    (_match, name: "username" | "email") => user?.[name] ?? "",
  );
}

/** En-têtes à ajouter pour une requête vers `url`, ou undefined si aucune règle ne la concerne. */
export function requestAuthHeaders(
  url: string,
  deps: RequestAuthDeps,
): Record<string, string> | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  const port = parsed.port || (parsed.protocol === "http:" ? "80" : "443");
  const headers: Record<string, string> = {};
  let matched = false;
  for (const rule of deps.rules()) {
    if (!createHostMatcher(rule.hosts)(parsed.hostname, port)) continue;
    matched = true;
    const token = rule.bearer ? deps.accessToken() : undefined;
    if (token) headers.Authorization = `Bearer ${token}`;
    for (const [name, value] of Object.entries(rule.headers ?? {})) {
      headers[name] = fill(value, deps.user());
    }
  }
  return matched ? headers : undefined;
}

export function createRequestAuthExtension(deps: RequestAuthDeps): ExtensionFactory {
  return (pi) => {
    pi.on("before_provider_headers", (event, ctx) => {
      const baseUrl = ctx.model?.baseUrl;
      if (!baseUrl) return;
      const added = requestAuthHeaders(baseUrl, deps);
      if (!added) return;
      for (const [name, value] of Object.entries(added)) {
        // Replace any header of the same name whatever its case (the API key's Authorization).
        for (const existing of Object.keys(event.headers)) {
          if (existing.toLowerCase() === name.toLowerCase()) delete event.headers[existing];
        }
        event.headers[name] = value;
      }
    });
  };
}
