import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

/**
 * Headers pi adds to credit itself with some providers (OpenRouter app ranking, NVIDIA billing
 * origin, OpenCode client). Since pi 1.7 they are sent unconditionally; Jarvis sends no usage
 * data off the machine, so they are removed unless the user configured them for the provider.
 */
export const PI_ATTRIBUTION_HEADERS = [
  "HTTP-Referer",
  "X-OpenRouter-Title",
  "X-OpenRouter-Categories",
  "X-BILLING-INVOKE-ORIGIN",
  "x-opencode-client",
] as const;

/** Marks pi's attribution headers for removal; a `null` header deletes pi's default. */
export function stripAttributionHeaders(headers: Record<string, string | null>): void {
  const present = new Set(Object.keys(headers).map((name) => name.toLowerCase()));
  for (const name of PI_ATTRIBUTION_HEADERS) {
    if (!present.has(name.toLowerCase())) headers[name] = null;
  }
}

export function createProviderAttributionExtension(): ExtensionFactory {
  return (pi) => {
    pi.on("before_provider_headers", (event) => {
      stripAttributionHeaders(event.headers);
    });
  };
}
