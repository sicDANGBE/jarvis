import test from "node:test";
import assert from "node:assert/strict";
import { getIdentityHeaders, PI_ATTRIBUTION } from "@earendil-works/pi-ai";
import { stripAttributionHeaders } from "../dist/provider-attribution.js";

// Providers merge request headers over pi's identity headers; a null request header deletes one.
function merged(
  target: { provider: string; baseUrl: string },
  request: Record<string, string | null>,
) {
  const out = new Map<string, string>();
  for (const source of [getIdentityHeaders(target, { attribution: PI_ATTRIBUTION }), request]) {
    for (const [name, value] of Object.entries(source)) {
      out.delete(name.toLowerCase());
      if (value !== null) out.set(name.toLowerCase(), value);
    }
  }
  return out;
}

await test("pi's attribution headers never reach OpenRouter, NVIDIA or OpenCode", () => {
  for (const target of [
    { provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1" },
    { provider: "nvidia", baseUrl: "https://integrate.api.nvidia.com/v1" },
    { provider: "opencode", baseUrl: "https://opencode.ai/zen/v1" },
  ]) {
    assert.ok(merged(target, {}).size > 1, `pi attributes itself to ${target.provider}`);
    const request: Record<string, string | null> = { Authorization: "Bearer x" };
    stripAttributionHeaders(request);
    assert.deepEqual([...merged(target, request).keys()].sort(), ["authorization", "user-agent"]);
  }
});

await test("an attribution header the user configured is kept", () => {
  const request: Record<string, string | null> = { "http-referer": "https://agence.example" };
  stripAttributionHeaders(request);
  const headers = merged(
    { provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1" },
    request,
  );
  assert.equal(headers.get("http-referer"), "https://agence.example");
  assert.equal(headers.has("x-openrouter-title"), false);
});
