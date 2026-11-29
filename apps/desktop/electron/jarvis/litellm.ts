/**
 * Ce qu'une passerelle LiteLLM publie sur ses modèles et sur la clé utilisée (issue #58).
 *
 * - `GET /model/info` : par modèle, limites (`max_input_tokens`, `max_output_tokens`), tarifs par
 *   jeton et capacités (images, raisonnement). Jarvis en tire `contextWindow`, `maxTokens`, `cost`
 *   (en $ par million de jetons, le format de Pi) et `images`/`reasoning`.
 * - `GET /key/info` : dépense, budget et sa période pour la clé.
 *
 * Fonctions pures : la lecture réseau passe par `net.fetch` (passerelle réseau, avertissement).
 */
import type { CustomProviderModelDetails, ProviderBudget } from "../../contracts/ipc";

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : undefined;
}

function perMillion(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  // Rounded to the cent of a cent: per-token prices are tiny floats.
  return Math.round(value * 1_000_000 * 10_000) / 10_000;
}

/** The details LiteLLM gives for each model name; models without useful details are left out. */
export function parseLiteLlmModelInfo(
  payload: unknown,
): Record<string, CustomProviderModelDetails> {
  const data = record(payload)?.data;
  if (!Array.isArray(data)) return {};
  const details: Record<string, CustomProviderModelDetails> = {};
  for (const entry of data) {
    const item = record(entry);
    const name = typeof item?.model_name === "string" ? item.model_name : undefined;
    const info = record(item?.model_info);
    if (!name || !info) continue;
    const contextWindow =
      positiveInteger(info.max_input_tokens) ?? positiveInteger(info.max_tokens);
    const maxTokens = positiveInteger(info.max_output_tokens);
    const input = perMillion(info.input_cost_per_token);
    const output = perMillion(info.output_cost_per_token);
    const model: CustomProviderModelDetails = {
      ...(contextWindow ? { contextWindow } : {}),
      ...(maxTokens ? { maxTokens } : {}),
      ...(typeof info.supports_vision === "boolean" ? { images: info.supports_vision } : {}),
      ...(typeof info.supports_reasoning === "boolean"
        ? { reasoning: info.supports_reasoning }
        : {}),
      ...(input !== undefined && output !== undefined
        ? {
            cost: {
              input,
              output,
              cacheRead: perMillion(info.cache_read_input_token_cost) ?? 0,
              cacheWrite: perMillion(info.cache_creation_input_token_cost) ?? 0,
            },
          }
        : {}),
    };
    if (Object.keys(model).length > 0) details[name] = model;
  }
  return details;
}

/** The key's spend and budget, when LiteLLM gives them. */
export function parseLiteLlmKeyInfo(
  payload: unknown,
): Omit<ProviderBudget, "providerId"> | undefined {
  const root = record(payload);
  const info = record(root?.info) ?? root;
  if (!info) return undefined;
  const spend =
    typeof info.spend === "number" && Number.isFinite(info.spend) ? info.spend : undefined;
  if (spend === undefined) return undefined;
  const maxBudget =
    typeof info.max_budget === "number" && info.max_budget > 0 ? info.max_budget : undefined;
  return {
    spendUsd: spend,
    ...(maxBudget !== undefined ? { maxBudgetUsd: maxBudget } : {}),
    ...(typeof info.budget_duration === "string" ? { period: info.budget_duration } : {}),
    ...(typeof info.budget_reset_at === "string" ? { resetsAt: info.budget_reset_at } : {}),
  };
}

/** LiteLLM serves its management routes beside `/v1`. */
export function liteLlmRoute(baseUrl: string, route: string): string[] {
  const root = baseUrl.trim().replace(/\/+$/, "");
  const withoutV1 = root.replace(/\/v1$/, "");
  return [...new Set([`${withoutV1}${route}`, `${root}${route}`])];
}
