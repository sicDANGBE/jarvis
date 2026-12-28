import { expect, test } from "@playwright/test";

import type { NewMcpServer } from "@jarvis/pi-sdk-driver";
import { McpCatalog, parseMcpCatalog } from "../../electron/jarvis/mcp-catalog";

const docs = {
  id: "docs",
  label: { fr: "Documentation", en: "Docs" },
  url: "https://mcp.agence.fr/docs",
  headers: { Authorization: "Bearer {{secret:docs-token}}" },
  secrets: [{ name: "docs-token", label: "Jeton de la documentation" }],
};
const local = {
  id: "fichiers",
  label: "Fichiers",
  command: "npx",
  args: ["-y", "serveur-fichiers"],
  env: { MODE: "lecture" },
};

test("le catalogue se lit, et une entrée invalide est refusée avec la raison", () => {
  expect(parseMcpCatalog([docs, local])).toEqual([
    {
      id: "docs",
      label: { fr: "Documentation", en: "Docs" },
      server: {
        url: "https://mcp.agence.fr/docs",
        headers: { Authorization: "Bearer {{secret:docs-token}}" },
      },
      secrets: [{ name: "docs-token", label: "Jeton de la documentation" }],
    },
    {
      id: "fichiers",
      label: "Fichiers",
      server: { command: "npx", args: ["-y", "serveur-fichiers"], env: { MODE: "lecture" } },
      secrets: [],
    },
  ]);
  const refused: readonly (readonly [unknown, RegExp])[] = [
    [{}, /liste de 50/],
    [[{ ...local, id: "pas bon" }], /\.id/],
    [[local, { ...local, id: "fichiers" }], /en double/],
    [
      [
        { ...local, id: "a-b" },
        { ...local, id: "a_b" },
      ],
      /en double/,
    ],
    [[{ ...docs, url: "ftp://x" }], /http\(s\)/],
    [[{ ...docs, url: "https://u:p@x" }], /identifiants dans l'URL/],
    [[{ ...docs, command: "x" }], /pas les deux/],
    [[{ id: "x", label: "X" }], /url ou command/],
    [[{ ...docs, secrets: [] }], /absent de « secrets »/],
    [[docs, { ...local, secrets: [{ name: "docs-token", label: "T" }] }], /sert déjà à docs/],
    [[{ ...local, env: { "1A": "x" } }], /nom invalide/],
  ];
  for (const [raw, reason] of refused) expect(() => parseMcpCatalog(raw)).toThrow(reason);
});

function harness(installed: string[] = []) {
  const vault = new Map<string, string>();
  const bindings: { secret: string; server: string; target: string }[] = [];
  const added: NewMcpServer[] = [];
  const catalog = new McpCatalog({
    catalog: () => parseMcpCatalog([docs, local]),
    installedNames: async () => installed,
    hasSecret: async (name) => vault.has(name),
    storeSecret: async (name, value) => {
      vault.set(name, value);
    },
    bindSecret: (binding) => bindings.push(binding),
    addServer: async (server) => {
      added.push(server);
      installed.push(server.name);
    },
    removeServer: async (name) => {
      installed.splice(installed.indexOf(name), 1);
    },
  });
  return { catalog, vault, bindings, added, installed };
}

test("installer demande les identifiants manquants, les range au coffre et les lie au serveur", async () => {
  const { catalog, vault, bindings, added, installed } = harness();
  expect(
    (await catalog.list()).map(({ id, installed: on, secrets }) => ({ id, on, secrets })),
  ).toEqual([
    {
      id: "docs",
      on: false,
      secrets: [{ name: "docs-token", label: "Jeton de la documentation", stored: false }],
    },
    { id: "fichiers", on: false, secrets: [] },
  ]);
  await expect(catalog.install("docs", {})).rejects.toThrow(/Identifiant manquant : docs-token/);
  expect(added).toEqual([]);

  await catalog.install("docs", { "docs-token": " jeton-123 " });
  expect(vault.get("docs-token")).toBe("jeton-123");
  expect(bindings).toEqual([
    { secret: "docs-token", server: "docs", target: "https://mcp.agence.fr/docs" },
  ]);
  // mcp.json receives the reference, never the value.
  expect(added[0]).toEqual({
    name: "docs",
    url: "https://mcp.agence.fr/docs",
    headers: { Authorization: "Bearer {{secret:docs-token}}" },
  });
  await expect(catalog.install("docs", {})).rejects.toThrow(/déjà installé/);

  // Removed, then installed again: the secret already in the vault is reused.
  await catalog.remove("docs");
  expect(installed).toEqual([]);
  await catalog.install("docs", {});
  expect((await catalog.list())[0]).toMatchObject({ installed: true, secrets: [{ stored: true }] });

  await catalog.install("fichiers", {});
  expect(added.at(-1)).toEqual({
    name: "fichiers",
    command: "npx",
    args: ["-y", "serveur-fichiers"],
    env: { MODE: "lecture" },
  });
  await expect(catalog.install("inconnu", {})).rejects.toThrow(/ne propose pas/);
  await expect(catalog.remove("inconnu")).rejects.toThrow(/ne propose pas/);
});
