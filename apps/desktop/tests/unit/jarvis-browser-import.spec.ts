import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  findBrowserProfiles,
  hostInSites,
  listProfileSites,
  readProfileCookies,
  siteOf,
} from "../../electron/jarvis/browser-cookie-import";
import { writeChromeProfile, writeFirefoxProfile } from "../helpers/browser-profiles";

const future = Math.floor(Date.now() / 1000) + 86_400;

test("cookies are grouped by site", () => {
  expect(siteOf(".intranet.agence.fr")).toBe("agence.fr");
  expect(siteOf("www.impots.gouv.fr")).toBe("impots.gouv.fr");
  expect(siteOf("portal.example.co.uk")).toBe("example.co.uk");
  expect(siteOf("127.0.0.1")).toBe("127.0.0.1");
  expect(siteOf("localhost")).toBe("localhost");
  expect(hostInSites(".mail.agence.fr", new Set(["agence.fr"]))).toBe(true);
  expect(hostInSites("agence.fr.evil.com", new Set(["agence.fr"]))).toBe(false);
});

test("Chrome and Firefox profiles are found and their sites listed without values", () => {
  const home = mkdtempSync(join(tmpdir(), "jarvis-home-"));
  const scratch = join(home, "scratch");
  writeChromeProfile(home, [
    { host: ".agence.fr", name: "sid", value: "chrome-secret", expires: future },
    { host: "outil.agence.fr", name: "pref", value: "1" },
    { host: ".tiers.com", name: "track", value: "x" },
  ]);
  writeFirefoxProfile(home, [{ host: "127.0.0.1", name: "session", value: "fx-secret" }]);

  const profiles = findBrowserProfiles(home, "linux");
  expect(profiles.map((profile) => `${profile.browser}/${profile.name}`)).toEqual([
    "Chrome/Travail",
    "Firefox/default-release",
  ]);
  const chrome = profiles[0]!;
  const sites = listProfileSites(chrome, scratch);
  expect(sites).toEqual([
    { domain: "agence.fr", cookies: 2 },
    { domain: "tiers.com", cookies: 1 },
  ]);
  expect(JSON.stringify(sites)).not.toContain("chrome-secret");
  // The copy of the database is gone once read.
  expect(readdirSync(scratch)).toEqual([]);

  // Chromium browsers cannot be read on Windows (app-bound encryption); Firefox can.
  const windowsHome = mkdtempSync(join(tmpdir(), "jarvis-home-"));
  expect(findBrowserProfiles(windowsHome, "win32")).toEqual([]);
});

test("only the chosen sites are read, decrypted for Chrome", async () => {
  const home = mkdtempSync(join(tmpdir(), "jarvis-home-"));
  const scratch = join(home, "scratch");
  writeChromeProfile(home, [
    { host: ".agence.fr", name: "sid", value: "chrome-secret", expires: future, secure: true },
    { host: "outil.agence.fr", name: "pref", value: "1", httpOnly: true },
    { host: ".tiers.com", name: "track", value: "x" },
  ]);
  writeFirefoxProfile(home, [{ host: "127.0.0.1", name: "session", value: "fx-secret" }]);
  const [chrome, firefox] = findBrowserProfiles(home, "linux");

  const cookies = await readProfileCookies(chrome!, new Set(["agence.fr"]), scratch);
  expect(cookies).toEqual([
    {
      url: "https://agence.fr/",
      name: "sid",
      value: "chrome-secret",
      domain: ".agence.fr",
      path: "/",
      secure: true,
      httpOnly: false,
      expirationDate: future,
      sameSite: "lax",
    },
    {
      url: "http://outil.agence.fr/",
      name: "pref",
      value: "1",
      path: "/",
      secure: false,
      httpOnly: true,
      sameSite: "lax",
    },
  ]);

  const fromFirefox = await readProfileCookies(firefox!, new Set(["127.0.0.1"]), scratch);
  expect(fromFirefox.map((cookie) => [cookie.url, cookie.value])).toEqual([
    ["http://127.0.0.1/", "fx-secret"],
  ]);
});

test("Chrome's keyring key is asked only when needed, and its absence is explained", async () => {
  const home = mkdtempSync(join(tmpdir(), "jarvis-home-"));
  writeChromeProfile(home, [{ host: ".agence.fr", name: "sid", value: "v11-secret" }], {
    prefix: "v11",
    password: "keyring-password",
  });
  const [chrome] = findBrowserProfiles(home, "linux");
  const scratch = join(home, "scratch");

  const cookies = await readProfileCookies(
    chrome!,
    new Set(["agence.fr"]),
    scratch,
    async () => "keyring-password",
  );
  expect(cookies.map((cookie) => cookie.value)).toEqual(["v11-secret"]);

  await expect(
    readProfileCookies(chrome!, new Set(["agence.fr"]), scratch, async () => undefined),
  ).rejects.toThrow("browser-import:keyring");
});
