import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

import { toolAllowed } from "../../contracts/tool-policy";
import { parseManagedConfig } from "../../electron/jarvis/managed-config";
import { createPackageCapabilities } from "../../electron/jarvis/package-capabilities";
import { PackageStore } from "../../electron/jarvis/package-store";
import { createToolPolicyExtension } from "../../electron/jarvis/tool-policy-extension";

const base = {
  version: 1,
  issuedAt: "2026-11-26T19:00:00Z",
  expiresAt: "2026-12-03T19:00:00Z",
  systemPrompt: "Tu es l'assistant de l'agence.",
  egress: { mode: "allowlist", hosts: [] },
  packages: [],
  knowledge: [],
  features: { developerMode: false },
};

test("le bloc tools se lit, et un bloc invalide est refusé avec la raison", () => {
  const config = parseManagedConfig({
    ...base,
    tools: {
      allowed: ["read", "office_*", "mcp:jira"],
      suggested: [
        {
          id: "@agence/outils-jira",
          label: { fr: "Jira", en: "Jira" },
          source: { kind: "git", url: "https://git.agence.fr/outils-jira.git" },
        },
      ],
    },
  });
  expect(config.tools).toEqual({
    allowed: ["read", "office_*", "mcp:jira"],
    suggested: [
      {
        id: "@agence/outils-jira",
        label: { fr: "Jira", en: "Jira" },
        source: { kind: "git", url: "https://git.agence.fr/outils-jira.git" },
      },
    ],
  });
  expect(parseManagedConfig({ ...base, tools: {} }).tools).toEqual({ suggested: [] });
  expect(parseManagedConfig(base).tools).toBeUndefined();

  const refused: readonly (readonly [unknown, RegExp])[] = [
    ["tout", /tools doit être un objet/],
    [{ allowed: "read" }, /liste de chaînes/],
    [{ allowed: ["re ad"] }, /motif invalide/],
    [{ allowed: ["a*b"] }, /motif invalide/],
    [{ suggested: [{ id: "Pas Bon", label: "x", source: {} }] }, /nom du paquet/],
    [{ suggested: [{ id: "x", label: "", source: {} }] }, /label/],
    [
      { suggested: [{ id: "x", label: "X", source: { kind: "git", url: "http://x" } }] },
      /https ou ssh/,
    ],
    [
      { suggested: [{ id: "x", label: "X", source: { kind: "folder", path: "relatif" } }] },
      /chemin absolu/,
    ],
    [
      {
        suggested: [
          { id: "x", label: "X", source: { kind: "folder", path: "/a" } },
          { id: "x", label: "Y", source: { kind: "folder", path: "/b" } },
        ],
      },
      /en double/,
    ],
  ];
  for (const [tools, reason] of refused) {
    expect(() => parseManagedConfig({ ...base, tools })).toThrow(reason);
  }
});

test("un outil est permis s'il est nommé ou couvert par un préfixe ; sans liste, tout l'est", () => {
  const allowed = ["read", "office_*"];
  expect(toolAllowed("read", allowed)).toBe(true);
  expect(toolAllowed("office_word", allowed)).toBe(true);
  expect(toolAllowed("bash", allowed)).toBe(false);
  expect(toolAllowed("reader", allowed)).toBe(false);
  expect(toolAllowed("bash", ["*"])).toBe(true);
  expect(toolAllowed("bash", [])).toBe(false);
  expect(toolAllowed("bash", undefined)).toBe(true);
});

test("l'extension retire les outils non validés et refuse leur appel", async () => {
  let allowed: readonly string[] | undefined = ["read", "office_*"];
  let active = ["read", "bash", "write", "office_word"];
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  const audited: string[] = [];
  await createToolPolicyExtension({
    allowed: () => allowed,
    refusal: (tool) => `refusé : ${tool}`,
    audit: (sessionId, tool) => audited.push(`${sessionId}:${tool}`),
  })({
    on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) =>
      handlers.set(name, handler),
    getActiveTools: () => active,
    setActiveTools: (next: string[]) => {
      active = next;
    },
  } as never);
  const ctx = { sessionManager: { getSessionId: () => "s1" } };

  handlers.get("session_start")!({}, ctx);
  expect(active).toEqual(["read", "office_word"]);
  // A tool added during the session is withdrawn before the next turn.
  active = [...active, "browser_open"];
  handlers.get("before_agent_start")!({}, ctx);
  expect(active).toEqual(["read", "office_word"]);

  const call = (toolName: string) => handlers.get("tool_call")!({ toolName, input: {} }, ctx);
  expect(call("read")).toBeUndefined();
  expect(call("bash")).toEqual({ block: true, reason: "refusé : bash" });
  expect(audited).toEqual(["s1:bash"]);

  // Without a list, nothing is withdrawn or refused.
  allowed = undefined;
  active = ["read", "bash"];
  handlers.get("before_agent_start")!({}, ctx);
  expect(active).toEqual(["read", "bash"]);
  expect(call("bash")).toBeUndefined();
});

test("un outil proposé par l'agence s'installe en un clic, pour tous les projets", async () => {
  const agentDir = await mkdtemp(join(tmpdir(), "jarvis-tools-"));
  const source = await mkdtemp(join(tmpdir(), "jarvis-tools-src-"));
  await writeFile(join(source, "index.ts"), "export default () => {};\n");
  await writeFile(
    join(source, "package.json"),
    JSON.stringify({ name: "outils-jira", version: "1.0.0", pi: { extensions: ["./index.ts"] } }),
  );
  const store = new PackageStore({
    agentDir,
    jarvisVersion: "1.2.0",
    catalogs: () => [],
    checkUrl: async () => ({ allowed: true }),
  });
  const activated: string[] = [];
  let suggested = [
    { id: "outils-jira", label: "Jira", source: { kind: "folder" as const, path: source } },
    { id: "autre-nom", label: "Faux", source: { kind: "folder" as const, path: source } },
  ];
  const packages = createPackageCapabilities({
    store,
    workspaces: () => [{ id: "w1", path: "/tmp/w1" }],
    setActive: async (workspaceId, path, scope, active) => {
      activated.push(`${workspaceId}:${scope}:${String(active)}:${path.split("/").pop()}`);
      return {} as never;
    },
    chooseTitle: () => "",
    suggested: () => suggested,
  });

  expect((await packages.state()).suggested).toEqual([
    { id: "outils-jira", label: "Jira" },
    { id: "autre-nom", label: "Faux" },
  ]);
  const state = await packages.installSuggested("outils-jira");
  expect(activated).toEqual(["w1:user:true:outils-jira"]);
  expect(state.suggested[0]).toEqual({
    id: "outils-jira",
    label: "Jira",
    installedVersion: "1.0.0",
  });

  // The package received must be the one the agency named; only offered packages install.
  await expect(packages.installSuggested("autre-nom")).rejects.toThrow(/s'appelle « outils-jira »/);
  await expect(packages.installSuggested("inconnu")).rejects.toThrow(/ne propose pas/);
  suggested = [];
  await expect(packages.installSuggested("outils-jira")).rejects.toThrow(/ne propose pas/);
});
