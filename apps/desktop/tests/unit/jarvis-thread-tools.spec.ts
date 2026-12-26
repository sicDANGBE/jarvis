import { mkdtemp, readFile, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  applyThreadMarkChange,
  isThreadHidden,
  isThreadMarkChange,
  isThreadUnread,
  liveThreadMark,
} from "../../contracts/thread-marks";
import {
  parseDetachedWindows,
  readDetachedWindows,
  writeDetachedWindows,
} from "../../electron/jarvis/detached-windows";
import {
  foldText,
  searchSessions,
  sessionText,
  SessionTextCache,
  snippetAround,
} from "../../electron/jarvis/session-search";

const NOW = new Date("2026-12-26T10:00:00.000Z");

test.describe("thread marks (issue #86)", () => {
  test("unread is set, then cleared", () => {
    const unread = applyThreadMarkChange(undefined, { unread: true }, NOW);
    expect(unread).toEqual({ unreadAt: NOW.toISOString() });
    expect(isThreadUnread({ mark: unread })).toBe(true);
    expect(applyThreadMarkChange(unread, { unread: false }, NOW)).toBeUndefined();
  });

  test("a timed hide ends at its time", () => {
    const mark = applyThreadMarkChange(undefined, { hide: "1h" }, NOW);
    const session = { mark, updatedAt: NOW.toISOString() };
    expect(isThreadHidden(session, new Date(NOW.getTime() + 59 * 60_000))).toBe(true);
    expect(isThreadHidden(session, new Date(NOW.getTime() + 61 * 60_000))).toBe(false);
    expect(
      liveThreadMark(mark, NOW.toISOString(), new Date(NOW.getTime() + 2 * 3600_000)),
    ).toBeUndefined();
  });

  test("hide until reply ends when the thread changes", () => {
    const mark = applyThreadMarkChange(undefined, { hide: "reply" }, NOW);
    expect(isThreadHidden({ mark, updatedAt: NOW.toISOString() }, NOW)).toBe(true);
    const later = new Date(NOW.getTime() + 1000).toISOString();
    expect(isThreadHidden({ mark, updatedAt: later }, NOW)).toBe(false);
  });

  test("hide and unread are kept apart, and the change is validated", () => {
    const both = applyThreadMarkChange(
      applyThreadMarkChange(undefined, { unread: true }, NOW),
      { hide: "1w" },
      NOW,
    );
    expect(both?.unreadAt).toBe(NOW.toISOString());
    expect(applyThreadMarkChange(both, { hide: null }, NOW)).toEqual({
      unreadAt: NOW.toISOString(),
    });
    expect(isThreadMarkChange({ hide: "1d" })).toBe(true);
    expect(isThreadMarkChange({ hide: "2y" })).toBe(false);
    expect(isThreadMarkChange({ unread: true, hide: "1d" })).toBe(false);
    expect(isThreadMarkChange({})).toBe(false);
  });
});

function jsonl(...entries: unknown[]): string {
  return entries.map((entry) => JSON.stringify(entry)).join("\n");
}

test.describe("thread search (issue #86)", () => {
  test("reads the person's and the agent's text only", () => {
    const text = sessionText(
      jsonl(
        { type: "session", id: "s" },
        { type: "message", message: { role: "user", content: "Budget du  chantier" } },
        {
          type: "message",
          message: {
            role: "assistant",
            content: [
              { type: "thinking", thinking: "secret plan" },
              { type: "text", text: "Voici le budget." },
            ],
          },
        },
        { type: "message", message: { role: "toolResult", content: "tool output" } },
        "not json {",
      ),
    );
    expect(text).toBe("Budget du chantier\nVoici le budget.");
  });

  test("ignores case and accents, and shows the passage", () => {
    expect(foldText("Élève").folded).toBe("eleve");
    expect(snippetAround("Le dossier de l'élève est prêt.", ["eleve"])).toContain("élève");
    expect(snippetAround("rien", ["eleve"])).toBeUndefined();
  });

  test("finds titles and contents across projects, archived included", async () => {
    const dir = await mkdtemp(join(tmpdir(), "jarvis-search-"));
    const first = join(dir, "a.jsonl");
    const second = join(dir, "b.jsonl");
    await writeFile(
      first,
      jsonl({ type: "message", message: { role: "user", content: "Prépare le devis Durand" } }),
    );
    await writeFile(
      second,
      jsonl({ type: "message", message: { role: "assistant", content: "Rien à voir" } }),
    );
    const cache = new SessionTextCache();
    const sessions = [
      {
        workspaceId: "w1",
        sessionId: "a",
        title: "Chantier",
        updatedAt: "2026-12-01T00:00:00Z",
        sessionFilePath: first,
      },
      {
        workspaceId: "w2",
        sessionId: "b",
        title: "Devis Martin",
        updatedAt: "2026-12-02T00:00:00Z",
        archivedAt: "2026-12-03T00:00:00Z",
        sessionFilePath: second,
      },
    ];
    const hits = await searchSessions(sessions, "devis", { cache });
    expect(hits.map((hit) => [hit.sessionId, hit.inTitle, hit.archived])).toEqual([
      ["b", true, true],
      ["a", false, false],
    ]);
    expect(hits[1]?.snippet).toContain("devis Durand");
    expect(await searchSessions(sessions, "durand devis", { cache })).toHaveLength(1);
    expect(await searchSessions(sessions, "x", { cache })).toEqual([]);

    // A changed file is read again.
    await writeFile(
      second,
      jsonl({ type: "message", message: { role: "user", content: "Le devis Durand aussi" } }),
    );
    const future = new Date(Date.now() + 5000);
    await utimes(second, future, future);
    expect(await searchSessions(sessions, "durand", { cache })).toHaveLength(2);
  });
});

test.describe("detached windows (issue #86)", () => {
  test("round-trip, and anything not understood is dropped", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "jarvis-detached-")), "detached-windows.json");
    expect(readDetachedWindows(path)).toEqual([]);
    const windows = [
      { workspaceId: "w", sessionId: "s", bounds: { x: 10, y: 20, width: 900, height: 700 } },
      { workspaceId: "w", sessionId: "t" },
    ];
    await writeDetachedWindows(path, windows);
    expect(readDetachedWindows(path)).toEqual(windows);
    expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({ version: 1 });
    expect(
      parseDetachedWindows(
        JSON.stringify({
          version: 1,
          windows: [
            { workspaceId: "", sessionId: "s" },
            { workspaceId: "w", sessionId: "s", bounds: { x: 0, y: 0, width: 10, height: 10 } },
            { workspaceId: "w", sessionId: "ok" },
          ],
        }),
      ),
    ).toEqual([{ workspaceId: "w", sessionId: "ok" }]);
    expect(parseDetachedWindows(JSON.stringify({ version: 2, windows: [] }))).toEqual([]);
    expect(parseDetachedWindows("{")).toEqual([]);
  });
});
