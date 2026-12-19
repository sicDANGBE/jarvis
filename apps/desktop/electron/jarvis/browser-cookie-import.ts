/**
 * Sign-ins of the user's own browsers, imported into the built-in browser (issue #80).
 *
 * - Only at the user's request, site by site: the user picks a profile, then the sites.
 * - Everything is read on this computer: the browser's cookie database (a copy, so a running
 *   browser is not disturbed) and, for Chromium browsers, the key the system keyring keeps.
 *   Nothing goes on the network.
 * - Cookie values never leave the main process: listings carry site names and counts only, and
 *   neither the journal nor the agent ever sees a value.
 *
 * Supported: Firefox everywhere; Chrome, Chromium, Edge, Brave and Vivaldi on Linux and macOS.
 * Chromium browsers on Windows bind their cookies to the browser itself (app-bound encryption):
 * they cannot be read by another program.
 */
import { execFile } from "node:child_process";
import { createDecipheriv, createHash, pbkdf2Sync } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { BrowserProfile, BrowserSite } from "../../contracts/browser";

/** Its message is a code the settings screen translates: "browser-import:<code>". */
export class BrowserImportError extends Error {
  constructor(
    readonly code:
      "keyring" | "unreadable" | "windows" | "unsupported" | "profile-gone" | "no-site",
    detail?: string,
  ) {
    super(`browser-import:${code}${detail ? ` (${detail})` : ""}`);
  }
}

/** A cookie as Electron's `cookies.set` takes it, read from a profile. */
export interface ImportedCookie {
  readonly url: string;
  readonly name: string;
  readonly value: string;
  readonly domain?: string;
  readonly path: string;
  readonly secure: boolean;
  readonly httpOnly: boolean;
  readonly expirationDate?: number;
  readonly sameSite: "unspecified" | "no_restriction" | "lax" | "strict";
}

interface ChromiumFamily {
  readonly kind: "chromium";
  readonly browser: string;
  /** Data folders, relative to the home folder, per platform. */
  readonly dirs: Partial<Record<NodeJS.Platform, readonly string[]>>;
  /** libsecret `application` attribute (Linux). */
  readonly keyring: string;
  /** Keychain service and account (macOS). */
  readonly keychain: readonly [string, string];
}

interface FirefoxFamily {
  readonly kind: "firefox";
  readonly browser: string;
  readonly dirs: Partial<Record<NodeJS.Platform, readonly string[]>>;
}

type Family = ChromiumFamily | FirefoxFamily;

const MAC = "Library/Application Support";
const WIN_LOCAL = "AppData/Local";
const FAMILIES: readonly Family[] = [
  {
    kind: "chromium",
    browser: "Chrome",
    dirs: {
      linux: [".config/google-chrome"],
      darwin: [`${MAC}/Google/Chrome`],
      win32: [`${WIN_LOCAL}/Google/Chrome/User Data`],
    },
    keyring: "chrome",
    keychain: ["Chrome Safe Storage", "Chrome"],
  },
  {
    kind: "chromium",
    browser: "Chromium",
    dirs: {
      linux: [".config/chromium", "snap/chromium/common/chromium"],
      darwin: [`${MAC}/Chromium`],
      win32: [`${WIN_LOCAL}/Chromium/User Data`],
    },
    keyring: "chromium",
    keychain: ["Chromium Safe Storage", "Chromium"],
  },
  {
    kind: "chromium",
    browser: "Edge",
    dirs: {
      linux: [".config/microsoft-edge"],
      darwin: [`${MAC}/Microsoft Edge`],
      win32: [`${WIN_LOCAL}/Microsoft/Edge/User Data`],
    },
    keyring: "chromium",
    keychain: ["Microsoft Edge Safe Storage", "Microsoft Edge"],
  },
  {
    kind: "chromium",
    browser: "Brave",
    dirs: {
      linux: [".config/BraveSoftware/Brave-Browser"],
      darwin: [`${MAC}/BraveSoftware/Brave-Browser`],
      win32: [`${WIN_LOCAL}/BraveSoftware/Brave-Browser/User Data`],
    },
    keyring: "brave",
    keychain: ["Brave Safe Storage", "Brave"],
  },
  {
    kind: "chromium",
    browser: "Vivaldi",
    dirs: {
      linux: [".config/vivaldi"],
      darwin: [`${MAC}/Vivaldi`],
      win32: [`${WIN_LOCAL}/Vivaldi/User Data`],
    },
    keyring: "vivaldi",
    keychain: ["Vivaldi Safe Storage", "Vivaldi"],
  },
  {
    kind: "firefox",
    browser: "Firefox",
    dirs: {
      linux: [
        ".mozilla/firefox",
        "snap/firefox/common/.mozilla/firefox",
        ".var/app/org.mozilla.firefox/.mozilla/firefox",
      ],
      darwin: [`${MAC}/Firefox/Profiles`, `${MAC}/Firefox`],
      win32: ["AppData/Roaming/Mozilla/Firefox/Profiles", "AppData/Roaming/Mozilla/Firefox"],
    },
  },
];

/** A profile found on disk; `id` is what the renderer sends back. */
export interface FoundProfile extends BrowserProfile {
  readonly family: Family;
  readonly cookiesPath: string;
}

/** The profiles of the browsers installed for the user, those that hold cookies. */
export function findBrowserProfiles(
  home: string,
  platform: NodeJS.Platform = process.platform,
): FoundProfile[] {
  const found: FoundProfile[] = [];
  for (const family of FAMILIES) {
    for (const dir of family.dirs[platform] ?? []) {
      const root = path.join(home, dir);
      if (!existsSync(root)) continue;
      const profiles =
        family.kind === "chromium" ? chromiumProfiles(root) : firefoxProfiles(root, found);
      for (const { name, cookiesPath } of profiles) {
        const unsupported =
          family.kind === "chromium" && platform === "win32"
            ? "windows"
            : family.kind === "chromium" && platform !== "linux" && platform !== "darwin"
              ? "unsupported"
              : undefined;
        found.push({
          id: createHash("sha256").update(cookiesPath).digest("hex").slice(0, 16),
          browser: family.browser,
          name,
          family,
          cookiesPath,
          ...(unsupported ? { unsupported } : {}),
        });
      }
    }
  }
  return found;
}

function chromiumProfiles(root: string): { name: string; cookiesPath: string }[] {
  const names = chromiumProfileNames(root);
  const profiles: { name: string; cookiesPath: string }[] = [];
  for (const entry of safeReaddir(root)) {
    if (entry !== "Default" && !/^Profile \d+$/.test(entry)) continue;
    const cookiesPath = [
      path.join(root, entry, "Network", "Cookies"),
      path.join(root, entry, "Cookies"),
    ].find((candidate) => existsSync(candidate));
    if (cookiesPath) profiles.push({ name: names[entry] ?? entry, cookiesPath });
  }
  return profiles;
}

function chromiumProfileNames(root: string): Record<string, string> {
  try {
    const state = JSON.parse(readFileSync(path.join(root, "Local State"), "utf8")) as {
      profile?: { info_cache?: Record<string, { name?: unknown }> };
    };
    const names: Record<string, string> = {};
    for (const [dir, info] of Object.entries(state.profile?.info_cache ?? {})) {
      if (typeof info.name === "string" && info.name.trim()) names[dir] = info.name.trim();
    }
    return names;
  } catch {
    return {};
  }
}

function firefoxProfiles(
  root: string,
  already: readonly FoundProfile[],
): { name: string; cookiesPath: string }[] {
  const seen = new Set(already.map((profile) => profile.cookiesPath));
  const profiles: { name: string; cookiesPath: string }[] = [];
  for (const entry of safeReaddir(root)) {
    const cookiesPath = path.join(root, entry, "cookies.sqlite");
    if (seen.has(cookiesPath) || !existsSync(cookiesPath)) continue;
    // "abcd1234.default-release" → "default-release".
    profiles.push({ name: entry.replace(/^[a-z0-9]{8}\./, ""), cookiesPath });
  }
  return profiles;
}

function safeReaddir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** The site a cookie belongs to: "intranet.agence.fr" → "agence.fr", "x.gouv.fr" → "x.gouv.fr". */
export function siteOf(host: string): string {
  const bare = host.replace(/^\./, "").toLowerCase();
  if (/^[\d.]+$/.test(bare) || bare.includes(":") || !bare.includes(".")) return bare;
  const labels = bare.split(".");
  const tld = labels.at(-1) ?? "";
  const second = labels.at(-2) ?? "";
  const keep =
    tld.length === 2 && /^(co|com|org|net|gouv|gov|ac|edu|asso|nom)$/.test(second) ? 3 : 2;
  return labels.slice(-keep).join(".");
}

/** Whether a cookie set for `host` belongs to one of the chosen sites. */
export function hostInSites(host: string, sites: ReadonlySet<string>): boolean {
  return sites.has(siteOf(host));
}

/** Sites of a profile, with their cookie counts: what the user chooses from. */
export function listProfileSites(profile: FoundProfile, scratch: string): BrowserSite[] {
  const rows = withCopy(profile, scratch, (db) =>
    profile.family.kind === "chromium"
      ? db.prepare("SELECT host_key AS host FROM cookies").all()
      : db.prepare("SELECT host FROM moz_cookies").all(),
  );
  const counts = new Map<string, number>();
  for (const row of rows) {
    const host = typeof row.host === "string" ? row.host : "";
    if (!host) continue;
    const site = siteOf(host);
    counts.set(site, (counts.get(site) ?? 0) + 1);
  }
  return [...counts]
    .map(([domain, cookies]) => ({ domain, cookies }))
    .sort((a, b) => a.domain.localeCompare(b.domain));
}

/** The cookies of the chosen sites, decrypted, ready for the built-in browser's session. */
export async function readProfileCookies(
  profile: FoundProfile,
  sites: ReadonlySet<string>,
  scratch: string,
  keys: ChromiumKeySource = systemChromiumKeys,
): Promise<ImportedCookie[]> {
  if (profile.unsupported) throw new BrowserImportError("unsupported");
  const family = profile.family;
  if (family.kind === "firefox") {
    const rows = withCopy(profile, scratch, (db) =>
      db
        .prepare(
          "SELECT host, name, value, path, expiry, isSecure, isHttpOnly, sameSite FROM moz_cookies",
        )
        .all(),
    );
    return rows
      .filter((row) => hostInSites(String(row.host), sites))
      .map((row) =>
        cookie({
          host: String(row.host),
          name: String(row.name),
          value: String(row.value),
          path: String(row.path || "/"),
          secure: Number(row.isSecure) === 1,
          httpOnly: Number(row.isHttpOnly) === 1,
          // Seconds, or milliseconds in recent Firefox versions.
          expires: Number(row.expiry) > 1e11 ? Number(row.expiry) / 1000 : Number(row.expiry),
          sameSite: (["no_restriction", "lax", "strict"] as const)[Number(row.sameSite)],
        }),
      );
  }
  const { rows, version } = withCopy(profile, scratch, (db) => ({
    rows: db
      .prepare(
        // expires_utc counts microseconds since 1601: too large for a JavaScript number.
        "SELECT host_key, name, value, encrypted_value, path, expires_utc / 1000000 AS expires_s, is_secure, is_httponly, samesite FROM cookies",
      )
      .all(),
    version: metaVersion(db),
  }));
  const chosen = rows.filter((row) => hostInSites(String(row.host_key), sites));
  const needsKeyring = chosen.some((row) => prefixOf(row.encrypted_value) === "v11");
  const v11 = needsKeyring || process.platform === "darwin" ? await keys(family) : undefined;
  const cookies: ImportedCookie[] = [];
  for (const row of chosen) {
    const host = String(row.host_key);
    const value =
      typeof row.value === "string" && row.value !== ""
        ? row.value
        : decryptChromium(asBytes(row.encrypted_value), host, version, v11);
    if (value === undefined) continue;
    const expiresSeconds = Number(row.expires_s);
    cookies.push(
      cookie({
        host,
        name: String(row.name),
        value,
        path: String(row.path || "/"),
        secure: Number(row.is_secure) === 1,
        httpOnly: Number(row.is_httponly) === 1,
        // Seconds since 1601-01-01.
        expires: expiresSeconds > 0 ? expiresSeconds - 11_644_473_600 : 0,
        sameSite: (["no_restriction", "lax", "strict"] as const)[Number(row.samesite)],
      }),
    );
  }
  return cookies;
}

/** The keyring password a Chromium browser encrypts its cookies with (Linux "v11", macOS). */
export type ChromiumKeySource = (family: ChromiumFamily) => Promise<string | undefined>;

const systemChromiumKeys: ChromiumKeySource = (family) => {
  if (process.platform === "darwin") {
    const [service, account] = family.keychain;
    return run("security", ["find-generic-password", "-w", "-s", service, "-a", account]);
  }
  return run("secret-tool", ["lookup", "application", family.keyring]);
};

function run(command: string, args: readonly string[]): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 30_000, windowsHide: true }, (error, stdout) => {
      const value = String(stdout).trim();
      resolve(error || !value ? undefined : value);
    });
  });
}

function decryptChromium(
  encrypted: Uint8Array,
  host: string,
  version: number,
  keyringPassword: string | undefined,
): string | undefined {
  if (encrypted.length === 0) return "";
  const prefix = prefixOf(encrypted);
  if (prefix !== "v10" && prefix !== "v11") return undefined;
  const mac = process.platform === "darwin";
  const password = prefix === "v11" || mac ? keyringPassword : "peanuts";
  if (password === undefined) {
    throw new BrowserImportError("keyring");
  }
  const key = pbkdf2Sync(password, "saltysalt", mac ? 1003 : 1, 16, "sha1");
  try {
    const decipher = createDecipheriv("aes-128-cbc", key, Buffer.alloc(16, " "));
    let plain = Buffer.concat([decipher.update(encrypted.subarray(3)), decipher.final()]);
    // Since database version 24, the value starts with the SHA-256 of its host.
    if (version >= 24 && plain.length >= 32) {
      const digest = createHash("sha256").update(host).digest();
      if (plain.subarray(0, 32).equals(digest)) plain = plain.subarray(32);
    }
    return plain.toString("utf8");
  } catch {
    return undefined;
  }
}

function prefixOf(value: unknown): string {
  return Buffer.from(asBytes(value).subarray(0, 3)).toString("latin1");
}

function asBytes(value: unknown): Uint8Array {
  return value instanceof Uint8Array ? value : new Uint8Array();
}

function metaVersion(db: DatabaseSync): number {
  try {
    const row = db.prepare("SELECT value FROM meta WHERE key = 'version'").get();
    return Number(row?.value ?? 0);
  } catch {
    return 0;
  }
}

function cookie(raw: {
  host: string;
  name: string;
  value: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  expires: number;
  sameSite: ImportedCookie["sameSite"] | undefined;
}): ImportedCookie {
  const domainCookie = raw.host.startsWith(".");
  const host = raw.host.replace(/^\./, "");
  return {
    url: `${raw.secure ? "https" : "http"}://${host}${raw.path.startsWith("/") ? raw.path : "/"}`,
    name: raw.name,
    value: raw.value,
    ...(domainCookie ? { domain: raw.host } : {}),
    path: raw.path,
    secure: raw.secure,
    httpOnly: raw.httpOnly,
    // A cookie with no end date lasts as long as the browser: it stays one.
    ...(raw.expires > 0 ? { expirationDate: Math.floor(raw.expires) } : {}),
    sameSite: raw.sameSite ?? "unspecified",
  };
}

/** Opens a copy of the profile's database, so a running browser keeps its lock. */
function withCopy<T>(profile: FoundProfile, scratch: string, read: (db: DatabaseSync) => T): T {
  mkdirSync(scratch, { recursive: true, mode: 0o700 });
  const copy = path.join(scratch, `${profile.id}-${process.pid}-${Date.now()}.sqlite`);
  try {
    copyFileSync(profile.cookiesPath, copy);
    for (const suffix of ["-wal", "-shm"]) {
      if (existsSync(profile.cookiesPath + suffix)) {
        copyFileSync(profile.cookiesPath + suffix, copy + suffix);
      }
    }
    // Our own copy: opened read-write so a pending journal (-wal) can be applied.
    const db = new DatabaseSync(copy);
    try {
      return read(db);
    } finally {
      db.close();
    }
  } catch (error) {
    if (error instanceof BrowserImportError) throw error;
    throw new BrowserImportError(
      "unreadable",
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    for (const suffix of ["", "-wal", "-shm"]) rmSync(copy + suffix, { force: true });
  }
}
