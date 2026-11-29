import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { CONFIG_SCHEMA_FILE, installConfigSchema } from "../../electron/jarvis/config-schema";
import { LOCAL_CONFIG_FILE, parseLocalDevConfig } from "../../electron/jarvis/local-config";
import { SETTING_DEFINITIONS } from "../../electron/jarvis/managed-settings";

interface SchemaNode {
  readonly properties?: Record<string, SchemaNode>;
  readonly enum?: readonly string[];
  readonly description?: string;
}

const schemaPath = join(__dirname, "..", "..", "resources", CONFIG_SCHEMA_FILE);
const schema = JSON.parse(readFileSync(schemaPath, "utf8")) as SchemaNode;
const example: unknown = JSON.parse(
  readFileSync(
    join(__dirname, "..", "..", "..", "..", "docs", "exemples", "jarvis-config.json"),
    "utf8",
  ),
);

function props(node: SchemaNode | undefined): Record<string, SchemaNode> {
  return node?.properties ?? {};
}

test.describe("schéma de la configuration", () => {
  test("décrit exactement les réglages administrés et leurs défauts", () => {
    const settings = props(props(schema).settings);
    expect(Object.keys(settings).sort()).toEqual(Object.keys(SETTING_DEFINITIONS).sort());
    for (const [key, definition] of Object.entries(SETTING_DEFINITIONS)) {
      expect(settings[key]?.description).toContain(
        `Défaut de Jarvis : ${String(definition.jarvisDefault)}`,
      );
    }
  });

  test("propose les modes réseau que le code accepte", () => {
    const modes = props(props(schema).egress).mode?.enum ?? [];
    for (const mode of modes) {
      const hosts = mode === "allowlist" ? { hosts: [] } : {};
      expect(() => parseLocalDevConfig({ egress: { mode, ...hosts } })).not.toThrow();
    }
    expect(() => parseLocalDevConfig({ egress: { mode: "partout" } })).toThrow();
  });

  test("l'exemple documenté est accepté, clé $schema comprise", () => {
    const config = parseLocalDevConfig(example);
    expect(config.llm?.models).toHaveLength(2);
    expect(config.models?.default).toBe("agence:mistral-large");
    expect(config.settings?.["traces.internet.upload"]).toEqual({ value: true, locked: true });
    expect(Object.keys(props(schema))).toEqual(
      expect.arrayContaining(Object.keys(example as Record<string, unknown>)),
    );
  });

  test("seul le schéma est remplacé, jamais la configuration", () => {
    const dir = mkdtempSync(join(tmpdir(), "jarvis-schema-"));
    const configPath = join(dir, LOCAL_CONFIG_FILE);
    writeFileSync(configPath, '{ "systemPrompt": "à moi" }');
    writeFileSync(join(dir, CONFIG_SCHEMA_FILE), "ancien schéma");
    expect(installConfigSchema({ sourcePath: schemaPath, userDataDir: dir })).toBe(
      join(dir, CONFIG_SCHEMA_FILE),
    );
    expect(readFileSync(join(dir, CONFIG_SCHEMA_FILE), "utf8")).toBe(
      readFileSync(schemaPath, "utf8"),
    );
    expect(installConfigSchema({ sourcePath: schemaPath, userDataDir: dir })).toBeUndefined();
    expect(readFileSync(configPath, "utf8")).toBe('{ "systemPrompt": "à moi" }');
  });
});
