/**
 * Masks the vault's values in every string of a value (issue #82: the context panel and its
 * export show what is sent to the model, never a secret). Object keys are kept as they are.
 */
export function redactDeep<T>(value: T, redact: (text: string) => string): T {
  return walk(value, redact) as T;
}

function walk(value: unknown, redact: (text: string) => string): unknown {
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map((item) => walk(item, redact));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, walk(item, redact)]),
    );
  }
  return value;
}
