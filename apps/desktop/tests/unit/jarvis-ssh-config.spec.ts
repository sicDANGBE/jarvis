import { mkdtemp, readFile, stat, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, test } from "@playwright/test";

import {
  deleteSshHost,
  readSshConfig,
  saveSshHost,
  sshFirstHop,
  validateSshHostInput,
} from "../../electron/remote/ssh-config";

async function sshDir(config?: string): Promise<string> {
  const dir = path.join(await mkdtemp(path.join(tmpdir(), "jarvis-ssh-")), ".ssh");
  await mkdir(dir, { recursive: true });
  if (config !== undefined) await writeFile(path.join(dir, "config"), config);
  return dir;
}

const SAMPLE = `# Ma configuration
Host serveur
    HostName 10.0.0.5
    User alice
    # bastion de l'agence
    ProxyCommand nc -X 5 %h %p

Include conf.d/*

Host *
    ServerAliveInterval 30
`;

test("lists Host and Match blocks across included files, only concrete aliases editable", async () => {
  const dir = await sshDir(SAMPLE);
  await mkdir(path.join(dir, "conf.d"));
  await writeFile(path.join(dir, "conf.d", "projet"), "Host projet\n  HostName projet.lan\n");
  await writeFile(path.join(dir, "id_ed25519"), "PRIVATE");
  await writeFile(path.join(dir, "id_ed25519.pub"), "ssh-ed25519 AAAA alice@poste\n");
  const state = await readSshConfig(path.join(dir, "config"));
  expect(state.hosts.map((host) => [host.patterns.join(" "), host.editable])).toEqual([
    ["serveur", true],
    ["*", false],
    ["projet", true],
  ]);
  expect(state.hosts[0]?.options).toEqual([
    { key: "HostName", value: "10.0.0.5" },
    { key: "User", value: "alice" },
    { key: "ProxyCommand", value: "nc -X 5 %h %p" },
    // As in ssh, an Include after a Host line belongs to that block.
    { key: "Include", value: "conf.d/*" },
  ]);
  expect(state.keys).toEqual([
    {
      name: "id_ed25519",
      path: path.join(dir, "id_ed25519"),
      type: "ssh-ed25519",
      publicKey: "ssh-ed25519 AAAA alice@poste",
    },
  ]);
  expect(JSON.stringify(state)).not.toContain("PRIVATE");
});

test("editing a host keeps its comments, protected options and the rest of the file", async () => {
  const dir = await sshDir(SAMPLE);
  const config = path.join(dir, "config");
  await saveSshHost(
    validateSshHostInput({
      originalAlias: "serveur",
      alias: "serveur-prod",
      options: [
        { key: "HostName", value: "10.0.0.6" },
        { key: "User", value: "bob" },
        { key: "IdentityFile", value: "~/.ssh/mes clés/id" },
      ],
    }),
    config,
  );
  expect(await readFile(config, "utf8")).toBe(`# Ma configuration
Host serveur-prod
    HostName 10.0.0.6
    User bob
    IdentityFile "~/.ssh/mes clés/id"
    # bastion de l'agence
    ProxyCommand nc -X 5 %h %p

Include conf.d/*

Host *
    ServerAliveInterval 30
`);
  expect(await readFile(`${config}.jarvis.bak`, "utf8")).toBe(SAMPLE);
  expect((await stat(config)).mode & 0o777).toBe(0o600);
});

test("a new host goes before the catch-all block, and can be deleted again", async () => {
  const dir = await sshDir(SAMPLE);
  const config = path.join(dir, "config");
  await saveSshHost(
    validateSshHostInput({ alias: "nas", options: [{ key: "HostName", value: "192.168.1.20" }] }),
    config,
  );
  const added = await readFile(config, "utf8");
  expect(added).toContain("Host nas\n    HostName 192.168.1.20\n\nHost *");
  await deleteSshHost("nas", config);
  expect(await readFile(config, "utf8")).toBe(SAMPLE);
});

test("creates the configuration when there is none", async () => {
  const dir = await sshDir();
  const config = path.join(dir, "config");
  const state = await saveSshHost(
    validateSshHostInput({ alias: "pi", options: [{ key: "User", value: "pi" }] }),
    config,
  );
  expect(state.exists).toBe(true);
  expect(await readFile(config, "utf8")).toBe("Host pi\n    User pi\n");
});

test("refuses commands, bad names, duplicates and multi-line values", async () => {
  const dir = await sshDir(SAMPLE);
  const config = path.join(dir, "config");
  for (const key of ["ProxyCommand", "LocalCommand", "PermitLocalCommand", "Include", "Match"])
    expect(() =>
      validateSshHostInput({ alias: "x", options: [{ key, value: "touch /tmp/pwned" }] }),
    ).toThrow(key);
  expect(() => validateSshHostInput({ alias: "a b", options: [] })).toThrow();
  expect(() => validateSshHostInput({ alias: "*", options: [] })).toThrow();
  expect(() =>
    validateSshHostInput({ alias: "x", options: [{ key: "User", value: "a\nProxyCommand x" }] }),
  ).toThrow();
  await expect(
    saveSshHost(validateSshHostInput({ alias: "projet-x", options: [] }), config),
  ).resolves.toBeTruthy();
  await expect(
    saveSshHost(validateSshHostInput({ alias: "serveur", options: [] }), config),
  ).rejects.toThrow("serveur");
});

test("the first machine contacted is the ProxyJump's first hop", () => {
  expect(
    sshFirstHop([
      { key: "hostname", value: "10.0.0.5" },
      { key: "port", value: "2222" },
    ]),
  ).toEqual({ host: "10.0.0.5", port: 2222 });
  expect(
    sshFirstHop([
      { key: "hostname", value: "10.0.0.5" },
      { key: "proxyjump", value: "alice@bastion.example.com:2200,interne" },
    ]),
  ).toEqual({ host: "bastion.example.com", port: 2200 });
  expect(sshFirstHop([{ key: "proxyjump", value: "[fd00::1]" }])).toEqual({
    host: "fd00::1",
    port: 22,
  });
});
