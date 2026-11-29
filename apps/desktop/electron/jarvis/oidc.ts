/**
 * Connexion OIDC auprès d'un ou plusieurs Keycloak (issue #16, décision D6).
 *
 * Jarvis est un client public natif (RFC 8252) : Authorization Code + PKCE (S256) dans le
 * navigateur du système, retour sur `http://127.0.0.1:<port libre>/callback`, `state` et `nonce`
 * vérifiés, aucun secret client. Le jeton d'identité est validé ici (signature JWKS, `iss`, `aud`,
 * `exp`, `nonce`). Ce module ne garde rien : la session est tenue par `auth-session.ts`.
 */
import { createHash, createPublicKey, randomBytes, verify, type JsonWebKey } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface OidcProviderConfig {
  readonly id: string;
  readonly label: string;
  readonly issuer: string;
  readonly clientId: string;
  /** Portées demandées en plus de `openid` ; `profile email` par défaut. */
  readonly scopes?: readonly string[];
  /** Rôle qui fait de l'utilisateur un administrateur ; `jarvis-admin` par défaut. */
  readonly adminRole?: string;
}

export interface OidcDiscovery {
  readonly issuer: string;
  readonly authorization_endpoint: string;
  readonly token_endpoint: string;
  readonly jwks_uri: string;
  readonly end_session_endpoint?: string;
}

export interface TokenResponse {
  readonly access_token: string;
  readonly id_token?: string;
  readonly refresh_token?: string;
  readonly expires_in?: number;
}

export interface IdentityClaims {
  readonly sub: string;
  readonly name?: string;
  readonly preferred_username?: string;
  readonly email?: string;
  readonly roles: readonly string[];
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

function base64url(buffer: Buffer): string {
  return buffer.toString("base64url");
}

export function createPkce(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(32));
  return { verifier, challenge: base64url(createHash("sha256").update(verifier).digest()) };
}

export function randomToken(): string {
  return base64url(randomBytes(24));
}

async function json<T>(response: Response, what: string): Promise<T> {
  if (!response.ok) {
    let detail = "";
    try {
      const body = (await response.json()) as { error?: string; error_description?: string };
      detail = body.error_description ?? body.error ?? "";
    } catch {
      // Not JSON: the status says enough.
    }
    throw new Error(`${what} : HTTP ${response.status}${detail ? ` (${detail})` : ""}`);
  }
  return (await response.json()) as T;
}

export async function discover(issuer: string, fetchImpl: Fetch = fetch): Promise<OidcDiscovery> {
  const base = issuer.replace(/\/$/, "");
  const document = await json<OidcDiscovery>(
    await fetchImpl(`${base}/.well-known/openid-configuration`),
    "Découverte OIDC",
  );
  if (document.issuer.replace(/\/$/, "") !== base) {
    throw new Error(`Émetteur inattendu : ${document.issuer} au lieu de ${issuer}`);
  }
  return document;
}

export function authorizationUrl(options: {
  readonly discovery: OidcDiscovery;
  readonly provider: OidcProviderConfig;
  readonly redirectUri: string;
  readonly state: string;
  readonly nonce: string;
  readonly challenge: string;
}): string {
  const url = new URL(options.discovery.authorization_endpoint);
  const scopes = ["openid", ...(options.provider.scopes ?? ["profile", "email"])];
  url.search = new URLSearchParams({
    client_id: options.provider.clientId,
    response_type: "code",
    scope: [...new Set(scopes)].join(" "),
    redirect_uri: options.redirectUri,
    state: options.state,
    nonce: options.nonce,
    code_challenge: options.challenge,
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

const CALLBACK_PAGE = `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Jarvis</title>
<body style="font-family:sans-serif;margin:4em auto;max-width:32em;text-align:center">
<h1>Connexion terminée</h1><p>Vous pouvez fermer cet onglet et revenir à Jarvis.</p></body></html>`;

/**
 * Écoute le retour du navigateur sur la boucle locale, sur un port libre. Seul `/callback` avec
 * le bon `state` est accepté ; le serveur s'arrête au premier retour, à l'expiration ou à l'abandon.
 */
export async function listenForCallback(options: {
  readonly state: string;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}): Promise<{ redirectUri: string; code: Promise<string> }> {
  let settle: { resolve: (code: string) => void; reject: (error: Error) => void } | undefined;
  const code = new Promise<string>((resolve, reject) => {
    settle = { resolve, reject };
  });
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/callback") {
      response.writeHead(404).end();
      return;
    }
    const error = url.searchParams.get("error");
    const returnedState = url.searchParams.get("state");
    const returnedCode = url.searchParams.get("code");
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(CALLBACK_PAGE);
    if (error) finish(new Error(`Connexion refusée : ${error}`));
    else if (returnedState !== options.state)
      finish(new Error("Réponse de connexion invalide (state)."));
    else if (!returnedCode) finish(new Error("Réponse de connexion sans code."));
    else finish(returnedCode);
  });
  const timer = setTimeout(() => finish(new Error("Connexion expirée.")), options.timeoutMs);
  const onAbort = () => finish(new Error("Connexion annulée."));
  options.signal?.addEventListener("abort", onAbort, { once: true });
  function finish(result: string | Error): void {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
    server.close();
    if (typeof result === "string") settle?.resolve(result);
    else settle?.reject(result);
  }
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return { redirectUri: `http://127.0.0.1:${port}/callback`, code };
}

export async function tokenRequest(
  discovery: OidcDiscovery,
  body: Record<string, string>,
  fetchImpl: Fetch = fetch,
): Promise<TokenResponse> {
  return json<TokenResponse>(
    await fetchImpl(discovery.token_endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body).toString(),
    }),
    "Jetons OIDC",
  );
}

interface JwtHeader {
  readonly alg: string;
  readonly kid?: string;
}

const ALGORITHMS: Record<string, { hash: string; pss?: boolean }> = {
  RS256: { hash: "sha256" },
  RS384: { hash: "sha384" },
  RS512: { hash: "sha512" },
  PS256: { hash: "sha256", pss: true },
  ES256: { hash: "sha256" },
  ES384: { hash: "sha384" },
};

function decodePart<T>(part: string | undefined): T {
  if (!part) throw new Error("Jeton mal formé");
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as T;
}

/** Vérifie un jeton d'identité et renvoie ses revendications utiles. */
export function verifyIdToken(
  token: string,
  options: {
    readonly keys: readonly (JsonWebKey & { kid?: string; use?: string })[];
    readonly issuer: string;
    readonly clientId: string;
    /** Absent au rafraîchissement : Keycloak n'y remet pas toujours le nonce. */
    readonly nonce?: string;
    readonly now?: number;
  },
): IdentityClaims {
  const [headerPart, payloadPart, signaturePart] = token.split(".");
  const header = decodePart<JwtHeader>(headerPart);
  const algorithm = ALGORITHMS[header.alg];
  if (!algorithm) throw new Error(`Algorithme de signature refusé : ${header.alg}`);
  const jwk = options.keys.find(
    (key) => (header.kid === undefined || key.kid === header.kid) && key.use !== "enc",
  );
  if (!jwk) throw new Error("Clé de signature inconnue");
  const valid = verify(
    algorithm.hash,
    Buffer.from(`${headerPart}.${payloadPart}`),
    {
      key: createPublicKey({ key: jwk, format: "jwk" }),
      ...(algorithm.pss ? { padding: 6, saltLength: 32 } : {}),
      ...(header.alg.startsWith("ES") ? { dsaEncoding: "ieee-p1363" as const } : {}),
    },
    Buffer.from(signaturePart ?? "", "base64url"),
  );
  if (!valid) throw new Error("Signature du jeton invalide");
  const claims = decodePart<Record<string, unknown>>(payloadPart);
  const now = Math.floor((options.now ?? Date.now()) / 1000);
  if (String(claims.iss).replace(/\/$/, "") !== options.issuer.replace(/\/$/, "")) {
    throw new Error("Émetteur du jeton inattendu");
  }
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience.includes(options.clientId)) throw new Error("Jeton destiné à un autre client");
  if (typeof claims.exp !== "number" || claims.exp < now - 60) throw new Error("Jeton expiré");
  if (options.nonce !== undefined && claims.nonce !== options.nonce) {
    throw new Error("Réponse de connexion invalide (nonce).");
  }
  if (typeof claims.sub !== "string") throw new Error("Jeton sans identifiant d'utilisateur");
  return {
    sub: claims.sub,
    ...(typeof claims.name === "string" ? { name: claims.name } : {}),
    ...(typeof claims.preferred_username === "string"
      ? { preferred_username: claims.preferred_username }
      : {}),
    ...(typeof claims.email === "string" ? { email: claims.email } : {}),
    roles: rolesFromClaims(claims, options.clientId),
  };
}

/** Rôles lus dans `roles`, `realm_access.roles` et `resource_access.<client>.roles`. */
export function rolesFromClaims(claims: Record<string, unknown>, clientId: string): string[] {
  const roles = new Set<string>();
  const add = (value: unknown) => {
    if (Array.isArray(value))
      for (const role of value) if (typeof role === "string") roles.add(role);
  };
  add(claims.roles);
  add((claims.realm_access as { roles?: unknown } | undefined)?.roles);
  add(
    (claims.resource_access as Record<string, { roles?: unknown }> | undefined)?.[clientId]?.roles,
  );
  return [...roles].sort();
}

export async function fetchJwks(
  discovery: OidcDiscovery,
  fetchImpl: Fetch = fetch,
): Promise<(JsonWebKey & { kid?: string; use?: string })[]> {
  const set = await json<{ keys?: (JsonWebKey & { kid?: string; use?: string })[] }>(
    await fetchImpl(discovery.jwks_uri),
    "Clés OIDC",
  );
  return set.keys ?? [];
}
