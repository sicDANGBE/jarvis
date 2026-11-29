import assert from "node:assert/strict";
import test from "node:test";
import { escapeConfigLiteral, withVaultSecrets } from "../dist/mcp-secrets.js";

const secrets: Record<string, string> = { "docs-token": "abc$1", bang: "!rm -rf" };
// Bound to the "docs" server at its URL only.
const resolve = (name: string, server: { name: string; target: string }) =>
  server.name === "docs" && server.target === "https://docs.intranet/mcp"
    ? secrets[name]
    : undefined;

await test("resolves vault references of global servers bound to them (issue #15)", () => {
  const loaded = withVaultSecrets(
    {
      servers: [
        {
          name: "docs",
          scope: "global",
          config: {
            url: "https://docs.intranet/mcp",
            headers: { Authorization: "Bearer {{secret:docs-token}}", "X-Team": "agence" },
          },
        },
        {
          name: "moved",
          scope: "global",
          config: { url: "https://other.example/mcp", headers: { A: "{{secret:docs-token}}" } },
        },
        {
          name: "docs",
          scope: "project",
          config: { url: "https://docs.intranet/mcp", headers: { A: "{{secret:docs-token}}" } },
        },
      ],
      errors: [],
    },
    resolve,
  );
  const [docs, moved, project] = loaded.servers;
  // pi reads `$$` as one `$`: the value stays literal.
  assert.deepEqual(docs?.config.headers, { Authorization: "Bearer abc$$1", "X-Team": "agence" });
  // Another target: not resolved, reported.
  assert.deepEqual(moved?.config.headers, { A: "{{secret:docs-token}}" });
  assert.match(loaded.errors.join("\n"), /moved.*docs-token/);
  // A project file never reaches the vault.
  assert.deepEqual(project?.config.headers, { A: "{{secret:docs-token}}" });
});

await test("a secret never runs as a command", () => {
  assert.equal(escapeConfigLiteral("!rm -rf"), "$!rm -rf");
  assert.equal(escapeConfigLiteral("a$b"), "a$$b");
});
