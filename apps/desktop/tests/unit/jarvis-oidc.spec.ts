import { generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium, expect, test } from "@playwright/test";

import { AuthSession } from "../../electron/jarvis/auth-session";
import { createPkce, rolesFromClaims, verifyIdToken } from "../../electron/jarvis/oidc";
import { TEST_ONLY_CIPHER } from "../../electron/jarvis/vault-service";

const ISSUER = "http://127.0.0.1:8180/realms/agence";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", use: "sig" };

function signedToken(claims: Record<string, unknown>, kid = "k1"): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", kid })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), privateKey);
  return `${header}.${payload}.${signature.toString("base64url")}`;
}

const valid = {
  iss: ISSUER,
  aud: "jarvis-desktop",
  sub: "u1",
  exp: Math.floor(Date.now() / 1000) + 300,
  nonce: "n1",
  name: "Alice Admin",
  roles: ["jarvis-user", "jarvis-admin"],
};
const check = { keys: [jwk], issuer: ISSUER, clientId: "jarvis-desktop", nonce: "n1" };

test.describe("connexion OIDC", () => {
  test("PKCE : vérificateur aléatoire et défi S256", () => {
    const a = createPkce();
    expect(a.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.challenge).not.toBe(a.verifier);
    expect(createPkce().verifier).not.toBe(a.verifier);
  });

  test("accepte un jeton valide et lit les rôles", () => {
    expect(verifyIdToken(signedToken(valid), check)).toMatchObject({
      sub: "u1",
      name: "Alice Admin",
      roles: ["jarvis-admin", "jarvis-user"],
    });
    expect(
      rolesFromClaims(
        { realm_access: { roles: ["a"] }, resource_access: { "jarvis-desktop": { roles: ["b"] } } },
        "jarvis-desktop",
      ),
    ).toEqual(["a", "b"]);
  });

  test("refuse signature, émetteur, audience, expiration et nonce invalides", () => {
    const token = signedToken(valid);
    const [h, p] = token.split(".");
    expect(() => verifyIdToken(`${h}.${p}.AAAA`, check)).toThrow(/Signature/);
    expect(() => verifyIdToken(signedToken({ ...valid, iss: "http://evil" }), check)).toThrow(
      /Émetteur/,
    );
    expect(() => verifyIdToken(signedToken({ ...valid, aud: "autre" }), check)).toThrow(
      /autre client/,
    );
    expect(() => verifyIdToken(signedToken({ ...valid, exp: 1000 }), check)).toThrow(/expiré/);
    expect(() => verifyIdToken(signedToken({ ...valid, nonce: "x" }), check)).toThrow(/nonce/);
    expect(() => verifyIdToken(signedToken(valid, "inconnue"), check)).toThrow(/Clé/);
    const none = `${Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url")}.${p}.`;
    expect(() => verifyIdToken(none, check)).toThrow(/Algorithme/);
  });
});

// Contre le Keycloak de développement (scripts/dev-keycloak.sh), s'il tourne.
test.describe("connexion OIDC contre Keycloak", () => {
  test.beforeAll(async () => {
    const up = await fetch(`${ISSUER}/.well-known/openid-configuration`).then(
      (response) => response.ok,
      () => false,
    );
    test.skip(!up, "Keycloak de développement non lancé (scripts/dev-keycloak.sh)");
  });

  test("se connecte, lit les rôles, rouvre la session puis se déconnecte", async () => {
    test.setTimeout(60_000);
    const storePath = join(mkdtempSync(join(tmpdir(), "jarvis-oidc-")), "auth-session.enc");
    // JARVIS_TEST_CHROMIUM : un Chromium déjà installé quand celui de Playwright manque.
    const executablePath = process.env.JARVIS_TEST_CHROMIUM;
    const browser = await chromium
      .launch(executablePath ? { executablePath } : {})
      .catch((error: unknown) => {
        test.skip(true, `Chromium indisponible (JARVIS_TEST_CHROMIUM) : ${String(error)}`);
        throw error;
      });
    const login = (username: string) => async (url: string) => {
      const page = await browser.newPage();
      await page.goto(url);
      await page.fill("#username", username);
      await page.fill("#password", username);
      await page.click("#kc-login");
      await page.waitForURL(/127\.0\.0\.1:\d+\/callback/);
      await page.close();
    };
    const provider = { id: "agence", label: "Agence", issuer: ISSUER, clientId: "jarvis-desktop" };
    try {
      const session = new AuthSession({
        providers: [provider],
        storePath,
        cipher: () => TEST_ONLY_CIPHER,
        openBrowser: login("alice"),
        onChange: () => undefined,
      });
      const state = await session.signIn("agence");
      expect(state.error).toBeUndefined();
      expect(state).toMatchObject({
        status: "signed-in",
        user: { displayName: "Alice Admin", isAdmin: true, username: "alice" },
      });
      expect(session.currentAccessToken()).toBeTruthy();

      // Au lancement suivant, la session se rouvre sans navigateur.
      const reopened = new AuthSession({
        providers: [provider],
        storePath,
        cipher: () => TEST_ONLY_CIPHER,
        openBrowser: () => Promise.reject(new Error("pas de navigateur attendu")),
        onChange: () => undefined,
      });
      await reopened.restore();
      expect(reopened.state()).toMatchObject({ status: "signed-in", user: { username: "alice" } });
      expect((await reopened.signOut()).status).toBe("signed-out");

      // Après déconnexion, rien à rouvrir ; bob n'est pas administrateur.
      const after = new AuthSession({
        providers: [provider],
        storePath,
        cipher: () => TEST_ONLY_CIPHER,
        openBrowser: login("bob"),
        onChange: () => undefined,
      });
      await after.restore();
      expect(after.state().status).toBe("signed-out");
      expect((await after.signIn("agence")).user).toMatchObject({
        username: "bob",
        isAdmin: false,
      });
      session.dispose();
      after.dispose();
    } finally {
      await browser.close();
    }
  });
});

// Carte à puce via le fournisseur d'identité (issue #17) : Keycloak demande le certificat client,
// que le navigateur prend dans la carte (ici, Chromium présente le certificat d'alice). Jarvis
// ne fait que de l'OIDC. Nécessite `scripts/dev-keycloak.sh --x509`.
test.describe("connexion par carte à puce via Keycloak", () => {
  const CARD_ISSUER = "https://127.0.0.1:8443/realms/agence-carte";
  const pki = join(process.env.HOME ?? "", ".cache", "jarvis-dev", "x509");

  /** fetch qui fait confiance à l'autorité de développement, comme un poste d'agence à la sienne. */
  const caFetch = (url: string, init?: RequestInit): Promise<Response> =>
    new Promise((resolve, reject) => {
      const request = httpsRequest(
        url,
        {
          method: init?.method ?? "GET",
          headers: init?.headers as Record<string, string> | undefined,
          ca: readFileSync(join(pki, "ca.pem")),
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("end", () =>
            resolve(new Response(Buffer.concat(chunks), { status: response.statusCode ?? 500 })),
          );
        },
      );
      request.on("error", reject);
      if (typeof init?.body === "string") request.write(init.body);
      request.end();
    });

  test("se connecte avec le certificat d'alice, sans mot de passe", async () => {
    test.setTimeout(60_000);
    const up =
      existsSync(join(pki, "alice.pem")) &&
      (await caFetch(`${CARD_ISSUER}/.well-known/openid-configuration`).then(
        (response) => response.ok,
        () => false,
      ));
    test.skip(!up, "Keycloak de développement sans --x509");
    const executablePath = process.env.JARVIS_TEST_CHROMIUM;
    const browser = await chromium
      .launch(executablePath ? { executablePath } : {})
      .catch((error: unknown) => {
        test.skip(true, `Chromium indisponible (JARVIS_TEST_CHROMIUM) : ${String(error)}`);
        throw error;
      });
    try {
      const context = await browser.newContext({
        ignoreHTTPSErrors: true,
        clientCertificates: [
          {
            origin: "https://127.0.0.1:8443",
            certPath: join(pki, "alice.pem"),
            keyPath: join(pki, "alice.key"),
          },
        ],
      });
      const session = new AuthSession({
        providers: [
          { id: "carte", label: "Carte", issuer: CARD_ISSUER, clientId: "jarvis-desktop" },
        ],
        storePath: join(mkdtempSync(join(tmpdir(), "jarvis-card-")), "auth-session.enc"),
        cipher: () => TEST_ONLY_CIPHER,
        fetch: caFetch,
        openBrowser: async (url) => {
          const page = await context.newPage();
          await page.goto(url);
          // Keycloak montre le certificat reconnu ; aucun champ de mot de passe.
          await expect(page.locator("#password")).toHaveCount(0);
          await expect(page.locator("body")).toContainText("alice");
          await page.click("#kc-login");
          await page.waitForURL(/127\.0\.0\.1:\d+\/callback/);
          await page.close();
        },
        onChange: () => undefined,
      });
      const state = await session.signIn("carte");
      expect(state.error).toBeUndefined();
      expect(state.user).toMatchObject({ username: "alice", isAdmin: true });
      session.dispose();
    } finally {
      await browser.close();
    }
  });
});
