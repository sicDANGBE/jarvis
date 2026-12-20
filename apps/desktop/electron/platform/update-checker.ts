import { mainT } from "../i18n/main-messages";
import { app, net, Notification, shell } from "electron";
import { RELEASE_API_URL, RELEASES_PAGE_URL } from "./release-source";
import { compareSemver } from "./semver";

export { compareSemver };

// /releases/latest skips drafts and prereleases, so stable installs are only
// told about stable releases.
const RELEASES_URL = RELEASE_API_URL;
const RELEASES_PAGE = RELEASES_PAGE_URL;

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours
const INITIAL_DELAY_MS = 15_000; // 15 seconds after launch
const FETCH_TIMEOUT_MS = 10_000; // give up on a hung request

export type UpdateCheckResult =
  | { status: "up-to-date"; currentVersion: string; latestVersion: string }
  | {
      status: "update-available";
      currentVersion: string;
      latestVersion: string;
      releaseUrl: string;
    }
  | { status: "error"; message: string };

export type GitHubRelease = {
  tag_name?: string;
  html_url?: string;
};

export function openReleasesPage(releaseUrl = RELEASES_PAGE): Promise<void> {
  return shell.openExternal(releaseUrl);
}

export function showUpdateNotification(
  currentVersion: string,
  latestVersion: string,
  releaseUrl: string,
): void {
  if (!Notification.isSupported()) {
    return;
  }
  const notification = new Notification({
    title: mainT("update.notification.title"),
    body: mainT("update.notification.body", { latest: latestVersion, current: currentVersion }),
  });
  notification.on("click", () => {
    void openReleasesPage(releaseUrl).catch((error: unknown) => {
      console.error("[update-checker] openReleasesPage failed", error);
    });
  });
  notification.show();
}

/**
 * Pure update check — performs the network request and version comparison but
 * never shows UI. Callers decide how to surface the result (auto path shows a
 * deduped notification, the manual menu path shows a dialog).
 */
/** Network-gateway check run before the request (see electron/jarvis/network-gateway.ts). */
export type UpdateNetworkGuard = (
  url: string,
) => Promise<{ readonly allowed: boolean; readonly reason: string }>;

export async function checkForUpdate(guard?: UpdateNetworkGuard): Promise<UpdateCheckResult> {
  if (guard) {
    const decision = await guard(RELEASES_URL);
    if (!decision.allowed) {
      return {
        status: "error",
        message: `Accès réseau bloqué vers ${new URL(RELEASES_URL).hostname} : ${decision.reason}.`,
      };
    }
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let res: Response;
  try {
    res = await net.fetch(RELEASES_URL, {
      headers: { Accept: "application/vnd.github.v3+json" },
      signal: controller.signal,
    });
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "The update check timed out."
        : error instanceof Error
          ? error.message
          : "The update check could not reach GitHub.";
    return { status: "error", message };
  } finally {
    clearTimeout(timeout);
  }

  if (res.status === 404) {
    return { status: "error", message: "No stable Jarvis release has been published yet." };
  }
  if (!res.ok) {
    return {
      status: "error",
      message: `GitHub Releases returned ${res.status}.`,
    };
  }

  let release: GitHubRelease;
  try {
    release = (await res.json()) as GitHubRelease;
  } catch {
    return { status: "error", message: "GitHub Releases returned an unreadable response." };
  }

  if (!release?.tag_name) {
    return {
      status: "error",
      message: "GitHub Releases did not return any published versions.",
    };
  }

  const latest = release.tag_name.replace(/^v/, "");
  const current = app.getVersion();

  // Only an actually newer published version counts as an update — a proper
  // semver compare avoids misfiring on prereleases or newer-local dev builds.
  if (compareSemver(latest, current) > 0) {
    return {
      status: "update-available",
      currentVersion: current,
      latestVersion: latest,
      releaseUrl: releaseUrlFor(release),
    };
  }

  return {
    status: "up-to-date",
    currentVersion: current,
    latestVersion: latest,
  };
}

export interface UpdateCheckerOptions {
  /** False when the network policy would block the update source: no attempt is made at all. */
  readonly shouldRun: () => boolean;
  readonly guard: UpdateNetworkGuard;
}

export function initUpdateChecker(options: UpdateCheckerOptions): () => void {
  // Dedupe notifications per version so a still-unactioned update doesn't
  // re-notify on every 4-hour poll.
  let lastNotifiedVersion: string | undefined;
  const runAutoCheck = async () => {
    if (!options.shouldRun()) return;
    const result = await checkForUpdate(options.guard);
    if (result.status === "error") {
      console.warn("Update check failed:", result.message);
      return;
    }
    if (result.status === "update-available" && result.latestVersion !== lastNotifiedVersion) {
      lastNotifiedVersion = result.latestVersion;
      showUpdateNotification(result.currentVersion, result.latestVersion, result.releaseUrl);
    }
  };

  const timeout = setTimeout(
    () =>
      void runAutoCheck().catch((error: unknown) => {
        console.error("[update-checker] runAutoCheck failed", error);
      }),
    INITIAL_DELAY_MS,
  );
  const interval = setInterval(
    () =>
      void runAutoCheck().catch((error: unknown) => {
        console.error("[update-checker] runAutoCheck failed", error);
      }),
    CHECK_INTERVAL_MS,
  );

  return () => {
    clearTimeout(timeout);
    clearInterval(interval);
  };
}

export function releaseUrlFor(release: GitHubRelease): string {
  const tag = release.tag_name;
  if (!tag) {
    return RELEASES_PAGE;
  }

  const canonicalUrl = `${RELEASES_PAGE}/tag/${encodeURIComponent(tag)}`;
  if (!release.html_url) {
    return canonicalUrl;
  }

  try {
    const candidate = new URL(release.html_url);
    const canonical = new URL(canonicalUrl);
    if (
      candidate.protocol === canonical.protocol &&
      candidate.host === canonical.host &&
      candidate.pathname === canonical.pathname &&
      candidate.username === "" &&
      candidate.password === "" &&
      candidate.search === "" &&
      candidate.hash === ""
    ) {
      return candidate.toString();
    }
  } catch {
    // Fall through to the repository's canonical URL for this exact tag.
  }
  return canonicalUrl;
}
