import { expect, test } from "@playwright/test";

import type { ApprovalMode } from "../../contracts/approvals";
import {
  commandAutoAllowed,
  decide,
  floorVerdict,
  riskClass,
  type FloorContext,
} from "../../electron/jarvis/approvals";
import { looksLikeSecret } from "../../electron/jarvis/secret-vault";

const context: FloorContext = {
  jarvisDir: "/home/alice/.config/Jarvis",
  cwd: "/home/alice/projet",
  writtenFiles: new Set(["/home/alice/projet/script.sh"]),
  looksLikeSecret,
  home: "/home/alice",
  temp: "/tmp",
};
const noGrant = { tools: new Set<string>(), commands: new Set<string>() };
const config = { allowedTools: ["mcp__docs__search"], commandPrefixes: ["git status", "ls"] };

function decision(toolName: string, input: unknown, mode: ApprovalMode, granted = noGrant) {
  return decide({
    toolName,
    input,
    mode,
    config,
    floor: floorVerdict(toolName, input, context),
    granted,
  });
}

test("classes: read, write, exec, network, external by default", () => {
  expect(riskClass("read")).toBe("read");
  expect(riskClass("write")).toBe("write");
  expect(riskClass("bash")).toBe("exec");
  expect(riskClass("web_fetch")).toBe("network");
  expect(riskClass("mcp__docs__search")).toBe("external");
  expect(riskClass("something_new")).toBe("external");
});

test("command prefixes refuse substitutions, redirections and indirect launchers", () => {
  const prefixes = ["git status", "ls", "cat"];
  expect(commandAutoAllowed("git status --short", prefixes)).toBe(true);
  expect(commandAutoAllowed("ls -la && git status", prefixes)).toBe(true);
  expect(commandAutoAllowed("ls; rm -rf x", prefixes)).toBe(false);
  expect(commandAutoAllowed("cat $(whoami)", prefixes)).toBe(false);
  expect(commandAutoAllowed("cat `id`", prefixes)).toBe(false);
  expect(commandAutoAllowed("ls > out.txt", prefixes)).toBe(false);
  expect(commandAutoAllowed("cat < in", prefixes)).toBe(false);
  expect(commandAutoAllowed("env ls", [...prefixes, "env"])).toBe(false);
  expect(commandAutoAllowed("xargs ls", [...prefixes, "xargs"])).toBe(false);
  expect(commandAutoAllowed("sh -c ls", [...prefixes, "sh"])).toBe(false);
  expect(commandAutoAllowed("find . -delete", ["find"])).toBe(false);
  expect(commandAutoAllowed("git statusx", prefixes)).toBe(false);
  expect(commandAutoAllowed("ls", [])).toBe(false);
});

test("the five modes", () => {
  const bash = { command: "make build" };
  expect(decision("bash", bash, "read-only").kind).toBe("deny");
  expect(decision("read", { path: "a" }, "read-only").kind).toBe("allow");
  expect(decision("bash", bash, "ask").kind).toBe("ask");
  expect(decision("read", { path: "a" }, "ask").kind).toBe("allow");
  expect(decision("bash", { command: "git status" }, "custom").kind).toBe("allow");
  expect(decision("bash", bash, "custom").kind).toBe("ask");
  expect(decision("mcp__docs__search", {}, "custom").kind).toBe("allow");
  // The reviewer (#54) does not exist yet: the user is asked.
  expect(decision("bash", bash, "auto").kind).toBe("ask");
  expect(decision("bash", bash, "full").kind).toBe("allow");
});

test("grants in the discussion: the tool, or the exact command", () => {
  expect(
    decision("bash", { command: "make build" }, "ask", {
      tools: new Set(),
      commands: new Set(["make build"]),
    }).kind,
  ).toBe("allow");
  expect(
    decision("bash", { command: "make test" }, "ask", {
      tools: new Set(),
      commands: new Set(["make build"]),
    }).kind,
  ).toBe("ask");
  expect(
    decision("write", { path: "a.txt" }, "ask", { tools: new Set(["write"]), commands: new Set() })
      .kind,
  ).toBe("allow");
});

test("floor rules hold in every mode, full access included", () => {
  for (const mode of ["ask", "custom", "auto", "full"] as const) {
    // Absolute refusals.
    expect(decision("bash", { command: "sudo apt install x" }, mode).kind).toBe("deny");
    expect(decision("bash", { command: "echo x | pkexec tee /etc/x" }, mode).kind).toBe("deny");
    expect(decision("bash", { command: "cat ~/.config/Jarvis/vault.json" }, mode).kind).toBe(
      "deny",
    );
    expect(decision("write", { path: "/home/alice/.config/Jarvis/audit/x.jsonl" }, mode).kind).toBe(
      "deny",
    );
    expect(decision("write", { path: "/etc/hosts" }, mode).kind).toBe("deny");
    // A human, always.
    const hook = decision("write", { path: ".git/hooks/pre-commit" }, mode);
    expect(hook).toMatchObject({ kind: "ask", floor: true });
    expect(decision("edit", { path: "AGENTS.md" }, mode)).toMatchObject({
      kind: "ask",
      floor: true,
    });
    expect(decision("create_scheduled_task", {}, mode)).toMatchObject({ kind: "ask", floor: true });
    expect(decision("bash", { command: "./script.sh" }, mode)).toMatchObject({
      kind: "ask",
      floor: true,
    });
    expect(
      decision("mcp__mail__send", { body: "token: ghp_abcdefghijklmnopqrstuvwxyz" }, mode),
    ).toMatchObject({ kind: "ask", floor: true });
  }
  // A local extension tool does not send anything off the computer: a hash is not a secret risk.
  expect(
    decision("pr_review_record", { head: "9ecadfa09412a4eac8641d936f84aa315f75f583" }, "full").kind,
  ).toBe("allow");
  // Writing in the home folder or the system temp folder is fine.
  expect(decision("write", { path: "/tmp/x.txt" }, "full").kind).toBe("allow");
  expect(decision("write", { path: "notes.md" }, "full").kind).toBe("allow");
});

// A folder given to Jarvis opens with all its subfolders, never its parents: the discussion's
// folder and those opened for writing in Settings › Application, like the home folder.
test("write tools reach the opened folders and their subfolders, not their parents", () => {
  const writeTo = (path: string, cwd: string, writableFolders: readonly string[] = []) =>
    floorVerdict("write", { path }, { ...context, cwd, writableFolders }).kind;
  // The discussion's folder outside the home folder: itself and below.
  expect(writeTo("demo/schema.drawio", "/mnt/disk/vid")).toBe("none");
  expect(writeTo("/mnt/disk/vid/16/a.xlsx", "/mnt/disk/vid")).toBe("none");
  expect(writeTo("/mnt/disk/other.txt", "/mnt/disk/vid")).toBe("deny");
  expect(writeTo("../escape.txt", "/mnt/disk/vid")).toBe("deny");
  // toto/tata/1: giving tata opens tata and 1, not toto.
  const tata = ["/srv/toto/tata"];
  expect(writeTo("/srv/toto/tata/x", "/home/alice/projet", tata)).toBe("none");
  expect(writeTo("/srv/toto/tata/1/x", "/home/alice/projet", tata)).toBe("none");
  expect(writeTo("/srv/toto/x", "/home/alice/projet", tata)).toBe("deny");
  // A sibling sharing the prefix is not a subfolder.
  expect(writeTo("/srv/toto/tata2/x", "/home/alice/projet", tata)).toBe("deny");
  // Giving 1 opens 1 alone; giving toto opens everything below it.
  expect(writeTo("/srv/toto/tata/x", "/home/alice/projet", ["/srv/toto/tata/1"])).toBe("deny");
  expect(writeTo("/srv/toto/tata/1/x", "/home/alice/projet", ["/srv/toto"])).toBe("none");
  // Jarvis's own folder stays closed whatever is opened.
  expect(writeTo("/home/alice/.config/Jarvis/vault.json", "/home/alice", ["/home/alice"])).toBe(
    "deny",
  );
});
