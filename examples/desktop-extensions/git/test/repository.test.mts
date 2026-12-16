import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parseStatus, remoteHost, Repository } from "../repository.ts";

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "jarvis-git-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const remote = join(dir, "remote.git");
  const work = join(dir, "work");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git(dir, "init", "--bare", "--initial-branch=main", remote);
  git(dir, "init", "--initial-branch=main", work);
  const configure = (cwd: string) => {
    git(cwd, "config", "user.name", "Test");
    git(cwd, "config", "user.email", "test@example.com");
    git(cwd, "config", "commit.gpgsign", "false");
  };
  configure(work);
  git(work, "remote", "add", "origin", remote);
  return { dir, remote, work, git, configure };
}
const open = (cwd: string) => new Repository(cwd, new AbortController().signal);

await test("stages, commits and pushes a new branch", async (t) => {
  const { work, remote, git } = setup(t);
  const repository = open(work);
  writeFileSync(join(work, "fichier accentué é.txt"), "un\n");
  writeFileSync(join(work, "-n"), "option\n");
  let state = await repository.read();
  assert.deepEqual(state.files.map((file) => file.path).sort(), ["-n", "fichier accentué é.txt"]);
  await repository.stage(["-n", "fichier accentué é.txt"], true);
  await repository.stage(["-n"], false);
  state = await repository.read();
  assert.deepEqual(
    state.files.filter((file) => file.staged).map((file) => file.path),
    ["fichier accentué é.txt"],
  );
  await repository.commit("--amend\n\nCe texte n'est pas une option");
  await repository.push();
  state = await repository.read();
  assert.equal(state.upstream, "origin/main");
  assert.equal(state.ahead, 0);
  assert.equal(git(remote, "log", "--format=%s").trim(), "--amend");
});

await test("renames and partial staging are reported", async (t) => {
  const { work, git } = setup(t);
  const repository = open(work);
  writeFileSync(join(work, "a.txt"), "une ligne assez longue\n".repeat(10));
  await repository.stage(["a.txt"], true);
  await repository.commit("a");
  git(work, "mv", "a.txt", "b c.txt");
  writeFileSync(join(work, "b c.txt"), "une ligne assez longue\n".repeat(11));
  const { files } = await repository.read();
  assert.deepEqual(files, [
    { path: "b c.txt", from: "a.txt", staged: true, partial: true, kind: "renamed" },
  ]);
});

await test("a diverged branch is neither overwritten nor merged", async (t) => {
  const { dir, remote, work, git, configure } = setup(t);
  const repository = open(work);
  writeFileSync(join(work, "a"), "1");
  await repository.stage(["a"], true);
  await repository.commit("base");
  await repository.push();
  const other = join(dir, "other");
  git(dir, "clone", remote, other);
  configure(other);
  git(other, "commit", "--allow-empty", "-m", "ailleurs");
  git(other, "push");
  writeFileSync(join(work, "a"), "2");
  await repository.stage(["a"], true);
  await repository.commit("ici");
  await assert.rejects(repository.push(), /Récupérez-les/);
  await assert.rejects(repository.pull(), /divergé/);
  assert.equal(git(remote, "log", "-1", "--format=%s").trim(), "ailleurs");
  assert.equal(git(work, "log", "-1", "--format=%s").trim(), "ici");
});

await test("branches: create, switch, and refuse names that are options", async (t) => {
  const { work } = setup(t);
  const repository = open(work);
  writeFileSync(join(work, "a"), "1");
  await repository.stage(["a"], true);
  await repository.commit("a");
  await repository.create("essai");
  assert.equal((await repository.read()).branch, "essai");
  await repository.switchTo("main");
  assert.equal((await repository.read()).branch, "main");
  await assert.rejects(repository.switchTo("--detach"), /invalide/);
  await assert.rejects(repository.create("a..b"), /invalide/);
});

await test("explains a folder without Git and a computer without git", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "jarvis-nogit-"));
  const path = process.env.PATH;
  t.after(() => {
    process.env.PATH = path;
    rmSync(dir, { recursive: true, force: true });
  });
  await assert.rejects(open(dir).read(), /n'est pas un dépôt Git/);
  process.env.PATH = dir;
  await assert.rejects(open(dir).read(), /Git n'est pas installé/);
});

await test("http and ssh remotes go through Jarvis's gateway, which can refuse", async (t) => {
  const { work, git } = setup(t);
  const asked: string[] = [];
  const proxy = createServer();
  proxy.on("connect", (request, socket) => {
    asked.push(request.url ?? "");
    socket.end("HTTP/1.1 403 Blocked by Jarvis\r\n\r\n");
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  const address = proxy.address();
  assert.ok(address && typeof address === "object");
  process.env.JARVIS_NETWORK_PROXY = `http://127.0.0.1:${address.port}`;
  t.after(() => {
    delete process.env.JARVIS_NETWORK_PROXY;
    proxy.close();
  });
  git(work, "remote", "set-url", "origin", "https://git.example/depot.git");
  await assert.rejects(open(work).fetch(), /bloquent/);
  git(work, "remote", "set-url", "origin", "git@git.example:depot.git");
  const hasSsh = (() => {
    try {
      execFileSync("ssh", ["-V"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  })();
  if (hasSsh) await assert.rejects(open(work).fetch(), /bloquent/);
  assert.deepEqual(asked, ["git.example:443", ...(hasSsh ? ["git.example:22"] : [])]);
});

await test("a remote's credentials are never shown", () => {
  assert.equal(remoteHost("https://user:jeton@git.example/depot.git"), "git.example");
  assert.equal(remoteHost("git@git.example:equipe/depot.git"), "git.example");
  assert.equal(remoteHost("ssh://git@git.example:2222/depot.git"), "git.example");
  assert.equal(remoteHost("/srv/depot.git"), "dossier local");
});

await test("a conflict is never shown as staged", () => {
  const { files } = parseStatus("u UU N... 100644 100644 100644 100644 a b c fichier en conflit\0");
  assert.deepEqual(files, [
    { path: "fichier en conflit", from: null, staged: false, partial: false, kind: "conflict" },
  ]);
});
