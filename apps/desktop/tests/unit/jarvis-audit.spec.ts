import { appendFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import type { AuditConfig } from "../../contracts/audit";
import { AuditLog, DEFAULT_AUDIT_CONFIG, toolTarget } from "../../electron/jarvis/audit-log";

const enabled: AuditConfig = { ...DEFAULT_AUDIT_CONFIG, enabled: true };

function makeLog(config: Partial<AuditConfig> = {}, now = () => new Date("2026-11-29T10:00:00")) {
  const directory = mkdtempSync(join(tmpdir(), "jarvis-audit-"));
  const problems: string[] = [];
  const log = new AuditLog({
    directory,
    config: { ...enabled, ...config },
    redact: (text) => text.replaceAll("tok-123", "[secret:jeton]"),
    onProblem: (problem, detail) => problems.push(`${problem}: ${detail}`),
    now,
  });
  return { log, directory, problems };
}

test("disabled by default: nothing is written", () => {
  const directory = mkdtempSync(join(tmpdir(), "jarvis-audit-"));
  const log = new AuditLog({ directory, config: DEFAULT_AUDIT_CONFIG });
  log.start();
  log.record({ type: "tool-call", tool: "bash" });
  expect(readdirSync(directory)).toEqual([]);
});

test("chains every line and detects a modified line", () => {
  const { log, directory, problems } = makeLog();
  log.start();
  log.record({ type: "tool-call", step: "started", tool: "bash", target: "ls" });
  log.record({ type: "tool-call", step: "finished", tool: "bash", success: true });
  expect(log.verify().ok).toBe(true);
  const file = join(directory, "2026-11-29.jsonl");
  expect(readFileSync(file, "utf8").split("\n").filter(Boolean)).toHaveLength(4);

  const lines = readFileSync(file, "utf8").split("\n");
  lines[2] = lines[2]!.replace('"target":"ls"', '"target":"rm"');
  writeFileSync(file, lines.join("\n"));
  const integrity = log.verify();
  expect(integrity.ok).toBe(false);
  expect(integrity.brokenAt).toContain("2026-11-29.jsonl:3");
  expect(problems.join("\n")).toContain("chain-broken");
});

test("detects a deleted line and chains days through an anchor", () => {
  let now = new Date("2026-11-28T09:00:00");
  const { log, directory } = makeLog({}, () => now);
  log.start();
  log.record({ type: "secret-access", tool: "bash", decision: "allowed", decidedBy: "user" });
  now = new Date("2026-11-29T09:00:00");
  log.record({ type: "tool-call", tool: "read" });
  log.record({ type: "tool-call", tool: "write" });
  expect(log.verify().ok).toBe(true);
  const second = readFileSync(join(directory, "2026-11-29.jsonl"), "utf8");
  expect(second.split("\n")[0]).toContain('"type":"anchor"');

  const lines = second.split("\n").filter(Boolean);
  lines.splice(1, 1);
  writeFileSync(join(directory, "2026-11-29.jsonl"), `${lines.join("\n")}\n`);
  expect(log.verify().ok).toBe(false);
});

test("purges whole files past the retention and records the purge", () => {
  let now = new Date("2026-11-01T09:00:00");
  const { log, directory } = makeLog({ retentionDays: 14 }, () => now);
  log.start();
  log.record({ type: "tool-call", tool: "bash" });
  now = new Date("2026-11-29T09:00:00");
  expect(log.purge()).toEqual(["2026-11-01"]);
  expect(readdirSync(directory)).toEqual(["2026-11-29.jsonl"]);
  expect(log.query({ type: "audit-purged" })[0]?.detail).toBe("2026-11-01");
});

test("best-effort warns and goes on; fail-closed refuses until it can write again", () => {
  for (const mode of ["best-effort", "fail-closed"] as const) {
    const directory = mkdtempSync(join(tmpdir(), "jarvis-audit-"));
    const problems: string[] = [];
    let diskFull = false;
    const log = new AuditLog({
      directory,
      config: { ...enabled, onWriteFailure: mode },
      onProblem: (problem) => problems.push(problem),
      appendLine: (path, line) => {
        if (diskFull) throw new Error("ENOSPC");
        appendFileSync(path, line);
      },
    });
    log.start();
    diskFull = true;
    expect(log.record({ type: "tool-call", tool: "bash" })).toBe(false);
    expect(problems).toContain("write-failed");
    if (mode === "best-effort") expect(() => log.assertWritable()).not.toThrow();
    else expect(() => log.assertWritable()).toThrow(/fail-closed/);
    diskFull = false;
    expect(log.record({ type: "tool-call", tool: "bash" })).toBe(true);
    expect(() => log.assertWritable()).not.toThrow();
    expect(log.verify().ok).toBe(true);
  }
});

test("keeps only the shape by default; redacted mode masks arguments", () => {
  const plain = makeLog();
  plain.log.start();
  plain.log.record({ type: "tool-call", tool: "bash", args: { command: "curl -H tok-123" } });
  expect(JSON.stringify(plain.log.query({ type: "tool-call" }))).not.toContain("curl");

  const redacted = makeLog({ content: "redacted" });
  redacted.log.start();
  redacted.log.record({
    type: "tool-call",
    tool: "bash",
    args: { command: "curl -H tok-123", headers: { authorization: "Bearer x" } },
  });
  const [event] = redacted.log.query({ type: "tool-call" });
  expect(event?.args).toEqual({
    command: "curl -H [secret:jeton]",
    headers: { authorization: "[masqué]" },
  });
});

test("reduces a tool call to its target", () => {
  expect(toolTarget("read", { path: "src/app.ts" })).toBe("src/app.ts");
  expect(toolTarget("bash", { command: "curl -H 'x: secret' https://a" })).toBe("curl");
  expect(toolTarget("fetch", { url: "https://intranet.agence/a?b" })).toBe("intranet.agence");
  expect(toolTarget("mcp__docs__search", {})).toBe("docs");
});

test("exports a period as JSONL or CSV with the integrity anchor", () => {
  const { log } = makeLog();
  log.start();
  log.record({ type: "tool-call", tool: "bash", target: "ls", detail: 'a,"b"' });
  const jsonl = log.export({}, "jsonl").split("\n");
  expect(JSON.parse(jsonl[0]!)).toMatchObject({ type: "export", integrity: { ok: true } });
  const csv = log.export({ type: "tool-call" }, "csv").split("\n");
  expect(csv[0]).toMatch(/^# anchor [0-9a-f]{64}$/);
  expect(csv[2]).toContain('"a,""b"""');
});
