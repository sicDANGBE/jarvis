import { generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  INIT_CACHE_FILE,
  InitClient,
  initNetworkPolicy,
  nextInitDelay,
  openInitEnvelope,
  parseServerBlock,
  plainDenial,
  readInitServerConfig,
  startupFieldsChanged,
} from "../../electron/jarvis/init-server";

const NOW = new Date("2026-12-27T10:00:00Z");

function keyPair() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const seal = (bundle: Record<string, unknown>, keyId?: string) => {
    const payload = Buffer.from(JSON.stringify(bundle));
    return {
      payload: payload.toString("base64"),
      signature: sign(null, payload, privateKey).toString("base64"),
      ...(keyId ? { keyId } : {}),
    };
  };
  return { pem, seal };
}

function bundle(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    issuedAt: "2026-12-27T08:00:00Z",
    expiresAt: "2027-01-10T08:00:00Z",
    systemPrompt: "Agence",
    egress: { mode: "intranet", hosts: [] },
    ...overrides,
  };
}

interface Seen {
  readonly headers: Record<string, string>;
}

/** A fake server: each call answers with the next response and records the request headers. */
function fakeServer(responses: (() => Response)[]) {
  const seen: Seen[] = [];
  const fetch = (_url: string, init: RequestInit) => {
    seen.push({ headers: { ...(init.headers as Record<string, string>) } });
    const next = responses.shift();
    if (!next) return Promise.reject(new Error("aucune réponse prévue"));
    return Promise.resolve(next());
  };
  return { seen, fetch };
}

test("le bloc server : https (ou boucle locale), 1 à 5 clés Ed25519, keyId unique", () => {
  const { pem } = keyPair();
  expect(
    parseServerBlock({ url: "https://jarvis.agence.lan/v1/jarvis/init", publicKeys: [{ pem }] }),
  ).toEqual({ url: "https://jarvis.agence.lan/v1/jarvis/init", publicKeys: [{ pem }] });
  expect(parseServerBlock({ url: "http://127.0.0.1:8080/init", publicKeys: [{ pem }] }).url).toBe(
    "http://127.0.0.1:8080/init",
  );
  expect(() =>
    parseServerBlock({ url: "http://jarvis.agence.lan", publicKeys: [{ pem }] }),
  ).toThrow(/https/);
  expect(() =>
    parseServerBlock({ url: "https://u:p@jarvis.agence.lan", publicKeys: [{ pem }] }),
  ).toThrow(/identifiants/);
  expect(() => parseServerBlock({ url: "https://a.lan", publicKeys: [] })).toThrow(/1 à 5/);
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 })
    .publicKey.export({ type: "spki", format: "pem" })
    .toString();
  expect(() => parseServerBlock({ url: "https://a.lan", publicKeys: [{ pem: rsa }] })).toThrow(
    /Ed25519/,
  );
  expect(() =>
    parseServerBlock({
      url: "https://a.lan",
      publicKeys: [
        { keyId: "k", pem },
        { keyId: "k", pem },
      ],
    }),
  ).toThrow(/double/);

  const dir = mkdtempSync(join(tmpdir(), "jarvis-init-config-"));
  try {
    const file = join(dir, "jarvis-config.json");
    expect(readInitServerConfig(file).status).toBe("absent");
    writeFileSync(file, JSON.stringify({ egress: { mode: "open" } }));
    expect(readInitServerConfig(file).status).toBe("absent");
    writeFileSync(
      file,
      JSON.stringify({ server: { url: "https://a.lan", publicKeys: [{ pem }] } }),
    );
    expect(readInitServerConfig(file).status).toBe("loaded");
    writeFileSync(file, JSON.stringify({ server: { url: "ftp://a" } }));
    expect(readInitServerConfig(file)).toMatchObject({ status: "invalid" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rotation : keyId choisit la clé, sans keyId chaque clé est essayée ; llm.apiKey refusé", () => {
  const old = keyPair();
  const next = keyPair();
  const keys = [
    { keyId: "2026", pem: old.pem },
    { keyId: "2027", pem: next.pem },
  ];
  expect(openInitEnvelope(next.seal(bundle(), "2027"), keys, NOW).systemPrompt).toBe("Agence");
  expect(openInitEnvelope(next.seal(bundle()), keys, NOW).systemPrompt).toBe("Agence");
  expect(() => openInitEnvelope(next.seal(bundle(), "2026"), keys, NOW)).toThrow(/signature/);
  expect(() => openInitEnvelope(next.seal(bundle(), "2028"), keys, NOW)).toThrow(/inconnue/);
  expect(() => openInitEnvelope(keyPair().seal(bundle()), keys, NOW)).toThrow(/signature/);
  const withKey = bundle({
    llm: { baseUrl: "https://llm.lan/v1", apiKey: "sk-x", models: [{ id: "m" }] },
  });
  expect(() => openInitEnvelope(old.seal(withKey), keys, NOW)).toThrow(/llm.apiKey/);
});

test("client : 200, 304, retour arrière, 401 puis anonyme, 403 gardé, panne, cache expiré", async () => {
  const { pem, seal } = keyPair();
  const dir = mkdtempSync(join(tmpdir(), "jarvis-init-client-"));
  let now = NOW;
  const tokens = ["jeton-1"];
  try {
    const server = { url: "https://jarvis.agence.lan/v1/jarvis/init", publicKeys: [{ pem }] };
    const make = (responses: (() => Response)[]) => {
      const fake = fakeServer(responses);
      const client = new InitClient({
        server,
        directory: dir,
        fetch: fake.fetch,
        now: () => now,
        accessToken: () => tokens[0],
        refreshAccessToken: () => {
          tokens[0] = "jeton-2";
          return Promise.resolve();
        },
      });
      return { client, seen: fake.seen };
    };

    // 200 : cached as is, and the request says nothing about this computer.
    tokens[0] = undefined as unknown as string;
    let { client, seen } = make([() => Response.json(seal(bundle()))]);
    expect(await client.refresh()).toMatchObject({ kind: "updated" });
    expect(seen[0]!.headers).toEqual({ accept: "application/json", "user-agent": "Jarvis" });
    expect(existsSync(join(dir, INIT_CACHE_FILE))).toBe(true);
    expect(client.readCache()).toMatchObject({ expired: false });

    // 304 : If-None-Match carries the cached issuedAt.
    ({ client, seen } = make([() => new Response(null, { status: 304 })]));
    expect(await client.refresh()).toEqual({ kind: "unchanged" });
    expect(seen[0]!.headers["if-none-match"]).toBe('"2026-12-27T08:00:00Z"');

    // An older, well-signed bundle is refused and the cache is kept.
    ({ client } = make([
      () => Response.json(seal(bundle({ issuedAt: "2026-12-01T00:00:00Z", systemPrompt: "x" }))),
    ]));
    expect(await client.refresh()).toMatchObject({ kind: "failed", error: /retour arrière/ });
    expect(client.readCache()?.bundle.systemPrompt).toBe("Agence");

    // 401 : one token refresh, then the anonymous call.
    tokens[0] = "jeton-1";
    ({ client, seen } = make([
      () => new Response(null, { status: 401 }),
      () => new Response(null, { status: 401 }),
      () => Response.json(seal(bundle({ issuedAt: "2026-12-27T09:00:00Z" }))),
    ]));
    expect(await client.refresh()).toMatchObject({ kind: "updated" });
    expect(seen.map((entry) => entry.headers.authorization)).toEqual([
      "Bearer jeton-1",
      "Bearer jeton-2",
      undefined,
    ]);

    // 403 : plain text, kept until the next favourable answer.
    ({ client } = make([
      () => new Response("Compte\u0007 désactivé.\n\nVoyez le support.", { status: 403 }),
    ]));
    expect(await client.refresh()).toEqual({
      kind: "denied",
      message: "Compte désactivé. Voyez le support.",
    });
    expect(client.readDenial()).toBe("Compte désactivé. Voyez le support.");
    ({ client } = make([() => new Response(null, { status: 304 })]));
    expect(await client.refresh()).toEqual({ kind: "unchanged" });
    expect(client.readDenial()).toBeUndefined();

    // Server down: failure, the cache stays; once expired, it is still readable as expired.
    ({ client } = make([]));
    expect(await client.refresh()).toMatchObject({ kind: "failed" });
    now = new Date("2027-02-01T00:00:00Z");
    expect(client.readCache()).toMatchObject({ expired: true });
    // A forged cache is not read at all.
    writeFileSync(join(dir, INIT_CACHE_FILE), JSON.stringify(keyPair().seal(bundle())));
    expect(client.readCache()).toBeUndefined();
    expect(readFileSync(join(dir, INIT_CACHE_FILE), "utf8")).toContain("payload");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("attente croissante après un échec, 6 h après un succès ; refus en texte brut borné", () => {
  expect(nextInitDelay(0)).toBe(6 * 3600_000);
  expect(nextInitDelay(1)).toBe(60_000);
  expect(nextInitDelay(3)).toBe(240_000);
  expect(nextInitDelay(30)).toBe(6 * 3600_000);
  expect(plainDenial("")).toMatch(/refusé/);
  expect(plainDenial("a".repeat(500))).toHaveLength(300);
});

test("réseau : l'hôte du serveur reste joignable ; restreint, ni Internet ni ouverture", () => {
  const url = "https://jarvis.agence.lan:8443/v1/jarvis/init";
  const host = "jarvis.agence.lan:8443";
  expect(initNetworkPolicy({ mode: "intranet", hosts: ["a.lan"] }, url, false)).toEqual({
    mode: "intranet",
    hosts: ["a.lan", host],
  });
  expect(initNetworkPolicy({ mode: "open", hosts: [] }, url, false)).toEqual({
    mode: "open",
    hosts: [],
  });
  expect(initNetworkPolicy({ mode: "open", hosts: [] }, url, true)).toEqual({
    mode: "intranet",
    hosts: [host],
  });
  expect(initNetworkPolicy({ mode: "deny-all", hosts: [] }, url, true)).toEqual({
    mode: "allowlist",
    hosts: [host],
  });
});

test("seuls les champs lus au démarrage demandent un redémarrage", () => {
  const { pem, seal } = keyPair();
  const keys = [{ pem }];
  const first = openInitEnvelope(seal(bundle()), keys, NOW);
  const settingsOnly = openInitEnvelope(
    seal(bundle({ settings: { "network.internet": { value: false, locked: true } } })),
    keys,
    NOW,
  );
  expect(startupFieldsChanged(first, settingsOnly)).toEqual([]);
  const withUpdates = openInitEnvelope(seal(bundle({ updates: { channel: "stable" } })), keys, NOW);
  expect(startupFieldsChanged(first, withUpdates)).toEqual(["updates"]);
  expect(startupFieldsChanged(undefined, first)).toEqual([]);
});
