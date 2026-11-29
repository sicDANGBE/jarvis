import { expect, test } from "@playwright/test";

import {
  defaultModelChoices,
  egressMode,
  modelPatternSuggestions,
  parseConfigText,
  serializeConfig,
  setPath,
  settingPolicy,
  withSettingPolicy,
} from "../../src/features/settings/app-config-model";

test.describe("formulaire de configuration", () => {
  test("modifie un champ sans perdre les autres ni laisser d'objet vide", () => {
    const config = { $schema: "./jarvis-config.schema.json", packages: ["npm:x"] };
    const withHosts = setPath(config, ["egress", "hosts"], ["a.fr"]);
    expect(withHosts).toEqual({ ...config, egress: { hosts: ["a.fr"] } });
    expect(setPath(withHosts, ["egress", "hosts"], undefined)).toEqual(config);
    expect(parseConfigText(serializeConfig(withHosts))).toEqual(withHosts);
    expect(parseConfigText("[1]")).toBeUndefined();
    expect(egressMode({})).toBe("intranet");
  });

  test("traduit chaque politique de réglage dans le format du fichier", () => {
    const key = "network.internet";
    let config = withSettingPolicy({}, key, { kind: "imposed", value: true });
    expect(config).toEqual({ settings: { [key]: { value: true } } });
    expect(settingPolicy(config, key)).toEqual({ kind: "imposed", value: true });
    config = withSettingPolicy(config, key, { kind: "default", value: false, locked: true });
    expect(config).toEqual({ settings: { [key]: { default: false, locked: true } } });
    expect(withSettingPolicy(config, key, { kind: "none" })).toEqual({});
  });

  test("propose les modèles de la passerelle et les défauts couverts par la liste", () => {
    const config = {
      llm: { providerId: "agence", models: [{ id: "mistral" }, { id: "qwen" }] },
      models: { allowed: ["agence:mis*", "autre:gpt"] },
    };
    expect(modelPatternSuggestions(config)).toEqual(["agence:*", "agence:mistral", "agence:qwen"]);
    expect(defaultModelChoices(config)).toEqual(["agence:mistral", "autre:gpt"]);
  });
});
