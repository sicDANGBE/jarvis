import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  EncryptedTextBackend,
  McpSecretBindings,
  moveMcpJsonSecrets,
} from "../../electron/jarvis/mcp-secrets";
import { SecretVault } from "../../electron/jarvis/secret-vault";
import { TEST_ONLY_CIPHER } from "../../electron/jarvis/vault-service";

test("moves plain MCP keys into the vault, bound to their server (issue #15)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jarvis-mcp-"));
  const mcpJsonPath = join(dir, "mcp.json");
  writeFileSync(
    mcpJsonPath,
    JSON.stringify({
      mcpServers: {
        docs: {
          url: "https://docs.intranet/mcp",
          headers: { Authorization: "Bearer tok-123", "X-Team": "agence" },
        },
        files: {
          command: "npx",
          args: ["-y", "server"],
          env: { API_KEY: "k-456", DEBUG: "1", TOKEN: "${FROM_ENV}" },
        },
        sso: { url: "https://sso.intranet/mcp", oauth: { clientSecret: "s-789" } },
      },
    }),
  );
  const vault = new SecretVault(join(dir, "vault.json"), TEST_ONLY_CIPHER);
  await vault.load();
  const bindings = new McpSecretBindings(join(dir, "mcp-secrets.enc"), TEST_ONLY_CIPHER);

  const moved = await moveMcpJsonSecrets({ mcpJsonPath, vault, bindings });
  expect(moved.sort()).toEqual([
    "mcp-docs-headers-authorization",
    "mcp-files-env-api_key",
    "mcp-sso-oauth-client-secret",
  ]);
  const text = readFileSync(mcpJsonPath, "utf8");
  for (const plain of ["tok-123", "k-456", "s-789"]) expect(text).not.toContain(plain);
  // Not secret, or already a reference to the environment: left alone.
  expect(text).toContain('"X-Team": "agence"');
  expect(text).toContain('"DEBUG": "1"');
  expect(text).toContain("${FROM_ENV}");
  expect(text).toContain("{{secret:mcp-docs-headers-authorization}}");
  expect(vault.value("mcp-docs-headers-authorization")).toBe("Bearer tok-123");

  // Bound to the server's name and URL; nothing else gets it. The bindings file is encrypted.
  const docs = { name: "docs", target: "https://docs.intranet/mcp" };
  expect(bindings.allows("mcp-docs-headers-authorization", docs)).toBe(true);
  expect(
    bindings.allows("mcp-docs-headers-authorization", { name: "docs", target: "https://evil/mcp" }),
  ).toBe(false);
  expect(bindings.allows("mcp-docs-headers-authorization", { ...docs, name: "other" })).toBe(false);
  expect(readFileSync(join(dir, "mcp-secrets.enc"), "utf8")).not.toContain("docs.intranet");

  // A second pass finds nothing left in clear.
  expect(await moveMcpJsonSecrets({ mcpJsonPath, vault, bindings })).toEqual([]);
});

test("MCP OAuth state is encrypted and a plain mcp-auth.json is imported then removed", () => {
  const dir = mkdtempSync(join(tmpdir(), "jarvis-mcp-auth-"));
  const legacyPath = join(dir, "mcp-auth.json");
  const encryptedPath = join(dir, "mcp-auth.json.enc");
  writeFileSync(
    legacyPath,
    JSON.stringify({ "docs|https://docs/": { tokens: { access_token: "at-1" } } }),
  );
  const backend = new EncryptedTextBackend({ encryptedPath, legacyPath, cipher: TEST_ONLY_CIPHER });

  const current = backend.withLock((text) => ({ result: text }));
  expect(current).toContain("at-1");
  expect(existsSync(legacyPath)).toBe(false);
  expect(readFileSync(encryptedPath, "utf8")).not.toContain("at-1");

  backend.withLock(() => ({ result: undefined, next: '{"refreshed":"at-2"}' }));
  expect(backend.withLock((text) => ({ result: text }))).toBe('{"refreshed":"at-2"}');
  expect(readFileSync(encryptedPath, "utf8")).not.toContain("at-2");
});
