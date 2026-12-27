import { spawn, spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { UPDATE_PUBLIC_KEY } from "../../electron/platform/app-update";

// Issue #57: scripts/install.sh against a local mirror (<source>/<channel>/), with fake AppImages
// that extract themselves and a manifest signed by a test key.
const SCRIPT = path.resolve(__dirname, "../../../../scripts/install.sh");
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const TEST_PUBLIC_PEM = publicKey.export({ type: "spki", format: "pem" }).toString().trim();

interface Mirror {
  readonly url: string;
  readonly requests: { path: string; range?: string }[];
  /** Paths whose next answer stops after this many bytes. */
  readonly cutAfter: Map<string, number>;
  readonly server: Server;
}

function fakeAppImage(version: string): Buffer {
  const script = [
    "#!/bin/sh",
    'if [ "$1" = "--appimage-extract" ]; then',
    "  mkdir -p squashfs-root/usr/share/icons/hicolor/256x256/apps",
    `  printf '#!/bin/sh\\necho ${version}\\n' > squashfs-root/AppRun`,
    "  chmod +x squashfs-root/AppRun",
    `  printf '[Desktop Entry]\\nX-AppImage-Version=${version}\\n' > squashfs-root/jarvis.desktop`,
    "  printf png > squashfs-root/usr/share/icons/hicolor/256x256/apps/jarvis.png",
    "fi",
    "exit 0",
    "",
  ].join("\n");
  // Padding, so that a download can be cut in the middle.
  return Buffer.concat([Buffer.from(script), Buffer.alloc(256 * 1024, "#")]);
}

function publish(root: string, channel: string, version: string, options: { sign?: boolean } = {}) {
  const dir = path.join(root, channel);
  mkdirSync(dir, { recursive: true });
  const name = `jarvis-${version}-x86_64.AppImage`;
  const body = fakeAppImage(version);
  writeFileSync(path.join(dir, name), body);
  const sha256 = createHash("sha256").update(body).digest("hex");
  writeFileSync(path.join(dir, "SHA256SUMS.txt"), `${sha256}  ${name}\n`);
  rmSync(path.join(dir, "jarvis-update.json"), { force: true });
  if (options.sign !== false) {
    const payload = Buffer.from(
      JSON.stringify({
        schema: 2,
        product: "jarvis",
        channel,
        version,
        publishedAt: new Date().toISOString(),
        forced: false,
        notes: 'Notes avec "version":"9.9.9" et "name":"piege"',
        files: { "linux-x64": { name, sha256, size: body.length } },
      }),
    );
    writeFileSync(
      path.join(dir, "jarvis-update.json"),
      JSON.stringify({
        payload: payload.toString("base64"),
        signature: sign(null, payload, privateKey).toString("base64"),
      }),
    );
  }
  return { name, body };
}

async function startMirror(root: string): Promise<Mirror> {
  const requests: Mirror["requests"] = [];
  const cutAfter = new Map<string, number>();
  const server = createServer((request, response) => {
    const url = request.url ?? "/";
    const range = request.headers.range;
    requests.push({ path: url, ...(range ? { range } : {}) });
    const file = path.join(root, decodeURIComponent(url));
    if (!file.startsWith(root) || !existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    const body = readFileSync(file);
    const start = range ? Number(/bytes=(\d+)-/.exec(range)?.[1] ?? 0) : 0;
    const cut = cutAfter.get(url);
    if (cut !== undefined) cutAfter.delete(url);
    const headers = {
      "content-length": String(body.length - start),
      "accept-ranges": "bytes",
      ...(range ? { "content-range": `bytes ${start}-${body.length - 1}/${body.length}` } : {}),
    };
    response.writeHead(range ? 206 : 200, headers);
    if (cut !== undefined) {
      response.write(body.subarray(start, start + cut));
      setTimeout(() => response.destroy(), 50);
      return;
    }
    response.end(body.subarray(start));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, requests, cutAfter, server };
}

function setup() {
  const home = mkdtempSync(path.join(tmpdir(), "jarvis-install-home-"));
  const mirrorRoot = mkdtempSync(path.join(tmpdir(), "jarvis-install-mirror-"));
  // The script under test: the test key instead of the real one, and root allowed (containers).
  const script = path.join(home, "install.sh");
  const source = readFileSync(SCRIPT, "utf8");
  expect(source).toContain(UPDATE_PUBLIC_KEY.trim());
  writeFileSync(
    script,
    source
      .replace(UPDATE_PUBLIC_KEY.trim(), TEST_PUBLIC_PEM)
      .replace('if [ "$(id -u)" = "0" ]; then', 'if [ "$(id -u)" = "-1" ]; then'),
  );
  mkdirSync(path.join(home, ".config", "Jarvis"), { recursive: true });
  writeFileSync(path.join(home, ".config", "Jarvis", "jarvis-settings.json"), '{"garde":true}');
  return { home, mirrorRoot, script };
}

/** Runs the script asynchronously, so the mirror in this process can answer. */
function run(home: string, script: string, args: string[]) {
  return new Promise<{ status: number | null; output: string }>((resolve) => {
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: home, LANG: "C.UTF-8" };
    const child = spawn("sh", [script, ...args], { env });
    let output = "";
    child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("close", (status) => resolve({ status, output }));
  });
}

const installDir = (home: string) => path.join(home, ".local", "share", "jarvis");
const read = (file: string) => readFileSync(file, "utf8").trim();
const downloads = (mirror: Mirror) =>
  mirror.requests.filter((request) => request.path.endsWith(".AppImage"));

test("install, up to date, remembered channel, cache, resume, rollback, uninstall", async () => {
  expect(spawnSync("sh", ["-n", SCRIPT]).status).toBe(0);
  const { home, mirrorRoot, script } = setup();
  const mirror = await startMirror(mirrorRoot);
  try {
    publish(mirrorRoot, "stable", "1.0.0");
    publish(mirrorRoot, "nightly", "1.1.0-nightly.1");

    // First install: nightly from the agency's mirror; both are remembered.
    let result = await run(home, script, ["--source", mirror.url, "--channel", "nightly"]);
    expect(result.output).toContain("signature du manifeste vérifiée");
    expect(result.output).toContain("Jarvis non installé → 1.1.0-nightly.1");
    expect(result.status).toBe(0);
    expect(read(path.join(installDir(home), "version"))).toBe("1.1.0-nightly.1");
    expect(read(path.join(installDir(home), "channel"))).toBe("nightly");
    expect(read(path.join(installDir(home), "source"))).toBe(mirror.url);
    expect(read(path.join(installDir(home), "app", "AppRun"))).toContain("echo 1.1.0-nightly.1");
    expect(read(path.join(home, ".local", "share", "applications", "jarvis.desktop"))).toContain(
      "X-Jarvis-Version=1.1.0-nightly.1",
    );
    expect(
      existsSync(path.join(home, ".cache", "jarvis", "jarvis-1.1.0-nightly.1-x86_64.AppImage")),
    ).toBe(true);

    // Again, without options: up to date, nothing downloaded, distinct exit code.
    mirror.requests.length = 0;
    result = await run(home, script, []);
    expect(result.status).toBe(3);
    expect(result.output).toContain("Jarvis 1.1.0-nightly.1 est déjà à jour.");
    expect(mirror.requests.map((request) => request.path)).toEqual(["/nightly/jarvis-update.json"]);

    // --force reuses the intact cached file.
    result = await run(home, script, ["--force"]);
    expect(result.status).toBe(0);
    expect(result.output).toContain("fichier déjà téléchargé et intègre");
    expect(downloads(mirror)).toEqual([]);

    // A new nightly: the download is cut, then resumes where it stopped.
    publish(mirrorRoot, "nightly", "1.1.0-nightly.2");
    mirror.cutAfter.set("/nightly/jarvis-1.1.0-nightly.2-x86_64.AppImage", 100 * 1024);
    mirror.requests.length = 0;
    result = await run(home, script, []);
    expect(result.status).toBe(1);
    expect(result.output).toContain("relancez le script pour le reprendre");
    expect(read(path.join(installDir(home), "version"))).toBe("1.1.0-nightly.1");
    result = await run(home, script, []);
    expect(result.output).toContain("reprise du téléchargement interrompu");
    expect(result.output).toContain("Jarvis 1.1.0-nightly.1 → 1.1.0-nightly.2");
    expect(result.status).toBe(0);
    expect(downloads(mirror).at(-1)?.range).toMatch(/^bytes=\d+-$/);
    expect(read(path.join(installDir(home), "version.previous"))).toBe("1.1.0-nightly.1");
    // The older AppImage left the cache.
    expect(
      existsSync(path.join(home, ".cache", "jarvis", "jarvis-1.1.0-nightly.1-x86_64.AppImage")),
    ).toBe(false);

    // Rollback, and back again.
    result = await run(home, script, ["--rollback"]);
    expect(result.status).toBe(0);
    expect(result.output).toContain("1.1.0-nightly.2 → 1.1.0-nightly.1");
    expect(read(path.join(installDir(home), "version"))).toBe("1.1.0-nightly.1");
    expect(read(path.join(installDir(home), "app", "AppRun"))).toContain("echo 1.1.0-nightly.1");
    expect(read(path.join(installDir(home), "app.previous", "AppRun"))).toContain("nightly.2");
    result = await run(home, script, ["--rollback"]);
    expect(read(path.join(installDir(home), "version"))).toBe("1.1.0-nightly.2");

    // A bad signature installs nothing.
    publish(mirrorRoot, "nightly", "1.1.0-nightly.3");
    const manifest = path.join(mirrorRoot, "nightly", "jarvis-update.json");
    const envelope = JSON.parse(readFileSync(manifest, "utf8")) as { payload: string };
    const forged = Buffer.from(
      Buffer.from(envelope.payload, "base64").toString().replace("nightly.3", "nightly.4"),
    );
    writeFileSync(manifest, JSON.stringify({ ...envelope, payload: forged.toString("base64") }));
    result = await run(home, script, []);
    expect(result.status).toBe(1);
    expect(result.output).toContain("signature du manifeste incorrecte");
    expect(read(path.join(installDir(home), "version"))).toBe("1.1.0-nightly.2");

    // A corrupted file is refused and removed from the cache.
    publish(mirrorRoot, "stable", "1.0.1");
    writeFileSync(
      path.join(mirrorRoot, "stable", "jarvis-1.0.1-x86_64.AppImage"),
      fakeAppImage("autre"),
    );
    result = await run(home, script, ["--channel", "stable"]);
    expect(result.status).toBe(1);
    expect(result.output).toContain("empreinte SHA-256 incorrecte");
    expect(existsSync(path.join(home, ".cache", "jarvis", "jarvis-1.0.1-x86_64.AppImage"))).toBe(
      false,
    );

    // A release without a signed manifest: SHA256SUMS.txt gives the name and checksum.
    publish(mirrorRoot, "stable", "1.0.2", { sign: false });
    result = await run(home, script, ["--channel", "stable"]);
    expect(result.output).toContain("empreinte lue dans SHA256SUMS.txt");
    expect(result.status).toBe(0);
    expect(read(path.join(installDir(home), "channel"))).toBe("stable");

    // --config drops the agency's configuration (issue #100), readable by the user only; the
    // previous one is kept as .bak, and a file without a server block is refused.
    const agencyFile = path.join(home, "agence.json");
    writeFileSync(agencyFile, '{"server":{"url":"https://jarvis.agence.lan/v1/jarvis/init"}}');
    const configFile = path.join(home, ".config", "Jarvis", "jarvis-config.json");
    writeFileSync(configFile, '{"ancienne":true}');
    result = await run(home, script, ["--config", agencyFile]);
    expect(result.output).toContain("configuration de l'agence déposée");
    expect(read(configFile)).toContain("jarvis.agence.lan");
    expect(statSync(configFile).mode & 0o777).toBe(0o600);
    expect(read(`${configFile}.bak`)).toBe('{"ancienne":true}');
    writeFileSync(agencyFile, "{}");
    result = await run(home, script, ["--config", agencyFile]);
    expect(result.status).toBe(1);
    expect(result.output).toContain("bloc « server »");

    // The user's settings were never touched; uninstall keeps them too, and removes the timer of
    // the tasks run while Jarvis is closed (#37).
    const units = path.join(home, ".config", "systemd", "user");
    mkdirSync(units, { recursive: true });
    writeFileSync(path.join(units, "jarvis-tasks.timer"), "[Timer]\n");
    writeFileSync(path.join(units, "jarvis-tasks.service"), "[Service]\n");
    result = await run(home, script, ["--uninstall"]);
    expect(result.status).toBe(0);
    expect(existsSync(installDir(home))).toBe(false);
    expect(existsSync(path.join(units, "jarvis-tasks.timer"))).toBe(false);
    expect(existsSync(path.join(units, "jarvis-tasks.service"))).toBe(false);
    expect(read(path.join(home, ".config", "Jarvis", "jarvis-settings.json"))).toBe(
      '{"garde":true}',
    );
  } finally {
    mirror.server.close();
    rmSync(home, { recursive: true, force: true });
    rmSync(mirrorRoot, { recursive: true, force: true });
  }
});

test("bad options exit with 2, and a missing previous version is reported", async () => {
  const { home, script } = setup();
  try {
    expect((await run(home, script, ["--channel", "beta"])).status).toBe(2);
    expect((await run(home, script, ["--channel"])).status).toBe(2);
    expect((await run(home, script, ["--inconnue"])).status).toBe(2);
    const result = await run(home, script, ["--rollback"]);
    expect(result.status).toBe(1);
    expect(result.output).toContain("aucune version précédente");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
