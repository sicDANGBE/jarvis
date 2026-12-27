import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { openSignedConfig, parseManagedConfig } from "../../electron/jarvis/managed-config";

// Issue #6: the example of docs/api-initialisation.md is checked by the client's own parser, so
// the documented contract cannot drift from what Jarvis accepts.
const DIR = join(__dirname, "..", "..", "..", "..", "docs", "api-initialisation");
const read = (name: string) => readFileSync(join(DIR, name), "utf8");

test("l'exemple de réponse d'initialisation est signé et accepté par le client", () => {
  const publicKey = read("exemple-cle-publique.pem");
  const envelope = JSON.parse(read("exemple-reponse.json")) as Record<string, string>;
  const bundle = openSignedConfig(envelope, publicKey, new Date("2026-12-28T00:00:00Z"));
  expect(bundle).toEqual(parseManagedConfig(JSON.parse(read("exemple-bundle.json"))));
  expect(bundle.models?.default).toBe("agence/mistral-small");
  expect(bundle.auth?.providers[0]?.adminRole).toBe("jarvis-admin");
  expect(bundle.assistants?.[0]?.origin).toBe("agency");

  // Expired, or altered by a byte: refused.
  expect(() => openSignedConfig(envelope, publicKey, new Date("2027-02-01T00:00:00Z"))).toThrow(
    /expiré/,
  );
  const altered = Buffer.from(envelope.payload!, "base64");
  altered[10] = (altered[10]! + 1) % 256;
  expect(() =>
    openSignedConfig({ ...envelope, payload: altered.toString("base64") }, publicKey),
  ).toThrow(/signature/);
});

test("le schéma de l'enveloppe nomme exactement ce que le client lit", () => {
  const schema = JSON.parse(read("enveloppe.schema.json")) as {
    required: string[];
    properties: Record<string, unknown>;
  };
  expect(schema.required).toEqual(["payload", "signature"]);
  expect(Object.keys(schema.properties)).toEqual(["payload", "signature", "keyId"]);
});
