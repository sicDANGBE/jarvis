/**
 * Session de l'utilisateur authentifié par OIDC (issue #16, décision D6).
 *
 * Tient l'état de connexion, l'utilisateur (nom, rôles, administrateur) et les jetons. Le jeton
 * d'accès reste en mémoire ; le jeton de rafraîchissement est chiffré par le trousseau dans
 * `<userData>/auth-session.enc` pour rouvrir la session au lancement suivant, et renouvelé à
 * chaque usage (rotation côté Keycloak). Sans trousseau, rien n'est gardé : il faut se reconnecter.
 */
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";

import type { AuthState } from "../../contracts/auth";
import type { DesktopUser } from "../../contracts/user";
import {
  authorizationUrl,
  createPkce,
  discover,
  fetchJwks,
  listenForCallback,
  randomToken,
  tokenRequest,
  verifyIdToken,
  type Fetch,
  type IdentityClaims,
  type OidcDiscovery,
  type OidcProviderConfig,
  type TokenResponse,
} from "./oidc";
import type { SecretCipher } from "./secret-vault";

const DEFAULT_ADMIN_ROLE = "jarvis-admin";
const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;
/** Renouvelle le jeton d'accès un peu avant son expiration. */
const REFRESH_MARGIN_S = 30;

interface StoredSession {
  readonly providerId: string;
  readonly refreshToken: string;
}

export interface AuthSessionOptions {
  readonly providers: readonly OidcProviderConfig[];
  readonly storePath: string;
  /** Chiffrement du jeton de rafraîchissement ; undefined si le trousseau manque. */
  readonly cipher: () => SecretCipher | undefined;
  readonly openBrowser: (url: string) => Promise<void>;
  readonly onChange: (state: AuthState) => void;
  readonly fetch?: Fetch;
  readonly timeoutMs?: number;
}

export function userFromClaims(claims: IdentityClaims, provider: OidcProviderConfig): DesktopUser {
  return {
    displayName: claims.name ?? claims.preferred_username ?? claims.email ?? claims.sub,
    isAdmin: claims.roles.includes(provider.adminRole ?? DEFAULT_ADMIN_ROLE),
    source: "oidc",
    ...(claims.preferred_username ? { username: claims.preferred_username } : {}),
    ...(claims.email ? { email: claims.email } : {}),
    roles: claims.roles,
    providerLabel: provider.label,
  };
}

export class AuthSession {
  private status: AuthState["status"] = "signed-out";
  private provider: OidcProviderConfig | undefined;
  private discovery: OidcDiscovery | undefined;
  private user: DesktopUser | undefined;
  private error: string | undefined;
  private accessToken: string | undefined;
  private refreshToken: string | undefined;
  private refreshTimer: NodeJS.Timeout | undefined;
  private pending: AbortController | undefined;

  constructor(private readonly options: AuthSessionOptions) {}

  state(): AuthState {
    return {
      required: this.options.providers.length > 0,
      providers: this.options.providers.map(({ id, label }) => ({ id, label })),
      status: this.status,
      ...(this.provider ? { providerId: this.provider.id } : {}),
      ...(this.user ? { user: this.user } : {}),
      ...(this.error ? { error: this.error } : {}),
    };
  }

  currentUser(): DesktopUser | undefined {
    return this.user;
  }

  /** Jeton d'accès courant, pour authentifier les appels vers l'agence (issue #18). */
  currentAccessToken(): string | undefined {
    return this.accessToken;
  }

  /** Rafraîchit le jeton d'accès maintenant (appel d'initialisation refusé en 401, issue #100). */
  refreshAccessToken(): Promise<void> {
    return this.refresh();
  }

  /** Rouvre la session du lancement précédent, si un jeton de rafraîchissement est gardé. */
  async restore(): Promise<void> {
    const stored = this.readStored();
    const provider = this.options.providers.find((entry) => entry.id === stored?.providerId);
    if (!stored || !provider) return;
    this.setStatus("signing-in", provider);
    try {
      const discovery = await discover(provider.issuer, this.options.fetch);
      const tokens = await tokenRequest(
        discovery,
        {
          grant_type: "refresh_token",
          client_id: provider.clientId,
          refresh_token: stored.refreshToken,
        },
        this.options.fetch,
      );
      await this.accept(provider, discovery, tokens);
    } catch (error) {
      this.clearStored();
      this.signedOut(`Session expirée : ${(error as Error).message}`);
    }
  }

  async signIn(providerId: string): Promise<AuthState> {
    const provider = this.options.providers.find((entry) => entry.id === providerId);
    if (!provider) throw new Error(`Fournisseur d'identité inconnu : ${providerId}`);
    this.pending?.abort();
    const controller = new AbortController();
    this.pending = controller;
    this.setStatus("signing-in", provider);
    try {
      const discovery = await discover(provider.issuer, this.options.fetch);
      const pkce = createPkce();
      const state = randomToken();
      const nonce = randomToken();
      const callback = await listenForCallback({
        state,
        timeoutMs: this.options.timeoutMs ?? SIGN_IN_TIMEOUT_MS,
        signal: controller.signal,
      });
      await this.options.openBrowser(
        authorizationUrl({
          discovery,
          provider,
          redirectUri: callback.redirectUri,
          state,
          nonce,
          challenge: pkce.challenge,
        }),
      );
      const code = await callback.code;
      const tokens = await tokenRequest(
        discovery,
        {
          grant_type: "authorization_code",
          client_id: provider.clientId,
          code,
          redirect_uri: callback.redirectUri,
          code_verifier: pkce.verifier,
        },
        this.options.fetch,
      );
      await this.accept(provider, discovery, tokens, nonce);
    } catch (error) {
      this.signedOut((error as Error).message);
    } finally {
      if (this.pending === controller) this.pending = undefined;
    }
    return this.state();
  }

  cancel(): void {
    this.pending?.abort();
  }

  async signOut(): Promise<AuthState> {
    const { discovery, provider, refreshToken } = this;
    this.clearStored();
    this.signedOut(undefined);
    // Ferme aussi la session côté Keycloak ; un échec n'empêche pas la déconnexion locale.
    if (discovery?.end_session_endpoint && provider && refreshToken) {
      await (this.options.fetch ?? fetch)(discovery.end_session_endpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: provider.clientId,
          refresh_token: refreshToken,
        }).toString(),
      }).catch((error: unknown) => console.warn("[jarvis] OIDC logout failed", error));
    }
    return this.state();
  }

  dispose(): void {
    clearTimeout(this.refreshTimer);
    this.pending?.abort();
  }

  private async accept(
    provider: OidcProviderConfig,
    discovery: OidcDiscovery,
    tokens: TokenResponse,
    nonce?: string,
  ): Promise<void> {
    if (!tokens.id_token) throw new Error("Le fournisseur n'a pas renvoyé de jeton d'identité.");
    const keys = await fetchJwks(discovery, this.options.fetch);
    const claims = verifyIdToken(tokens.id_token, {
      keys,
      issuer: discovery.issuer,
      clientId: provider.clientId,
      ...(nonce === undefined ? {} : { nonce }),
    });
    this.provider = provider;
    this.discovery = discovery;
    this.user = userFromClaims(claims, provider);
    this.accessToken = tokens.access_token;
    if (tokens.refresh_token) {
      this.refreshToken = tokens.refresh_token;
      this.writeStored({ providerId: provider.id, refreshToken: tokens.refresh_token });
    }
    this.error = undefined;
    this.status = "signed-in";
    this.scheduleRefresh(tokens.expires_in);
    this.options.onChange(this.state());
  }

  private scheduleRefresh(expiresIn: number | undefined): void {
    clearTimeout(this.refreshTimer);
    if (!expiresIn || !this.refreshToken) return;
    const delay = Math.max(5, expiresIn - REFRESH_MARGIN_S) * 1000;
    this.refreshTimer = setTimeout(() => {
      this.refresh().catch((error: unknown) => console.error("[jarvis] OIDC refresh", error));
    }, delay);
    this.refreshTimer.unref();
  }

  private async refresh(): Promise<void> {
    const { provider, discovery, refreshToken } = this;
    if (!provider || !discovery || !refreshToken) return;
    try {
      const tokens = await tokenRequest(
        discovery,
        { grant_type: "refresh_token", client_id: provider.clientId, refresh_token: refreshToken },
        this.options.fetch,
      );
      await this.accept(provider, discovery, tokens);
    } catch (error) {
      this.clearStored();
      this.signedOut(`Session expirée : ${(error as Error).message}`);
    }
  }

  private setStatus(status: AuthState["status"], provider: OidcProviderConfig): void {
    this.status = status;
    this.provider = provider;
    this.error = undefined;
    this.options.onChange(this.state());
  }

  private signedOut(error: string | undefined): void {
    clearTimeout(this.refreshTimer);
    this.status = "signed-out";
    this.user = undefined;
    this.accessToken = undefined;
    this.refreshToken = undefined;
    this.discovery = undefined;
    this.error = error;
    this.options.onChange(this.state());
  }

  private readStored(): StoredSession | undefined {
    const cipher = this.options.cipher();
    if (!cipher || !existsSync(this.options.storePath)) return undefined;
    try {
      const file = JSON.parse(readFileSync(this.options.storePath, "utf8")) as { data: string };
      return JSON.parse(cipher.decrypt(Buffer.from(file.data, "base64"))) as StoredSession;
    } catch {
      return undefined;
    }
  }

  private writeStored(session: StoredSession): void {
    const cipher = this.options.cipher();
    if (!cipher) return;
    const temporary = `${this.options.storePath}.${process.pid}.tmp`;
    writeFileSync(
      temporary,
      JSON.stringify({
        version: 1,
        data: cipher.encrypt(JSON.stringify(session)).toString("base64"),
      }),
      { mode: 0o600 },
    );
    renameSync(temporary, this.options.storePath);
  }

  private clearStored(): void {
    try {
      unlinkSync(this.options.storePath);
    } catch {
      // Nothing stored.
    }
  }
}
