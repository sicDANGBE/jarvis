import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";

import {
  applyStagedUpdate,
  channelOf,
  detectInstallTarget,
  downloadUpdate,
  findUpdate,
  openSignedManifest,
  stageUpdate,
  updateSources,
  type UpdateNetwork,
  type UpdateOffer,
} from "../../electron/platform/app-update";
import { AppUpdateService } from "../../electron/platform/app-update-service";
import { parseManagedConfig } from "../../electron/jarvis/managed-config";
import { asarArchive } from "../helpers/asar-archive";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const PUBLIC_PEM = publicKey.export({ type: "spki", format: "pem" }).toString();
const other = generateKeyPairSync("ed25519");

function envelope(manifest: object, key: KeyObject = privateKey): string {
  const payload = Buffer.from(JSON.stringify(manifest));
  return JSON.stringify({
    payload: payload.toString("base64"),
    signature: sign(null, payload, key).toString("base64"),
  });
}

function manifest(version: string, file: Buffer, extra: object = {}) {
  return {
    schema: 2,
    product: "jarvis",
    channel: channelOf(version),
    version,
    publishedAt: "2026-12-20T10:00:00Z",
    forced: false,
    notes: "- Mode équipe",
    files: {
      "linux-x64": {
        name: `jarvis-${version}-x86_64.AppImage`,
        sha256: createHash("sha256").update(file).digest("hex"),
        size: file.length,
      },
    },
    ...extra,
  };
}

/** Fake network: a URL → body map; every call is recorded and passes the guard. */
function fakeNetwork(files: Record<string, string | Buffer>, blocked: string[] = []) {
  const calls: string[] = [];
  const network: UpdateNetwork = {
    guard: async (url) => {
      calls.push(url);
      const host = new URL(url).hostname;
      return blocked.includes(host)
        ? { allowed: false, reason: "bloqué" }
        : { allowed: true, reason: "ok" };
    },
    fetchText: async (url) => {
      const body = files[url];
      if (body === undefined) return undefined;
      return body.toString();
    },
    fetchStream: async (url) => {
      const body = files[url];
      if (body === undefined) throw new Error("HTTP 404");
      const buffer = Buffer.from(body);
      return (async function* () {
        for (let i = 0; i < buffer.length; i += 7) yield buffer.subarray(i, i + 7);
      })();
    },
  };
  return { network, calls };
}

/** A shell script that behaves like an AppImage's runtime for `--appimage-extract`. */
function fakeAppImage(label: string): Buffer {
  return Buffer.from(`#!/bin/sh
if [ "$1" = "--appimage-extract" ]; then
  mkdir -p squashfs-root
  printf '#!/bin/sh\\necho ${label}\\n' > squashfs-root/AppRun
  chmod +x squashfs-root/AppRun
  exit 0
fi
exit 1
`);
}

const SERVER = "http://updates.agence.local/jarvis";
const NIGHTLY = updateSources({ channel: "nightly", internet: true, server: SERVER });

test("the channel follows the installed version; GitHub comes first, then the agency server", () => {
  expect(channelOf("1.1.0-nightly.39")).toBe("nightly");
  expect(channelOf("1.1.0")).toBe("stable");
  expect(NIGHTLY.map((source) => source.base)).toEqual([
    "https://github.com/sicDANGBE/jarvis/releases/download/nightly/",
    `${SERVER}/nightly/`,
  ]);
  expect(updateSources({ channel: "stable", internet: true }).map((s) => s.base)).toEqual([
    "https://github.com/sicDANGBE/jarvis/releases/latest/download/",
  ]);
  // Internet closed: only the agency server; nothing configured: no source, no call.
  expect(updateSources({ channel: "stable", internet: false, server: SERVER })).toEqual([
    { kind: "server", base: `${SERVER}/stable/` },
  ]);
  expect(updateSources({ channel: "stable", internet: false })).toEqual([]);
});

test("a manifest is trusted only with a valid signature from the embedded key", () => {
  const file = Buffer.from("app");
  const signed = JSON.parse(envelope(manifest("1.2.0", file))) as unknown;
  expect(openSignedManifest(signed, [PUBLIC_PEM]).version).toBe("1.2.0");
  const foreign = JSON.parse(envelope(manifest("1.2.0", file), other.privateKey)) as unknown;
  expect(() => openSignedManifest(foreign, [PUBLIC_PEM])).toThrow(/signature incorrecte/);
  const tampered = JSON.parse(envelope(manifest("1.2.0", file))) as { payload: string };
  tampered.payload = Buffer.from(JSON.stringify(manifest("9.9.9", file))).toString("base64");
  expect(() => openSignedManifest(tampered, [PUBLIC_PEM])).toThrow(/signature incorrecte/);
  expect(() => openSignedManifest({ payload: "x" }, [PUBLIC_PEM])).toThrow(/enveloppe/);
  // A version outside its channel is refused even when signed.
  const crossed = JSON.parse(
    envelope({ ...manifest("1.2.0", file), channel: "nightly" }),
  ) as unknown;
  expect(() => openSignedManifest(crossed, [PUBLIC_PEM])).toThrow(/hors de son canal/);
});

test("findUpdate offers a newer signed version, falls back to the agency server, and reads its forced list", async () => {
  const file = fakeAppImage("new");
  const base = {
    channel: "nightly" as const,
    platform: "linux-x64" as const,
    publicKeys: [PUBLIC_PEM],
  };
  const github = `${NIGHTLY[0]!.base}jarvis-update.json`;
  const server = `${NIGHTLY[1]!.base}jarvis-update.json`;

  const fromGithub = fakeNetwork({ [github]: envelope(manifest("1.1.0-nightly.40", file)) });
  const offered = await findUpdate({
    ...base,
    currentVersion: "1.1.0-nightly.39",
    sources: NIGHTLY,
    network: fromGithub.network,
  });
  expect(offered.status).toBe("available");
  if (offered.status !== "available") return;
  expect(offered.offer).toMatchObject({
    version: "1.1.0-nightly.40",
    forced: false,
    notes: "- Mode équipe",
  });
  expect(offered.offer.source.kind).toBe("github");
  expect(fromGithub.calls).toEqual([github]);

  const same = await findUpdate({
    ...base,
    currentVersion: "1.1.0-nightly.40",
    sources: NIGHTLY,
    network: fromGithub.network,
  });
  expect(same.status).toBe("up-to-date");

  // GitHub fails (blocked or forged): the agency server answers, and imposes this version.
  const fallback = fakeNetwork({
    [github]: envelope(manifest("1.1.0-nightly.41", file), other.privateKey),
    [server]: envelope(manifest("1.1.0-nightly.40", file)),
    [`${NIGHTLY[1]!.base}jarvis-update-policy.json`]: JSON.stringify({
      forced: ["1.1.0-nightly.40"],
    }),
  });
  const fromServer = await findUpdate({
    ...base,
    currentVersion: "1.1.0-nightly.39",
    sources: NIGHTLY,
    network: fallback.network,
  });
  expect(fromServer.status).toBe("available");
  if (fromServer.status !== "available") return;
  expect(fromServer.offer.source.kind).toBe("server");
  expect(fromServer.offer.forced).toBe(true);

  const nothing = await findUpdate({
    ...base,
    currentVersion: "1.1.0-nightly.39",
    sources: [],
    network: fallback.network,
  });
  expect(nothing.status).toBe("no-source");

  const failing = await findUpdate({
    ...base,
    currentVersion: "1.1.0-nightly.39",
    sources: NIGHTLY,
    network: fakeNetwork({}, ["github.com"]).network,
  });
  expect(failing.status).toBe("error");
  if (failing.status === "error") {
    expect(failing.message).toContain("GitHub : accès réseau bloqué vers github.com");
    expect(failing.message).toContain("serveur de l'agence : aucun manifeste");
  }
});

function offerFor(version: string, body: Buffer, sha?: string): UpdateOffer {
  const entry = manifest(version, body).files["linux-x64"];
  return {
    currentVersion: "1.1.0-nightly.39",
    version,
    channel: "nightly",
    forced: false,
    notes: "",
    file: { ...entry, ...(sha ? { sha256: sha } : {}) },
    source: { kind: "server", base: `${SERVER}/nightly/` },
  };
}

test("a download with a wrong checksum or size is refused and removed", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "jarvis-update-"));
  const body = fakeAppImage("new");
  const good = offerFor("1.1.0-nightly.40", body);
  const url = `${SERVER}/nightly/${good.file.name}`;
  const progress: number[] = [];
  const file = await downloadUpdate(good, dir, fakeNetwork({ [url]: body }).network, (p) =>
    progress.push(p),
  );
  expect(readFileSync(file)).toEqual(body);
  expect(progress.at(-1)).toBe(1);

  const bad = offerFor("1.1.0-nightly.40", body, "0".repeat(64));
  const badDir = mkdtempSync(path.join(tmpdir(), "jarvis-update-"));
  await expect(downloadUpdate(bad, badDir, fakeNetwork({ [url]: body }).network)).rejects.toThrow(
    /empreinte ou taille incorrecte/,
  );
  expect(existsSync(path.join(badDir, bad.file.name))).toBe(false);
  expect(existsSync(path.join(badDir, `${bad.file.name}.part`))).toBe(false);

  const longer = fakeNetwork({ [url]: Buffer.concat([body, Buffer.from("extra")]) });
  await expect(
    downloadUpdate(good, mkdtempSync(path.join(tmpdir(), "j-")), longer.network),
  ).rejects.toThrow(/dépasse la taille annoncée/);
});

function installedRoot(version: string): string {
  const root = mkdtempSync(path.join(tmpdir(), "jarvis-install-"));
  mkdirSync(path.join(root, "app"));
  writeFileSync(path.join(root, "app", "AppRun"), "#!/bin/sh\necho old\n");
  chmodSync(path.join(root, "app", "AppRun"), 0o755);
  writeFileSync(path.join(root, "version"), `${version}\n`);
  return root;
}

test("an install.sh installation is replaced by the extracted update, keeping the previous one", async () => {
  const root = installedRoot("1.1.0-nightly.39");
  expect(
    await detectInstallTarget({
      platform: "linux",
      packaged: true,
      execPath: path.join(root, "app", "jarvis"),
      appImage: undefined,
    }),
  ).toEqual({ kind: "extracted", root });
  expect(
    await detectInstallTarget({
      platform: "linux",
      packaged: false,
      execPath: "/opt/dev/electron",
      appImage: undefined,
    }),
  ).toEqual({ kind: "manual" });

  const body = fakeAppImage("new");
  const offer = offerFor("1.1.0-nightly.40", body);
  const work = path.join(root, ".update-1.1.0-nightly.40");
  const downloaded = await downloadUpdate(
    offer,
    work,
    fakeNetwork({ [`${SERVER}/nightly/${offer.file.name}`]: body }).network,
  );
  const staged = await stageUpdate({ kind: "extracted", root }, offer.version, downloaded);
  // Nothing changed before the restart.
  expect(readFileSync(path.join(root, "app", "AppRun"), "utf8")).toContain("old");

  const program = await applyStagedUpdate(staged);
  expect(program).toBe(path.join(root, "app", "AppRun"));
  expect(readFileSync(program, "utf8")).toContain("echo new");
  expect(readFileSync(path.join(root, "app.previous", "AppRun"), "utf8")).toContain("old");
  expect(readFileSync(path.join(root, "version"), "utf8").trim()).toBe("1.1.0-nightly.40");
  // Noted for install.sh --rollback (issue #57).
  expect(readFileSync(path.join(root, "version.previous"), "utf8").trim()).toBe("1.1.0-nightly.39");
  expect(existsSync(work)).toBe(false);
});

test("inside Electron, old versions holding an app.asar are really removed", async () => {
  // Electron's node:fs shows app.asar as a folder, which plain Node never does: run the real code there.
  const require = createRequire(__filename);
  const root = installedRoot("1.1.0-nightly.39");
  const workDir = path.join(root, ".update-1.1.0-nightly.40");
  // Previous version, and leftovers of an update that failed: both must be cleared.
  for (const dir of [path.join(root, "app.previous"), path.join(workDir, "squashfs-root")]) {
    mkdirSync(path.join(dir, "resources"), { recursive: true });
    writeFileSync(path.join(dir, "resources", "app.asar"), asarArchive());
  }
  const downloaded = path.join(workDir, "jarvis.AppImage");
  writeFileSync(downloaded, fakeAppImage("new"));

  const bundle = path.join(root, "app-update.cjs");
  await build({
    entryPoints: [path.resolve(__dirname, "../../electron/platform/app-update.ts")],
    outfile: bundle,
    bundle: true,
    platform: "node",
    format: "cjs",
    logLevel: "silent",
  });
  const script = path.join(root, "run.cjs");
  writeFileSync(
    script,
    `const { stageUpdate, applyStagedUpdate } = require(${JSON.stringify(bundle)});
stageUpdate(${JSON.stringify({ kind: "extracted", root })}, "1.1.0-nightly.40", ${JSON.stringify(downloaded)})
  .then(applyStagedUpdate)
  .catch((error) => { console.error(error.message); process.exitCode = 1; });
`,
  );
  execFileSync(require("electron") as string, [script], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", HOME: root, XDG_DATA_HOME: root },
  });

  expect(readFileSync(path.join(root, "app", "AppRun"), "utf8")).toContain("echo new");
  expect(readFileSync(path.join(root, "app.previous", "AppRun"), "utf8")).toContain("old");
  expect(existsSync(path.join(root, "app.previous", "resources"))).toBe(false);
  expect(existsSync(workDir)).toBe(false);
});

test("a plain AppImage is replaced in place, the previous one kept next to it", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "jarvis-appimage-"));
  const current = path.join(dir, "Jarvis.AppImage");
  writeFileSync(current, fakeAppImage("old"));
  const target = await detectInstallTarget({
    platform: "linux",
    packaged: true,
    execPath: "/tmp/.mount_Jarvis/jarvis",
    appImage: current,
  });
  expect(target).toEqual({ kind: "appimage", file: current });
  const body = fakeAppImage("new");
  const offer = offerFor("1.1.0-nightly.40", body);
  const downloaded = await downloadUpdate(
    offer,
    path.join(dir, ".jarvis-update-1.1.0-nightly.40"),
    fakeNetwork({ [`${SERVER}/nightly/${offer.file.name}`]: body }).network,
  );
  if (target.kind !== "appimage") return;
  const program = await applyStagedUpdate(await stageUpdate(target, offer.version, downloaded));
  expect(program).toBe(current);
  expect(readFileSync(current, "utf8")).toContain("echo new");
  expect(readFileSync(`${current}.previous`, "utf8")).toContain("echo old");
});

test("the service offers once, waits for a quiet moment, and installs a forced version by itself", async () => {
  const root = installedRoot("1.1.0-nightly.39");
  const body = fakeAppImage("new");
  const sources = updateSources({ channel: "nightly", internet: false, server: SERVER });
  const files: Record<string, string | Buffer> = {
    [`${SERVER}/nightly/jarvis-update.json`]: envelope(manifest("1.1.0-nightly.40", body)),
    [`${SERVER}/nightly/jarvis-1.1.0-nightly.40-x86_64.AppImage`]: body,
  };
  const notified: string[] = [];
  const restarts: string[] = [];
  let busy: string | undefined = "Une réponse est en cours.";
  const service = new AppUpdateService({
    currentVersion: "1.1.0-nightly.39",
    channel: "nightly",
    platform: "linux-x64",
    publicKeys: [PUBLIC_PEM],
    network: fakeNetwork(files).network,
    target: async () => ({ kind: "extracted", root }),
    sources: () => sources,
    busyReason: async () => busy,
    beforeRestart: async () => {},
    restart: (program) => restarts.push(program),
    openPage: async () => {},
    notifyAvailable: (offer) => notified.push(offer.version),
    warnForced: async () => {},
  });
  await expect.poll(() => service.getState().canInstall).toBe(true);

  expect((await service.check()).status).toBe("available");
  await service.check();
  expect(notified).toEqual(["1.1.0-nightly.40"]);

  // A reply is running: the update is downloaded and verified, but Jarvis does not restart.
  const waiting = await service.install();
  expect(waiting).toMatchObject({ status: "ready", error: "Une réponse est en cours." });
  expect(restarts).toEqual([]);
  busy = undefined;
  const done = await service.install();
  expect(done.status).toBe("installing");
  expect(restarts).toEqual([path.join(root, "app", "AppRun")]);
  expect(readFileSync(path.join(root, "version"), "utf8").trim()).toBe("1.1.0-nightly.40");

  // Forced version: no question, installed as soon as nothing runs.
  const root2 = installedRoot("1.1.0-nightly.40");
  files[`${SERVER}/nightly/jarvis-update.json`] = envelope(
    manifest("1.1.0-nightly.41", body, { forced: true }),
  );
  files[`${SERVER}/nightly/jarvis-1.1.0-nightly.41-x86_64.AppImage`] = body;
  const warned: string[] = [];
  const forced = new AppUpdateService({
    currentVersion: "1.1.0-nightly.40",
    channel: "nightly",
    platform: "linux-x64",
    publicKeys: [PUBLIC_PEM],
    network: fakeNetwork(files).network,
    target: async () => ({ kind: "extracted", root: root2 }),
    sources: () => sources,
    busyReason: async () => undefined,
    beforeRestart: async () => {},
    restart: (program) => restarts.push(program),
    openPage: async () => {},
    notifyAvailable: (offer) => notified.push(offer.version),
    warnForced: async (offer) => {
      warned.push(offer.version);
    },
  });
  await expect.poll(() => forced.getState().canInstall).toBe(true);
  const state = await forced.check();
  expect(state.forced).toBe(true);
  await expect.poll(() => restarts.length).toBe(2);
  expect(warned).toEqual(["1.1.0-nightly.41"]);
  expect(notified).toEqual(["1.1.0-nightly.40"]);
  expect(readFileSync(path.join(root2, "version"), "utf8").trim()).toBe("1.1.0-nightly.41");
});

test("the agency configuration names the update server and the channel", () => {
  const base = {
    version: 1,
    issuedAt: "2026-12-01T00:00:00Z",
    expiresAt: "2027-12-01T00:00:00Z",
    systemPrompt: "",
    egress: { mode: "intranet", hosts: [] },
  };
  expect(
    parseManagedConfig({
      ...base,
      updates: { server: "https://maj.agence.local/jarvis/", channel: "stable" },
    }).updates,
  ).toEqual({ server: "https://maj.agence.local/jarvis", channel: "stable", autoCheck: true });
  expect(() => parseManagedConfig({ ...base, updates: { server: "ftp://x" } })).toThrow(
    /http\(s\)/,
  );
  expect(() =>
    parseManagedConfig({ ...base, updates: { server: "https://u:p@maj.agence.local" } }),
  ).toThrow(/identifiants/);
  expect(() => parseManagedConfig({ ...base, updates: { channel: "beta" } })).toThrow(/stable/);
});
