/**
 * The built-in browser's sign-ins (issue #80): the sites it is signed in to, those imported from
 * the user's own browser, and their revocation. Only the user drives this screen, through the
 * settings; the agent has no tool here and never sees a cookie.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

import type {
  BrowserConnection,
  BrowserImportResult,
  BrowserProfile,
  BrowserSite,
} from "../../contracts/browser";
import {
  BrowserImportError,
  findBrowserProfiles,
  listProfileSites,
  readProfileCookies,
  siteOf,
  type ChromiumKeySource,
  type FoundProfile,
} from "./browser-cookie-import";

const SESSION_COOKIE_DAYS = 7;

interface ImportRecord {
  readonly from: string;
  readonly at: string;
}

export interface BrowserConnectionsDeps {
  readonly session: () => Electron.Session;
  /** Where the imports are remembered: sites, origins and dates, never a cookie. */
  readonly registryPath: string;
  /** A private folder for the copies of the browsers' databases, emptied after each read. */
  readonly scratch: string;
  readonly home: string;
  readonly keys?: ChromiumKeySource;
  readonly onChange: (detail: string) => void;
}

export class BrowserConnections {
  private profilesById = new Map<string, FoundProfile>();

  constructor(private readonly deps: BrowserConnectionsDeps) {}

  profiles(): BrowserProfile[] {
    const found = findBrowserProfiles(this.deps.home);
    this.profilesById = new Map(found.map((profile) => [profile.id, profile]));
    return found.map(({ id, browser, name, unsupported }) => ({
      id,
      browser,
      name,
      ...(unsupported ? { unsupported } : {}),
    }));
  }

  profileSites(id: string): BrowserSite[] {
    return listProfileSites(this.profile(id), this.deps.scratch);
  }

  async import(id: string, domains: readonly string[]): Promise<BrowserImportResult> {
    const profile = this.profile(id);
    const sites = new Set(domains.map((domain) => domain.toLowerCase()));
    if (sites.size === 0) throw new BrowserImportError("no-site");
    const cookies = await readProfileCookies(profile, sites, this.deps.scratch, this.deps.keys);
    const cookieStore = this.deps.session().cookies;
    const imported = new Set<string>();
    let count = 0;
    // A cookie that lasts as long as the user's browser would be lost when Jarvis restarts: it is
    // kept SESSION_COOKIE_DAYS at most (revocable in the settings).
    const sessionEnd = Math.floor(Date.now() / 1000) + SESSION_COOKIE_DAYS * 86_400;
    for (const cookie of cookies) {
      try {
        await cookieStore.set({ expirationDate: sessionEnd, ...cookie });
        imported.add(siteOf(cookie.domain ?? new URL(cookie.url).hostname));
        count += 1;
      } catch {
        // A cookie the browser refuses (expired, malformed) is left out; the others still count.
      }
    }
    await cookieStore.flushStore();
    const from = `${profile.browser} — ${profile.name}`;
    const at = new Date().toISOString();
    const registry = this.readRegistry();
    for (const site of imported) registry[site] = { from, at };
    this.writeRegistry(registry);
    const result = { domains: [...imported].sort(), cookies: count };
    if (count > 0) {
      this.deps.onChange(`imported ${count} cookies from ${from}: ${result.domains.join(", ")}`);
    }
    return result;
  }

  /** The sites the built-in browser is signed in to (it holds cookies for them). */
  async list(): Promise<BrowserConnection[]> {
    const cookies = await this.deps.session().cookies.get({});
    const counts = new Map<string, number>();
    for (const cookie of cookies) {
      const site = siteOf(cookie.domain ?? "");
      if (site) counts.set(site, (counts.get(site) ?? 0) + 1);
    }
    const registry = this.readRegistry();
    return [...counts]
      .map(([domain, count]) => {
        const record = registry[domain];
        return {
          domain,
          cookies: count,
          ...(record ? { importedFrom: record.from, importedAt: record.at } : {}),
        };
      })
      .sort((a, b) => a.domain.localeCompare(b.domain));
  }

  /** Signs the built-in browser out of one site, or of every site. */
  async revoke(domain: string | null): Promise<void> {
    const browserSession = this.deps.session();
    if (domain === null) {
      await browserSession.clearStorageData();
      this.writeRegistry({});
      this.deps.onChange("revoked every site");
      return;
    }
    const site = domain.toLowerCase();
    const cookies = await browserSession.cookies.get({});
    for (const cookie of cookies) {
      if (siteOf(cookie.domain ?? "") !== site) continue;
      const host = (cookie.domain ?? "").replace(/^\./, "");
      const url = `${cookie.secure ? "https" : "http"}://${host}${cookie.path ?? "/"}`;
      await browserSession.cookies.remove(url, cookie.name).catch(() => undefined);
    }
    await browserSession.cookies.flushStore();
    const registry = this.readRegistry();
    delete registry[site];
    this.writeRegistry(registry);
    this.deps.onChange(`revoked ${site}`);
  }

  private profile(id: string): FoundProfile {
    if (this.profilesById.size === 0) this.profiles();
    const profile = this.profilesById.get(id);
    if (!profile) throw new BrowserImportError("profile-gone");
    return profile;
  }

  private readRegistry(): Record<string, ImportRecord> {
    if (!existsSync(this.deps.registryPath)) return {};
    try {
      const parsed = JSON.parse(readFileSync(this.deps.registryPath, "utf8")) as unknown;
      const registry: Record<string, ImportRecord> = {};
      if (parsed && typeof parsed === "object") {
        for (const [site, record] of Object.entries(parsed as Record<string, unknown>)) {
          const value = record as Partial<ImportRecord> | null;
          if (typeof value?.from === "string" && typeof value.at === "string") {
            registry[site] = { from: value.from, at: value.at };
          }
        }
      }
      return registry;
    } catch {
      return {};
    }
  }

  private writeRegistry(registry: Record<string, ImportRecord>): void {
    const temporary = `${this.deps.registryPath}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, this.deps.registryPath);
  }
}
