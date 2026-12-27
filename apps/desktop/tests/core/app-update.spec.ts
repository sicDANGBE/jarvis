import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { createServer } from "node:http";
import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

import { asarArchive } from "../helpers/asar-archive";
import { launchDesktop, makeUserDataDir, makeWorkspace } from "../helpers/electron-app";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const forger = generateKeyPairSync("ed25519");

const OFFERED = "9.0.0";
const APPIMAGE = `jarvis-${OFFERED}-x86_64.AppImage`;
/** Behaves like an AppImage's runtime for `--appimage-extract`. */
const NEW_APP = Buffer.from(`#!/bin/sh
if [ "$1" = "--appimage-extract" ]; then
  mkdir -p squashfs-root
  printf '#!/bin/sh\\necho jarvis-${OFFERED}\\n' > squashfs-root/AppRun
  chmod +x squashfs-root/AppRun
  exit 0
fi
exit 1
`);

function signedManifest(key: KeyObject, file: Buffer): string {
  const payload = Buffer.from(
    JSON.stringify({
      schema: 2,
      product: "jarvis",
      channel: "stable",
      version: OFFERED,
      publishedAt: "2026-12-20T10:00:00Z",
      forced: false,
      notes: "- Mises à jour proposées par Jarvis",
      files: {
        "linux-x64": {
          name: APPIMAGE,
          sha256: createHash("sha256").update(file).digest("hex"),
          size: file.length,
        },
      },
    }),
  );
  return JSON.stringify({
    payload: payload.toString("base64"),
    signature: sign(null, payload, key).toString("base64"),
  });
}

// Issue #35: Jarvis finds a new version on the agency's update server (Internet closed), refuses a
// forged manifest and a download whose checksum is wrong, then installs the verified version and
// restarts, keeping the previous one.
test("in-app update: signed manifest, verified download, replacement at restart", async () => {
  test.setTimeout(150_000);
  const served: { manifest: string; appImage: Buffer } = {
    manifest: signedManifest(forger.privateKey, NEW_APP),
    appImage: NEW_APP,
  };
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url ?? "");
    if (request.url === "/jarvis/stable/jarvis-update.json") {
      response.writeHead(200, { "content-type": "application/json" }).end(served.manifest);
    } else if (request.url === `/jarvis/stable/${APPIMAGE}`) {
      response.writeHead(200).end(served.appImage);
    } else {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  // A Jarvis installed by install.sh: ~/.local/share/jarvis/{app,version}.
  const installRoot = await mkdtemp(join(tmpdir(), "jarvis-installed-"));
  await mkdir(join(installRoot, "app"));
  await writeFile(join(installRoot, "app", "AppRun"), "#!/bin/sh\necho jarvis-old\n");
  await chmod(join(installRoot, "app", "AppRun"), 0o755);
  await writeFile(join(installRoot, "version"), "1.1.0\n");
  // Kept by an earlier update: Electron's fs sees its app.asar as a folder and cannot delete it.
  await mkdir(join(installRoot, "app.previous", "resources"), { recursive: true });
  await writeFile(join(installRoot, "app.previous", "resources", "app.asar"), asarArchive());

  const userDataDir = await makeUserDataDir();
  await writeFile(
    join(userDataDir, "jarvis-config.json"),
    JSON.stringify({
      updates: { server: `http://127.0.0.1:${port}/jarvis`, channel: "stable", autoCheck: false },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [await makeWorkspace("app-update")],
    testMode: "background",
    envOverrides: {
      JARVIS_UPDATE_TEST_PUBLIC_KEY: publicKey.export({ type: "spki", format: "pem" }).toString(),
      JARVIS_UPDATE_TEST_PLATFORM: "linux-x64",
      JARVIS_UPDATE_TEST_INSTALL_ROOT: installRoot,
      JARVIS_UPDATE_TEST_NO_RELAUNCH: "1",
    },
  });
  try {
    const window = await harness.firstWindow();
    await window.getByRole("button", { name: /^Account:/ }).click();
    await window
      .getByRole("menu", { name: "Account menu" })
      .getByRole("menuitem", { name: "Learn more" })
      .click();
    const section = window.getByTestId("app-update");
    await expect(section).toContainText("Updates");
    await expect(section).toContainText("Channel followed: stable");

    // A manifest signed by someone else is refused.
    await section.getByTestId("app-update-check").click();
    await expect(section.getByTestId("app-update-status")).toContainText("The update failed");
    await expect(section.getByTestId("app-update-error")).toContainText("signature incorrecte");
    await expect(section.getByTestId("app-update-install")).toHaveCount(0);

    // Signed by Jarvis's key: offered, with its notes and its source.
    served.manifest = signedManifest(privateKey, NEW_APP);
    await section.getByTestId("app-update-check").click();
    await expect(section.getByTestId("app-update-status")).toContainText(
      `Version ${OFFERED} is available`,
    );
    await expect(section.getByTestId("app-update-status")).toContainText(
      "Source: the agency's update server.",
    );
    await expect(section.getByTestId("app-update-notes")).toContainText(
      "Mises à jour proposées par Jarvis",
    );

    // A download that does not match the signed checksum is refused; nothing changes.
    served.appImage = Buffer.concat([NEW_APP.subarray(0, NEW_APP.length - 2), Buffer.from("X\n")]);
    await section.getByTestId("app-update-install").click();
    await expect(section.getByTestId("app-update-error")).toContainText(
      "empreinte ou taille incorrecte",
    );
    expect(await readFile(join(installRoot, "version"), "utf8")).toBe("1.1.0\n");
    expect(await readFile(join(installRoot, "app", "AppRun"), "utf8")).toContain("jarvis-old");

    // The genuine file: installed, the previous version kept, Jarvis quits to restart.
    served.appImage = NEW_APP;
    await section.getByTestId("app-update-check").click();
    await expect(section.getByTestId("app-update-install")).toBeEnabled();
    const closed = harness.electronApp.waitForEvent("close", { timeout: 60_000 });
    await section.getByTestId("app-update-install").click();
    await closed;
    expect((await readFile(join(installRoot, "version"), "utf8")).trim()).toBe(OFFERED);
    expect(await readFile(join(installRoot, "app", "AppRun"), "utf8")).toContain(
      `jarvis-${OFFERED}`,
    );
    expect(await readFile(join(installRoot, "app.previous", "AppRun"), "utf8")).toContain(
      "jarvis-old",
    );
    // Only the agency server was asked: Internet stays closed (no GitHub call).
    expect(requests.every((url) => url.startsWith("/jarvis/stable/"))).toBe(true);
  } finally {
    await harness.close().catch(() => undefined);
    server.close();
  }
});
