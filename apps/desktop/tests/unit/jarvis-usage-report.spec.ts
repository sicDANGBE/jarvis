import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { takeReleaseNotice } from "../../electron/jarvis/release-notice";
import { buildUsageReport } from "../../electron/jarvis/usage-report";

const reply = (at: number, model: string, input: number, output: number, cost: number) =>
  JSON.stringify({
    type: "message",
    id: `a-${at}`,
    message: {
      role: "assistant",
      provider: "agence",
      model,
      timestamp: at,
      usage: { input, output, cacheRead: 10, cacheWrite: 0, cost: { total: cost } },
      content: [],
    },
  });

test("sums the replies of the local Pi sessions per period and model (issue #49)", async () => {
  const sessions = mkdtempSync(join(tmpdir(), "jarvis-usage-"));
  const folder = join(sessions, "--home-alice-projet--");
  mkdirSync(folder);
  const now = new Date("2026-11-29T15:00:00");
  const day = 24 * 60 * 60 * 1000;
  writeFileSync(
    join(folder, "a.jsonl"),
    [
      JSON.stringify({ type: "session", id: "s", cwd: "/home/alice/projet" }),
      JSON.stringify({ type: "message", message: { role: "user", content: "x", timestamp: 1 } }),
      reply(now.getTime() - 60_000, "mistral", 100, 20, 0.01),
      reply(now.getTime() - 3 * day, "mistral", 200, 30, 0.02),
      reply(now.getTime() - 10 * day, "qwen", 1000, 300, 0),
      reply(now.getTime() - 40 * day, "qwen", 5000, 500, 0),
      "not json",
    ].join("\n"),
  );
  const report = await buildUsageReport(sessions, now);
  expect(report.today).toMatchObject({ replies: 1, input: 100, output: 20, cacheRead: 10 });
  expect(report.last7Days).toMatchObject({ replies: 2, input: 300, output: 50 });
  expect(report.last30Days).toMatchObject({ replies: 3, input: 1300, output: 350 });
  expect(report.last7Days.costUsd).toBeCloseTo(0.03);
  // Issue #77: per project and per day; a model without a price is counted apart, never as free.
  expect(report.byProject).toEqual([{ project: "/home/alice/projet", ...report.last30Days }]);
  expect(report.last30Days.unpriced).toBe(1);
  expect(report.byDay).toHaveLength(30);
  expect(report.byDay.at(-1)).toMatchObject({ day: "2026-11-29", input: 100, output: 20 });
  const sum = report.byDay.reduce((total, day) => total + day.input, 0);
  expect(sum).toBe(report.last30Days.input);
  expect(report.byModel.map((row) => row.model)).toEqual(["agence:qwen", "agence:mistral"]);
});

test("an absent sessions folder gives an empty report", async () => {
  const report = await buildUsageReport(join(tmpdir(), "jarvis-usage-absent-xyz"));
  expect(report.last30Days.replies).toBe(0);
  expect(report.byModel).toEqual([]);
});

test("release notes show once after an update, never on a first installation", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "jarvis-notice-")), "last-version.json");
  expect(await takeReleaseNotice(file, "1.0.6")).toBe(false);
  expect(await takeReleaseNotice(file, "1.0.6")).toBe(false);
  expect(await takeReleaseNotice(file, "1.1.0")).toBe(true);
  expect(await takeReleaseNotice(file, "1.1.0")).toBe(false);
});
