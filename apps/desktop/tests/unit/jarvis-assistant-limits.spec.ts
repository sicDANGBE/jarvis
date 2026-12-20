import { expect, test } from "@playwright/test";

import type { AssistantDefinition } from "../../contracts/assistants";
import {
  absolutePath,
  assistantFolders,
  budgetReached,
  checkToolCall,
  hostAllowed,
  restrictionOf,
  spendOf,
  spendSinceActivation,
} from "../../electron/jarvis/assistant-limits";
import { NetworkGateway } from "../../electron/jarvis/network-gateway";

const home = "/home/marie";
const cwd = "/home/marie/Jarvis/discussion";

const assistant = (technical: AssistantDefinition["technical"]) =>
  ({
    id: "rapports",
    version: 1,
    name: "Rapports",
    business: {} as AssistantDefinition["business"],
    technical,
    origin: "user",
  }) as unknown as AssistantDefinition;

test.describe("limites d'un assistant (#99)", () => {
  test("ses dossiers ne comptent que dans ceux que la discussion accorde", () => {
    expect(absolutePath("~/Documents", cwd, home)).toBe("/home/marie/Documents");
    expect(absolutePath("rapports", cwd, home)).toBe(`${cwd}/rapports`);
    expect(
      assistantFolders(["rapports", "/etc", "~/Documents/clients", "/srv/partage/equipe"], {
        cwd,
        granted: ["/srv/partage"],
        home,
      }),
    ).toEqual([`${cwd}/rapports`, "/srv/partage/equipe"]);
    expect(restrictionOf(assistant({ tools: ["read"] }), { cwd, granted: [], home })).toBe(
      undefined,
    );
    // Aucun dossier valable : l'assistant n'écrit nulle part, il n'en gagne pas.
    expect(restrictionOf(assistant({ folders: ["/etc"] }), { cwd, granted: [], home })).toEqual({
      assistantId: "rapports",
      folders: [],
    });
  });

  test("une écriture hors de ses dossiers est refusée, une commande hors bac à sable aussi", () => {
    const restriction = restrictionOf(assistant({ folders: ["rapports"] }), {
      cwd,
      granted: [],
      home,
    });
    const check = (tool: string, input: unknown) =>
      checkToolCall(tool, input, restriction, { cwd, home });
    expect(check("write", { path: "rapports/mars.md" })).toBe(undefined);
    expect(check("edit", { path: `${cwd}/rapports/sous/avril.md` })).toBe(undefined);
    expect(check("write", { path: "notes.md" })).toEqual({ kind: "folder", path: "notes.md" });
    expect(check("write", { path: "rapports/../notes.md" })).toEqual({
      kind: "folder",
      path: "rapports/../notes.md",
    });
    expect(check("office_convert", { path: "/tmp/a.docx" })).toEqual({
      kind: "folder",
      path: "/tmp/a.docx",
    });
    expect(check("office_export", { format: "pdf" })).toBe(undefined);
    expect(check("create_child_thread", { prompt: "x" })).toEqual({ kind: "unconfinable" });
    expect(check("host_command", { command: "ls" })).toEqual({ kind: "unconfinable" });
    expect(check("bash", { command: "touch /tmp/x" })).toBe(undefined);
    expect(check("read", { path: "/etc/hosts" })).toBe(undefined);
    expect(checkToolCall("write", { path: "/etc/x" }, undefined, { cwd, home })).toBe(undefined);
  });

  test("un hôte non listé est refusé ; la passerelle le note et avertit", () => {
    expect(hostAllowed("intranet.agence.fr", ["intranet.agence.fr"])).toBe(true);
    expect(hostAllowed("Wiki.Agence.FR.", ["*.agence.fr"])).toBe(true);
    expect(hostAllowed("agence.fr", ["*.agence.fr"])).toBe(false);
    expect(hostAllowed("agence.fr.evil.com", ["*.agence.fr"])).toBe(false);
    const restriction = restrictionOf(assistant({ network: ["*.agence.fr"] }), {
      cwd,
      granted: [],
      home,
    });
    const check = (tool: string, input: unknown) =>
      checkToolCall(tool, input, restriction, { cwd, home });
    expect(check("browser_open", { url: "https://wiki.agence.fr/page" })).toBe(undefined);
    expect(check("browser_open", { url: "exemple.com" })).toEqual({
      kind: "host",
      host: "exemple.com",
    });
    expect(check("browser_click", { ref: "3" })).toBe(undefined);
    expect(check("web_fetch", { query: "x" })).toEqual({ kind: "unconfinable" });
    // Écritures non limitées par un assistant qui ne restreint que le réseau.
    expect(check("write", { path: "/srv/x" })).toBe(undefined);

    const events: { host: string; allowed: boolean; reason: string }[] = [];
    const gateway = new NetworkGateway({ mode: "open", hosts: [] }, (event) => events.push(event));
    const limit = { allows: (host: string) => hostAllowed(host, ["*.agence.fr"]), reason: "Non" };
    const target = (host: string, address: string) => ({ host, port: 443, addresses: [address] });
    expect(gateway.check("sandbox", target("exemple.com", "93.184.216.34"), limit).allowed).toBe(
      false,
    );
    expect(gateway.check("sandbox", target("wiki.agence.fr", "10.0.0.2"), limit).allowed).toBe(
      true,
    );
    // La boucle locale reste locale ; la limite n'ouvre jamais ce que la politique ferme.
    expect(gateway.check("sandbox", target("localhost", "127.0.0.1"), limit).allowed).toBe(true);
    gateway.setPolicy({ mode: "deny-all", hosts: [] });
    expect(gateway.check("sandbox", target("wiki.agence.fr", "10.0.0.2"), limit).allowed).toBe(
      false,
    );
    expect(events.map((event) => [event.host, event.allowed, event.reason])).toEqual([
      ["exemple.com", false, "Non"],
      ["wiki.agence.fr", true, "Politique ouverte"],
      ["wiki.agence.fr", false, "Hôte non autorisé par la configuration"],
    ]);
  });

  test("le budget compte les réponses du modèle depuis l'activation", () => {
    const answer = (tokens: number, cost: number) => ({
      type: "message",
      message: { role: "assistant", usage: { totalTokens: tokens, cost: { total: cost } } },
    });
    expect(spendOf({ role: "user", usage: { totalTokens: 5 } })).toEqual({ tokens: 0, cost: 0 });
    const activation = { type: "custom", customType: "jarvis-assistant", data: { id: "x" } };
    const isActivation = (entry: unknown) => entry === activation;
    expect(
      spendSinceActivation(
        [answer(100, 1), activation, answer(10, 0.1), answer(5, 0.05)],
        isActivation,
      ),
    ).toEqual({ tokens: 15, cost: 0.15000000000000002 });
    expect(budgetReached(undefined, { tokens: 1e9, cost: 1e9 }, { tokens: 0, cost: 0 })).toBe(
      undefined,
    );
    expect(
      budgetReached({ turnTokens: 1000 }, { tokens: 999, cost: 0 }, { tokens: 999, cost: 0 }),
    ).toBe(undefined);
    expect(
      budgetReached({ turnTokens: 1000 }, { tokens: 1000, cost: 0 }, { tokens: 1000, cost: 0 }),
    ).toEqual({ limit: "turnTokens", value: 1000 });
    expect(
      budgetReached(
        { turnCost: 1, conversationCost: 2 },
        { tokens: 0, cost: 0.5 },
        { tokens: 0, cost: 2 },
      ),
    ).toEqual({ limit: "conversationCost", value: 2 });
  });
});
