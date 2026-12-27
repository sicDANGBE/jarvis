/**
 * Mise à jour depuis l'application (issue #35, décision D7).
 *
 * Jarvis cherche lui-même une nouvelle version du canal installé (`stable` ou `nightly`) :
 * - sur Internet (releases GitHub), quand la passerelle réseau autorise GitHub ;
 * - sinon, ou si GitHub ne répond pas, sur le serveur de mise à jour de l'agence s'il est configuré.
 *
 * Chaque source publie un manifeste `jarvis-update.json` signé en Ed25519 (`{ payload, signature }`,
 * comme la configuration de l'agence) : version, marqueur `forced`, notes, et pour chaque plateforme
 * le nom, la taille et l'empreinte SHA-256 du fichier. Rien n'est exécuté avant que la signature,
 * la taille et l'empreinte soient vérifiées ; en cas de doute, la version installée reste en place.
 */
import { createHash, createPublicKey, verify } from "node:crypto";
import { execFile } from "node:child_process";
import { chmod, mkdir, open, readFile, rename, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";

import { compareSemver } from "./semver";
import { RELEASE_REPOSITORY } from "./release-source";

const execFileAsync = promisify(execFile);

/**
 * Suppression avec le vrai système de fichiers. Dans Electron, `node:fs` présente `app.asar` comme
 * un dossier : une suppression récursive d'une version de Jarvis ne l'efface pas et échoue avec
 * ENOTEMPTY sur `resources`. `original-fs` n'existe que dans Electron (les tests tournent sous Node).
 */
const { rm } = (
  createRequire(__filename)(
    process.versions.electron ? "original-fs" : "node:fs",
  ) as typeof import("node:fs")
).promises;

/** Clé publique des mises à jour ; la clé privée est un secret de la CI, jamais dans le dépôt. */
export const UPDATE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAcjVIMsp8zY1T6XUAZEsc1KJYrsEBaHdzw3Qp1Kb709w=
-----END PUBLIC KEY-----
`;

export const UPDATE_MANIFEST_FILE = "jarvis-update.json";
/** Fichier facultatif du serveur de l'agence : versions à installer sans demander. */
export const UPDATE_POLICY_FILE = "jarvis-update-policy.json";
const MAX_FILE_SIZE = 1024 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 256 * 1024;

export type UpdateChannel = "stable" | "nightly";
export type UpdatePlatform = "linux-x64";

export interface UpdateFile {
  readonly name: string;
  readonly sha256: string;
  readonly size: number;
}

export interface UpdateManifest {
  readonly schema: 2;
  readonly product: "jarvis";
  readonly channel: UpdateChannel;
  readonly version: string;
  readonly publishedAt: string;
  readonly forced: boolean;
  readonly notes: string;
  readonly files: Partial<Record<UpdatePlatform, UpdateFile>>;
}

export class UpdateError extends Error {}

function fail(message: string): never {
  throw new UpdateError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** `1.2.0-nightly.40` suit le canal nightly ; une version sans suffixe, le canal stable. */
export function channelOf(version: string): UpdateChannel {
  return /-nightly\.\d+$/.test(version) ? "nightly" : "stable";
}

export function updatePlatform(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): UpdatePlatform | undefined {
  return platform === "linux" && arch === "x64" ? "linux-x64" : undefined;
}

const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-nightly\.\d+)?$/;

export function parseUpdateManifest(raw: unknown): UpdateManifest {
  if (!isRecord(raw)) fail("manifeste : objet attendu");
  if (raw.schema !== 2) fail(`manifeste : schéma ${String(raw.schema)} non supporté`);
  if (raw.product !== "jarvis") fail("manifeste : produit inattendu");
  if (raw.channel !== "stable" && raw.channel !== "nightly") fail("manifeste : canal inconnu");
  if (typeof raw.version !== "string" || !VERSION_PATTERN.test(raw.version)) {
    fail("manifeste : version invalide");
  }
  if (channelOf(raw.version) !== raw.channel) fail("manifeste : version hors de son canal");
  if (typeof raw.publishedAt !== "string" || Number.isNaN(Date.parse(raw.publishedAt))) {
    fail("manifeste : date de publication invalide");
  }
  const notes = raw.notes ?? "";
  if (typeof notes !== "string" || notes.length > 20_000) fail("manifeste : notes invalides");
  if (!isRecord(raw.files)) fail("manifeste : fichiers absents");
  const files: Partial<Record<UpdatePlatform, UpdateFile>> = {};
  for (const [platform, entry] of Object.entries(raw.files)) {
    if (platform !== "linux-x64") continue; // autres plateformes : ignorées par cette version
    if (!isRecord(entry)) fail(`manifeste : fichier ${platform} invalide`);
    const { name, sha256, size } = entry;
    if (typeof name !== "string" || !/^[A-Za-z0-9._-]{1,200}$/.test(name) || name.startsWith(".")) {
      fail(`manifeste : nom de fichier ${platform} invalide`);
    }
    if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256)) {
      fail(`manifeste : empreinte ${platform} invalide`);
    }
    if (
      typeof size !== "number" ||
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      size > MAX_FILE_SIZE
    ) {
      fail(`manifeste : taille ${platform} invalide`);
    }
    files[platform] = { name, sha256, size };
  }
  return {
    schema: 2,
    product: "jarvis",
    channel: raw.channel,
    version: raw.version,
    publishedAt: raw.publishedAt,
    forced: raw.forced === true,
    notes,
    files,
  };
}

/** Vérifie la signature Ed25519 de l'enveloppe, puis valide le manifeste. */
export function openSignedManifest(
  envelope: unknown,
  publicKeys: readonly string[],
): UpdateManifest {
  if (
    !isRecord(envelope) ||
    typeof envelope.payload !== "string" ||
    typeof envelope.signature !== "string"
  ) {
    fail("manifeste : enveloppe signée attendue { payload, signature }");
  }
  const payload = Buffer.from(envelope.payload, "base64");
  const signature = Buffer.from(envelope.signature, "base64");
  const trusted = publicKeys.some((pem) => {
    try {
      const key = createPublicKey(pem);
      return key.asymmetricKeyType === "ed25519" && verify(null, payload, key, signature);
    } catch {
      return false;
    }
  });
  if (!trusted) fail("manifeste : signature incorrecte");
  let json: unknown;
  try {
    json = JSON.parse(payload.toString("utf8"));
  } catch {
    fail("manifeste : contenu illisible");
  }
  return parseUpdateManifest(json);
}

export interface UpdateSource {
  readonly kind: "github" | "server";
  /** Adresse du dossier qui contient le manifeste et les fichiers, terminée par `/`. */
  readonly base: string;
}

/** Adresse du serveur de l'agence : http(s), sans identifiants ni paramètres. */
export function parseUpdateServer(value: unknown): string {
  if (typeof value !== "string") fail("updates.server doit être une adresse");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    fail("updates.server : adresse invalide");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    fail("updates.server doit être une URL http(s)");
  }
  if (url.username || url.password || url.search || url.hash) {
    fail("updates.server : ni identifiants, ni paramètres, ni ancre");
  }
  return url.toString().replace(/\/+$/, "");
}

/**
 * Sources dans l'ordre : Internet (GitHub) si la passerelle l'autorise, puis le serveur de
 * l'agence s'il est configuré. Le canal choisit le dossier : `latest` (stable) ou `nightly`.
 */
export function updateSources(options: {
  readonly channel: UpdateChannel;
  readonly internet: boolean;
  readonly server?: string;
}): UpdateSource[] {
  const sources: UpdateSource[] = [];
  if (options.internet) {
    const folder = options.channel === "nightly" ? "download/nightly" : "latest/download";
    sources.push({
      kind: "github",
      base: `https://github.com/${RELEASE_REPOSITORY}/releases/${folder}/`,
    });
  }
  if (options.server) {
    sources.push({
      kind: "server",
      base: `${options.server.replace(/\/+$/, "")}/${options.channel}/`,
    });
  }
  return sources;
}

/** Hôtes que doit autoriser la passerelle pour joindre GitHub (le téléchargement est redirigé). */
export const GITHUB_UPDATE_HOSTS = [
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
] as const;

export interface UpdateOffer {
  readonly currentVersion: string;
  readonly version: string;
  readonly channel: UpdateChannel;
  readonly forced: boolean;
  readonly notes: string;
  readonly file: UpdateFile;
  readonly source: UpdateSource;
}

export type UpdateCheck =
  | { readonly status: "no-source" }
  | { readonly status: "up-to-date"; readonly version: string; readonly source: UpdateSource }
  | { readonly status: "available"; readonly offer: UpdateOffer }
  | { readonly status: "error"; readonly message: string };

export interface UpdateNetwork {
  /** Contrôle et signale l'accès avant chaque appel (passerelle réseau). */
  readonly guard: (url: string) => Promise<{ readonly allowed: boolean; readonly reason: string }>;
  /** Corps de la réponse en texte ; undefined pour une réponse 404. */
  readonly fetchText: (url: string, maxBytes: number) => Promise<string | undefined>;
  readonly fetchStream: (url: string) => Promise<AsyncIterable<Uint8Array>>;
}

async function guarded(network: UpdateNetwork, url: string): Promise<void> {
  const decision = await network.guard(url);
  if (!decision.allowed) {
    fail(`accès réseau bloqué vers ${new URL(url).hostname} : ${decision.reason}`);
  }
}

/** Versions qu'un serveur d'agence impose (`{ "forced": ["1.2.3"] }`), sans signature : il ne peut
 * qu'accélérer l'installation d'une version signée et plus récente. */
async function forcedByServer(network: UpdateNetwork, source: UpdateSource): Promise<string[]> {
  if (source.kind !== "server") return [];
  const url = source.base + UPDATE_POLICY_FILE;
  try {
    await guarded(network, url);
    const text = await network.fetchText(url, 64 * 1024);
    if (text === undefined) return [];
    const policy: unknown = JSON.parse(text);
    if (!isRecord(policy) || !Array.isArray(policy.forced)) return [];
    return policy.forced.filter((entry): entry is string => typeof entry === "string");
  } catch {
    return [];
  }
}

/** Cherche une version plus récente du canal, source après source. */
export async function findUpdate(options: {
  readonly currentVersion: string;
  readonly channel: UpdateChannel;
  readonly platform: UpdatePlatform;
  readonly sources: readonly UpdateSource[];
  readonly publicKeys: readonly string[];
  readonly network: UpdateNetwork;
}): Promise<UpdateCheck> {
  if (options.sources.length === 0) return { status: "no-source" };
  const errors: string[] = [];
  for (const source of options.sources) {
    try {
      const url = source.base + UPDATE_MANIFEST_FILE;
      await guarded(options.network, url);
      const text = await options.network.fetchText(url, MAX_MANIFEST_BYTES);
      if (text === undefined) fail(`aucun manifeste de mise à jour publié (${url})`);
      let envelope: unknown;
      try {
        envelope = JSON.parse(text);
      } catch {
        fail("manifeste : JSON illisible");
      }
      const manifest = openSignedManifest(envelope, options.publicKeys);
      if (manifest.channel !== options.channel) fail("manifeste d'un autre canal");
      if (compareSemver(manifest.version, options.currentVersion) <= 0) {
        return { status: "up-to-date", version: manifest.version, source };
      }
      const file = manifest.files[options.platform];
      if (!file) fail(`la version ${manifest.version} n'est pas publiée pour ce poste`);
      const forced =
        manifest.forced ||
        (await forcedByServer(options.network, source)).includes(manifest.version);
      return {
        status: "available",
        offer: {
          currentVersion: options.currentVersion,
          version: manifest.version,
          channel: manifest.channel,
          forced,
          notes: manifest.notes,
          file,
          source,
        },
      };
    } catch (error) {
      errors.push(
        `${source.kind === "github" ? "GitHub" : "serveur de l'agence"} : ${(error as Error).message}`,
      );
    }
  }
  return { status: "error", message: errors.join(" ; ") };
}

/**
 * Télécharge le fichier de l'offre dans `directory`, en vérifiant au fil de l'eau la taille annoncée
 * puis l'empreinte SHA-256. Un fichier refusé est supprimé ; rien n'est exécuté ici.
 */
export async function downloadUpdate(
  offer: UpdateOffer,
  directory: string,
  network: UpdateNetwork,
  onProgress: (fraction: number) => void = () => {},
): Promise<string> {
  const url = offer.source.base + offer.file.name;
  await guarded(network, url);
  await mkdir(directory, { recursive: true });
  const target = path.join(directory, offer.file.name);
  const partial = `${target}.part`;
  await rm(partial, { force: true });
  const output = await open(partial, "wx", 0o600);
  const hash = createHash("sha256");
  let size = 0;
  try {
    for await (const chunk of await network.fetchStream(url)) {
      size += chunk.byteLength;
      if (size > offer.file.size) fail("le fichier dépasse la taille annoncée");
      hash.update(chunk);
      await output.write(chunk);
      onProgress(size / offer.file.size);
    }
  } catch (error) {
    await output.close().catch(() => {});
    await rm(partial, { force: true });
    throw error;
  }
  await output.close();
  if (size !== offer.file.size || hash.digest("hex") !== offer.file.sha256) {
    await rm(partial, { force: true });
    fail("empreinte ou taille incorrecte : la version installée n'a pas été modifiée");
  }
  await rename(partial, target);
  return target;
}

/**
 * Où Jarvis est installé :
 * - `extracted` : AppImage extraite par `scripts/install.sh` dans `~/.local/share/jarvis/app` ;
 * - `appimage` : AppImage lancée telle quelle (`$APPIMAGE`) ;
 * - `manual` : autre cas (développement, paquet système, autre plateforme) : page de la release.
 */
export type InstallTarget =
  | { readonly kind: "extracted"; readonly root: string }
  | { readonly kind: "appimage"; readonly file: string }
  | { readonly kind: "manual" };

export async function detectInstallTarget(options: {
  readonly platform: NodeJS.Platform;
  readonly packaged: boolean;
  readonly execPath: string;
  readonly appImage: string | undefined;
}): Promise<InstallTarget> {
  if (options.platform !== "linux") return { kind: "manual" };
  const appDir = path.dirname(options.execPath);
  if (path.basename(appDir) === "app") {
    const root = path.dirname(appDir);
    if (await exists(path.join(root, "version"))) return { kind: "extracted", root };
  }
  if (options.packaged && options.appImage && path.isAbsolute(options.appImage)) {
    return { kind: "appimage", file: options.appImage };
  }
  return { kind: "manual" };
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

/** Version téléchargée, vérifiée et prête à remplacer la version installée. */
export interface StagedUpdate {
  readonly target: Exclude<InstallTarget, { kind: "manual" }>;
  readonly version: string;
  /** Dossier de travail, supprimé une fois l'installation faite. */
  readonly workDir: string;
  /** `extracted` : dossier extrait ; `appimage` : nouvelle AppImage. */
  readonly staged: string;
}

/** Dossier de travail d'une mise à jour, à côté de la version installée (même système de fichiers). */
export function updateWorkDir(
  target: Exclude<InstallTarget, { kind: "manual" }>,
  version: string,
): string {
  return target.kind === "extracted"
    ? path.join(target.root, `.update-${version}`)
    : path.join(path.dirname(target.file), `.jarvis-update-${version}`);
}

/** Prépare l'installation d'un fichier vérifié : extraction (install.sh) ou AppImage exécutable. */
export async function stageUpdate(
  target: Exclude<InstallTarget, { kind: "manual" }>,
  version: string,
  downloaded: string,
): Promise<StagedUpdate> {
  const workDir = path.dirname(downloaded);
  await chmod(downloaded, 0o755);
  if (target.kind === "appimage") {
    return { target, version, workDir, staged: downloaded };
  }
  await rm(path.join(workDir, "squashfs-root"), { recursive: true, force: true });
  // Le runtime de l'AppImage s'extrait lui-même, sans FUSE ni droits (comme install.sh).
  await execFileAsync(downloaded, ["--appimage-extract"], {
    cwd: workDir,
    timeout: 300_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const staged = path.join(workDir, "squashfs-root");
  const appRun = await stat(path.join(staged, "AppRun")).catch(() => undefined);
  if (!appRun?.isFile() || (appRun.mode & 0o111) === 0) {
    await rm(workDir, { recursive: true, force: true });
    fail("version téléchargée incomplète (AppRun absent)");
  }
  await rm(downloaded, { force: true });
  return { target, version, workDir, staged };
}

/**
 * Remplace la version installée, en gardant la précédente (`app.previous`, `<AppImage>.previous`).
 * Renvoie le programme à relancer. Si un renommage échoue, la version installée est remise.
 */
export async function applyStagedUpdate(update: StagedUpdate): Promise<string> {
  if (update.target.kind === "appimage") {
    const file = update.target.file;
    const previous = `${file}.previous`;
    await rm(previous, { force: true });
    await rename(file, previous);
    try {
      await rename(update.staged, file);
    } catch (error) {
      await rename(previous, file).catch(() => {});
      throw error;
    }
    await rm(update.workDir, { recursive: true, force: true });
    return file;
  }
  const root = update.target.root;
  const app = path.join(root, "app");
  const previous = path.join(root, "app.previous");
  await rm(previous, { recursive: true, force: true });
  await rename(app, previous);
  try {
    await rename(update.staged, app);
  } catch (error) {
    await rename(previous, app).catch(() => {});
    throw error;
  }
  // Comme install.sh : la version remplacée est notée pour `install.sh --rollback` (issue #57).
  const replaced = (await readFile(path.join(root, "version"), "utf8").catch(() => "")).trim();
  if (replaced) await writeFile(path.join(root, "version.previous"), `${replaced}\n`);
  await writeFile(path.join(root, "version"), `${update.version}\n`);
  await rm(update.workDir, { recursive: true, force: true });
  await refreshDesktopEntryVersion(update.version);
  return path.join(app, "AppRun");
}

/** Entrée du menu créée par install.sh : met à jour sa version affichée, sans rien d'autre. */
async function refreshDesktopEntryVersion(version: string): Promise<void> {
  const dataHome =
    process.env.XDG_DATA_HOME || path.join(process.env.HOME ?? "", ".local", "share");
  const file = path.join(dataHome, "applications", "jarvis.desktop");
  try {
    const text = await readFile(file, "utf8");
    if (!text.includes("X-Jarvis-Version=")) return;
    await writeFile(file, text.replace(/^X-Jarvis-Version=.*$/m, `X-Jarvis-Version=${version}`));
  } catch {
    // Pas d'entrée de menu : rien à mettre à jour.
  }
}
