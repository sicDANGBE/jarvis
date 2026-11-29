import { access, constants } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

import type { DesktopToolStatus } from "../../contracts/app-config";

/**
 * Programs looked for, in order, per tool (issue #43). Flatpak exports go by application id;
 * macOS applications by bundle. Only the disk is read: nothing runs, nothing leaves the computer.
 */
const CATALOGUE: readonly {
  readonly id: DesktopToolStatus["id"];
  readonly programs: readonly string[];
  readonly macApps?: readonly string[];
}[] = [
  {
    id: "browser",
    programs: [
      "firefox",
      "chromium",
      "chromium-browser",
      "google-chrome",
      "google-chrome-stable",
      "microsoft-edge",
      "org.mozilla.firefox",
      "org.chromium.Chromium",
      "com.google.Chrome",
    ],
    macApps: ["Firefox.app", "Google Chrome.app", "Safari.app"],
  },
  { id: "drawio", programs: ["drawio", "com.jgraph.drawio.desktop"], macApps: ["draw.io.app"] },
  {
    id: "keyring",
    programs: ["secret-tool", "gnome-keyring-daemon", "kwalletd6", "kwalletd5"],
    macApps: ["Utilities/Keychain Access.app"],
  },
  {
    id: "office",
    programs: [
      "libreoffice",
      "soffice",
      "onlyoffice-desktopeditors",
      "org.libreoffice.LibreOffice",
      "org.onlyoffice.desktopeditors",
    ],
    macApps: ["LibreOffice.app", "Microsoft Word.app", "Pages.app"],
  },
  { id: "git", programs: ["git"] },
];

export async function detectDesktopTools(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => Promise<boolean> = isExecutable,
): Promise<DesktopToolStatus[]> {
  const directories = [
    ...(env.PATH ?? "").split(delimiter).filter(Boolean),
    ...(platform === "linux"
      ? [
          join(homedir(), ".local/share/flatpak/exports/bin"),
          "/var/lib/flatpak/exports/bin",
          "/snap/bin",
        ]
      : []),
  ];
  const extensions = platform === "win32" ? [".exe", ".cmd", ".bat"] : [""];
  return Promise.all(
    CATALOGUE.map(async (tool): Promise<DesktopToolStatus> => {
      for (const program of tool.programs) {
        for (const directory of directories) {
          for (const extension of extensions) {
            if (await exists(join(directory, program + extension))) {
              return { id: tool.id, state: "available", program };
            }
          }
        }
      }
      if (platform === "darwin") {
        for (const app of tool.macApps ?? []) {
          for (const root of [
            "/Applications",
            "/System/Applications",
            join(homedir(), "Applications"),
          ]) {
            if (await exists(join(root, app))) {
              return {
                id: tool.id,
                state: "available",
                program: app
                  .replace(/\.app$/, "")
                  .split("/")
                  .pop(),
              };
            }
          }
        }
      }
      return { id: tool.id, state: "missing" };
    }),
  );
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
