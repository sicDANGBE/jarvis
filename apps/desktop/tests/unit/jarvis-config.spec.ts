import { isHostPattern } from "../../electron/jarvis/egress-guard";
import { expect, test } from "@playwright/test";

import {
  isDevelopmentBuild,
  loadLocalDevConfig,
  networkPolicyFromConfig,
  parseLocalDevConfig,
  jarvisMode,
  localUser,
} from "../../electron/jarvis/local-config";
import { DEFAULT_NETWORK_POLICY } from "../../electron/jarvis/network-gateway";
import { jarvisSystemInstructions } from "../../electron/jarvis/system-prompt";

test.describe("configuration locale de développement", () => {
  test("seules les versions de développement la lisent", () => {
    expect(isDevelopmentBuild(false, "1.0.6")).toBe(true);
    expect(isDevelopmentBuild(true, "1.0.6-nightly.3")).toBe(true);
    expect(isDevelopmentBuild(true, "1.0.6")).toBe(false);
    const read = () => {
      throw new Error("ne doit pas être lu");
    };
    expect(
      loadLocalDevConfig({ userDataDir: "/x", packaged: true, version: "1.0.6", readFile: read }),
    ).toEqual({ status: "production" });
  });

  test("charge un fichier valide, signale un fichier invalide ou absent", () => {
    const load = (content: string | Error) =>
      loadLocalDevConfig({
        userDataDir: "/donnees",
        packaged: true,
        version: "1.0.6-nightly.3",
        readFile: () => {
          if (content instanceof Error) throw content;
          return content;
        },
      });
    const loaded = load(
      JSON.stringify({
        systemPrompt: "Tu es l'assistant de l'agence.",
        egress: { mode: "intranet", hosts: ["llm.exemple.fr"] },
      }),
    );
    expect(loaded.status).toBe("loaded");
    if (loaded.status !== "loaded") return;
    expect(loaded.path).toBe("/donnees/jarvis-config.json");
    expect(networkPolicyFromConfig(loaded.config)).toEqual({
      mode: "intranet",
      hosts: ["llm.exemple.fr"],
    });
    expect(load("{ pas du json").status).toBe("invalid");
    expect(load(JSON.stringify({ egress: { mode: "partout" } })).status).toBe("invalid");
    expect(load(Object.assign(new Error("absent"), { code: "ENOENT" })).status).toBe("absent");
  });

  test("intranet par défaut, utilisateur simulé administrateur, prompt de l'agence ajouté", () => {
    expect(networkPolicyFromConfig(undefined)).toEqual(DEFAULT_NETWORK_POLICY);
    expect(networkPolicyFromConfig(parseLocalDevConfig({}))).toEqual({
      mode: "intranet",
      hosts: [],
    });
    expect(localUser("Romeo")).toEqual({
      id: "local",
      displayName: "Romeo",
      isAdmin: true,
      source: "local",
    });
    expect(jarvisMode(undefined)).toBe("local");
    expect(jarvisMode(parseLocalDevConfig({}))).toBe("local");
    expect(jarvisSystemInstructions()).toHaveLength(2);
    expect(jarvisSystemInstructions()[0]).toContain("Réponds en français");
    expect(jarvisSystemInstructions()[1]).toContain("{{secret:nom}}");
    expect(jarvisSystemInstructions("  Consigne agence  ", ["pin"])).toEqual([
      jarvisSystemInstructions()[0],
      expect.stringContaining("Secrets disponibles : pin."),
      "Consigne agence",
    ]);
  });
});

// Issue #63: sites allowed by the user add to the local network, never past the agency's cut.
test("les sites autorisés par l'utilisateur s'ajoutent à l'intranet, sauf coupure de l'agence", () => {
  expect(networkPolicyFromConfig(undefined, false, ["api.exemple.fr"])).toEqual({
    mode: "intranet",
    hosts: ["api.exemple.fr"],
  });
  const cut = parseLocalDevConfig({ egress: { mode: "deny-all", hosts: [] } });
  expect(networkPolicyFromConfig(cut, true, ["api.exemple.fr"])).toEqual({
    mode: "deny-all",
    hosts: [],
  });
  for (const bad of ["*", "http://a.fr", "a.fr/x", "", "*.", "a b.fr"]) {
    expect(isHostPattern(bad)).toBe(false);
  }
  expect(isHostPattern("*.exemple.fr")).toBe(true);
  expect(isHostPattern("10.0.0.4:8080")).toBe(true);
});
