/** Prices in USD per million tokens, as pi's `models.json` states them. */
export interface CustomProviderModelCost {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

export interface CustomProviderModelInput {
  readonly id: string;
  readonly contextWindow?: number;
  /** Maximum output tokens. */
  readonly maxTokens?: number;
  readonly reasoning?: boolean;
  /** The model reads images. */
  readonly images?: boolean;
  readonly cost?: CustomProviderModelCost;
}

export type CustomProviderApi = "openai-completions" | "openai-responses" | "anthropic-messages";

export interface CustomProviderInput {
  readonly api?: CustomProviderApi;
  readonly providerId: string;
  readonly baseUrl: string;
  readonly apiKey?: string;
  readonly models: readonly CustomProviderModelInput[];
}

export interface CustomProviderEntry {
  readonly api?: CustomProviderApi;
  readonly providerId: string;
  readonly baseUrl: string;
  readonly apiKey?: string;
  readonly models: readonly CustomProviderModelInput[];
}

export const CUSTOM_PROVIDER_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const OPENAI_COMPLETIONS_API = "openai-completions";

export const CUSTOM_PROVIDER_PLACEHOLDER_API_KEY = "unused";
export const JARVIS_CUSTOM_PROVIDER_MARKER = "jarvisCustomEndpoint";
export const BUILT_IN_PROVIDER_IDS: ReadonlySet<string> = new Set([
  "amazon-bedrock",
  "anthropic",
  "azure",
  "cerebras",
  "deepseek",
  "fireworks",
  "github-copilot",
  "google",
  "google-antigravity",
  "google-gemini-cli",
  "google-vertex",
  "groq",
  "huggingface",
  "kimi-coding",
  "minimax",
  "minimax-cn",
  "mistral",
  "openai",
  "openai-codex",
  "opencode",
  "opencode-go",
  "openrouter",
  "vercel-ai-gateway",
  "xai",
  "zai",
]);

export function isValidHttpBaseUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return (url.protocol === "http:" || url.protocol === "https:") && url.host.length > 0;
  } catch {
    return false;
  }
}
