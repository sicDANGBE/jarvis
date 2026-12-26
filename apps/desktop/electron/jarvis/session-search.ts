/**
 * Search of threads by title and content, every project at once (issue #86). The content is the
 * text people and the agent wrote, read from each thread's pi session file; it stays in this
 * process and is never sent anywhere.
 */
import { readFile, stat } from "node:fs/promises";

import type { SessionSearchHit } from "../../contracts/session-search";

export interface SearchableSession {
  readonly workspaceId: string;
  readonly sessionId: string;
  readonly title: string;
  readonly updatedAt: string;
  readonly archivedAt?: string;
  readonly sessionFilePath?: string;
}

/** A thread file over this size is searched by title only. */
const MAX_FILE_BYTES = 32 * 1024 * 1024;
const SNIPPET_RADIUS = 60;

/** Lower case without accents, with the index in the original text of each kept character. */
export function foldText(text: string): { readonly folded: string; readonly origin: number[] } {
  let folded = "";
  const origin: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const plain = text[index]!.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    for (const char of plain) {
      folded += char;
      origin.push(index);
    }
  }
  return { folded, origin };
}

export function queryTerms(query: string): string[] {
  return foldText(query.trim()).folded.split(/\s+/).filter(Boolean);
}

/** The text of a pi session file: the person's and the agent's messages, one per line. */
export function sessionText(jsonl: string): string {
  const lines: string[] = [];
  for (const line of jsonl.split("\n")) {
    if (!line.includes('"message"')) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const record = entry as {
      type?: unknown;
      message?: { role?: unknown; content?: unknown };
    };
    if (record.type !== "message") continue;
    const role = record.message?.role;
    if (role !== "user" && role !== "assistant") continue;
    const content = record.message?.content;
    const text =
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content
              .map((part: unknown) =>
                typeof part === "object" &&
                part !== null &&
                (part as { type?: unknown }).type === "text" &&
                typeof (part as { text?: unknown }).text === "string"
                  ? (part as { text: string }).text
                  : "",
              )
              .filter(Boolean)
              .join("\n")
          : "";
    if (text.trim()) lines.push(text.replace(/\s+/g, " ").trim());
  }
  return lines.join("\n");
}

/** A short passage around the first term found in the text. */
export function snippetAround(text: string, terms: readonly string[]): string | undefined {
  const { folded, origin } = foldText(text);
  const positions = terms.map((term) => folded.indexOf(term));
  if (positions.some((position) => position < 0)) return undefined;
  const at = origin[Math.min(...positions)]!;
  const start = Math.max(0, at - SNIPPET_RADIUS);
  const end = Math.min(text.length, at + SNIPPET_RADIUS * 2);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
}

/** Thread texts, read again only when their file changed. */
export class SessionTextCache {
  private readonly entries = new Map<string, { key: string; text: string }>();

  async text(path: string): Promise<string> {
    const info = await stat(path);
    if (info.size > MAX_FILE_BYTES) return "";
    const key = `${info.size}:${info.mtimeMs}`;
    const cached = this.entries.get(path);
    if (cached?.key === key) return cached.text;
    const text = sessionText(await readFile(path, "utf8"));
    this.entries.set(path, { key, text });
    return text;
  }
}

/**
 * Threads whose title, or title and messages together, hold every word of the query (case and
 * accents ignored), newest first.
 */
export async function searchSessions(
  sessions: readonly SearchableSession[],
  query: string,
  options: { readonly cache: SessionTextCache; readonly limit?: number },
): Promise<SessionSearchHit[]> {
  const terms = queryTerms(query);
  if (terms.length === 0 || terms.join("").length < 2) return [];
  const limit = options.limit ?? 50;
  const hits: SessionSearchHit[] = [];
  const newestFirst = [...sessions].sort((left, right) =>
    right.updatedAt.localeCompare(left.updatedAt),
  );
  for (const session of newestFirst) {
    if (hits.length >= limit) break;
    const title = foldText(session.title).folded;
    const missing = terms.filter((term) => !title.includes(term));
    const base = {
      workspaceId: session.workspaceId,
      sessionId: session.sessionId,
      title: session.title,
      updatedAt: session.updatedAt,
      archived: Boolean(session.archivedAt),
    };
    if (missing.length === 0) {
      hits.push({ ...base, inTitle: true });
      continue;
    }
    if (!session.sessionFilePath) continue;
    const text = await options.cache.text(session.sessionFilePath).catch(() => "");
    const snippet = text ? snippetAround(text, missing) : undefined;
    if (snippet) hits.push({ ...base, inTitle: false, snippet });
  }
  return hits;
}
