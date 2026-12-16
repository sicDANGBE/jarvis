/**
 * Paquets installés par Jarvis (issue #73) : lecture, préparation, installation, retrait.
 *
 * Deux temps : `prepare` copie le paquet dans une zone d'attente et le décrit, sans rien exécuter ;
 * `commit`, après l'accord de l'utilisateur, le met en place. Jarvis n'appelle ni npm ni un script
 * du paquet : un paquet arrive déjà construit, avec ses dépendances. Le remplacement passe par un
 * renommage, l'ancienne version revient si la mise en place échoue.
 */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import {
  cp,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

import type {
  AvailablePackage,
  InstalledPackage,
  PackagePreview,
  PackageSource,
} from "../../contracts/packages";
import { PackageError, readPackageManifest } from "./package-manifest";

const run = promisify(execFile);
const MAX_FILES = 20_000;
const MAX_BYTES = 300 * 1024 * 1024;
const ORIGIN_FILE = ".jarvis-package.json";

export interface PackageStoreOptions {
  /** Pi's agent folder: its settings.json names the packages to load. */
  readonly agentDir: string;
  readonly jarvisVersion: string;
  readonly catalogs: () => readonly string[];
  /** Refuses (and reports to the user) an address the network gateway blocks. */
  readonly checkUrl: (url: string) => Promise<{ readonly allowed: boolean }>;
}

interface Workspace {
  readonly id: string;
  readonly path: string;
}

export class PackageStore {
  private readonly root: string;
  private readonly staged = new Map<string, { readonly dir: string; readonly source: string }>();

  constructor(private readonly options: PackageStoreOptions) {
    this.root = join(options.agentDir, "packages");
  }

  private get staging(): string {
    return join(this.root, ".staging");
  }

  /** Reads the package where it is, into a waiting area. Nothing of it runs. */
  async prepare(source: PackageSource): Promise<PackagePreview> {
    const token = randomUUID();
    const dir = join(this.staging, token);
    await mkdir(dir, { recursive: true });
    try {
      const label = await this.fetch(source, dir);
      const content = packageRoot(dir);
      await checkTree(content);
      const manifest = readPackageManifest(content, this.options.jarvisVersion);
      this.staged.set(token, { dir: content, source: label });
      const current = this.installedVersion(manifest.name);
      return {
        token,
        source: label,
        manifest,
        ...(current === undefined ? {} : { replaces: current }),
      };
    } catch (error) {
      await rm(dir, { recursive: true, force: true });
      throw error;
    }
  }

  private async fetch(source: PackageSource, dir: string): Promise<string> {
    if (source.kind === "folder") {
      const from = resolve(source.path);
      if (!existsSync(join(from, "package.json"))) {
        throw new PackageError("Ce dossier n'a pas de fichier package.json.");
      }
      await cp(from, dir, {
        recursive: true,
        verbatimSymlinks: true,
        filter: (path) => basename(path) !== ".git",
      });
      return from;
    }
    if (source.kind === "archive") {
      const from = resolve(source.path);
      await command("tar", ["-xzf", from, "-C", dir, "--no-same-owner"], "tar");
      return from;
    }
    const url = checkedGitUrl(source.url);
    const decision = await this.options.checkUrl(url);
    if (!decision.allowed) {
      throw new PackageError(
        `${new URL(url).hostname} n'est pas autorisé. Autorisez ce site dans Réglages > Réseau, puis réessayez.`,
      );
    }
    // Hooks, filters and submodules stay off: a clone must not run the repository's code.
    await command(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "protocol.ext.allow=never",
        "-c",
        // A redirect could reach a host the gateway did not check.
        "http.followRedirects=false",
        "clone",
        "--depth",
        "1",
        "--no-recurse-submodules",
        "--",
        url,
        dir,
      ],
      "git",
    );
    await rm(join(dir, ".git"), { recursive: true, force: true });
    return url;
  }

  /** Puts a prepared package in place; returns its folder. */
  async commit(token: string): Promise<string> {
    const staged = this.staged.get(token);
    if (!staged) throw new PackageError("Ce paquet n'est plus en attente. Recommencez.");
    const manifest = readPackageManifest(staged.dir, this.options.jarvisVersion);
    const target = this.folderOf(manifest.name);
    const previous = `${target}.previous`;
    await writeFile(
      join(staged.dir, ORIGIN_FILE),
      JSON.stringify({ source: staged.source, installedAt: new Date().toISOString() }, null, 2),
    );
    await rm(previous, { recursive: true, force: true });
    const replaced = existsSync(target);
    if (replaced) await rename(target, previous);
    try {
      await rename(staged.dir, target);
    } catch (error) {
      if (replaced) await rename(previous, target);
      throw error;
    }
    await rm(previous, { recursive: true, force: true });
    await this.discard(token);
    return target;
  }

  async discard(token: string): Promise<void> {
    this.staged.delete(token);
    if (/^[0-9a-f-]{36}$/.test(token)) {
      await rm(join(this.staging, token), { recursive: true, force: true });
    }
  }

  /** Deletes the files of a package installed here; a folder of the user's is never touched. */
  async remove(path: string): Promise<void> {
    if (this.owns(path)) await rm(path, { recursive: true, force: true });
  }

  /** What was left waiting by an interrupted installation. */
  async clean(): Promise<void> {
    await rm(this.staging, { recursive: true, force: true });
  }

  owns(path: string): boolean {
    const inside = relative(this.root, resolve(path));
    return (
      inside !== "" && !inside.startsWith("..") && !isAbsolute(inside) && !inside.includes(sep)
    );
  }

  private folderOf(name: string): string {
    return join(this.root, name.replace(/^@/, "").replace("/", "__"));
  }

  private installedVersion(name: string): string | undefined {
    const dir = this.folderOf(name);
    try {
      return existsSync(dir) ? readPackageManifest(dir).version : undefined;
    } catch {
      return undefined;
    }
  }

  /** Every package Pi's settings name, and every one installed here though switched off. */
  async installed(workspaces: readonly Workspace[]): Promise<readonly InstalledPackage[]> {
    const everywhere = await localPackages(join(this.options.agentDir, "settings.json"));
    const byWorkspace = await Promise.all(
      workspaces.map(async (workspace) => ({
        id: workspace.id,
        paths: await localPackages(join(workspace.path, ".pi", "settings.json")),
      })),
    );
    const own = existsSync(this.root)
      ? readdirSync(this.root, { withFileTypes: true })
          .filter(
            (e) => e.isDirectory() && !e.name.startsWith(".") && !e.name.endsWith(".previous"),
          )
          .map((e) => join(this.root, e.name))
      : [];
    const paths = new Set([...own, ...everywhere, ...byWorkspace.flatMap(({ paths }) => paths)]);
    return [...paths].map((path) => {
      let description: Pick<InstalledPackage, "manifest"> | Pick<InstalledPackage, "error">;
      try {
        description = { manifest: readPackageManifest(path, this.options.jarvisVersion) };
      } catch (error) {
        description = { error: error instanceof Error ? error.message : String(error) };
      }
      return {
        id: path,
        path,
        ...description,
        source: originOf(path) ?? path,
        managed: this.owns(path),
        everywhere: everywhere.includes(path),
        workspaceIds: byWorkspace.filter(({ paths }) => paths.includes(path)).map(({ id }) => id),
      };
    });
  }

  /** The packages of each catalogue: a folder holding one package per sub-folder. */
  async available(): Promise<{
    readonly available: readonly AvailablePackage[];
    readonly catalogErrors: readonly { readonly catalog: string; readonly message: string }[];
  }> {
    const available: AvailablePackage[] = [];
    const catalogErrors: { catalog: string; message: string }[] = [];
    for (const catalog of this.options.catalogs()) {
      let folders: string[];
      try {
        folders = (await readdir(catalog, { withFileTypes: true }))
          .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
          .map((entry) => join(catalog, entry.name));
      } catch {
        catalogErrors.push({ catalog, message: "Dossier introuvable ou illisible." });
        continue;
      }
      for (const path of folders) {
        try {
          const manifest = readPackageManifest(path, this.options.jarvisVersion);
          const installedVersion = this.installedVersion(manifest.name);
          available.push({
            catalog,
            path,
            manifest,
            ...(installedVersion === undefined ? {} : { installedVersion }),
          });
        } catch (error) {
          catalogErrors.push({
            catalog: path,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
    return { available, catalogErrors };
  }
}

/** Archives made by npm hold everything under `package/`. */
function packageRoot(dir: string): string {
  if (existsSync(join(dir, "package.json"))) return dir;
  const entries = readdirSync(dir, { withFileTypes: true });
  const only = entries.length === 1 ? entries[0] : undefined;
  return only?.isDirectory() ? join(dir, only.name) : dir;
}

/** No link leaving the package, no special file, a bounded size. */
async function checkTree(root: string): Promise<void> {
  let files = 0;
  let bytes = 0;
  const visit = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      files += 1;
      if (files > MAX_FILES) throw new PackageError("Ce paquet contient trop de fichiers.");
      if (entry.isDirectory()) await visit(path);
      else if (entry.isSymbolicLink()) {
        // Links between its own files are common (node_modules/.bin); none may leave the package.
        const target = relative(root, resolve(dir, await readlink(path)));
        if (target === ".." || target.startsWith(`..${sep}`) || isAbsolute(target)) {
          throw new PackageError(
            `Ce paquet contient un lien vers l'extérieur, refusé : ${relative(root, path)}`,
          );
        }
      } else if (entry.isFile()) {
        bytes += (await lstat(path)).size;
        if (bytes > MAX_BYTES) throw new PackageError("Ce paquet est trop volumineux (300 Mo).");
      } else throw new PackageError(`Fichier spécial refusé : ${relative(root, path)}`);
    }
  };
  await visit(root);
}

function checkedGitUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new PackageError("Adresse invalide : attendu https://… vers un dépôt Git.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new PackageError("Seules les adresses https:// et http:// sont acceptées.");
  }
  if (url.username || url.password) {
    throw new PackageError("Retirez l'identifiant et le mot de passe de l'adresse.");
  }
  return url.href;
}

async function command(program: string, args: readonly string[], label: string): Promise<void> {
  try {
    await run(program, [...args], {
      timeout: 120_000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_LFS_SKIP_SMUDGE: "1" },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new PackageError(`Le programme « ${label} » manque sur ce poste.`);
    }
    const stderr = String((error as { stderr?: unknown }).stderr ?? "").trim();
    throw new PackageError(
      `${label} a échoué : ${stderr.split("\n").at(-1) || (error as Error).message}`,
    );
  }
}

function originOf(path: string): string | undefined {
  try {
    const origin = JSON.parse(readFileSync(join(path, ORIGIN_FILE), "utf8")) as {
      source?: unknown;
    };
    return typeof origin.source === "string" ? origin.source : undefined;
  } catch {
    return undefined;
  }
}

/** The local packages a Pi settings file loads, as absolute folders. */
async function localPackages(file: string): Promise<readonly string[]> {
  let settings: unknown;
  try {
    settings = JSON.parse(await readFile(file, "utf8"));
  } catch {
    return [];
  }
  const packages = (settings as { packages?: unknown } | null)?.packages;
  if (!Array.isArray(packages)) return [];
  return packages.flatMap((entry: unknown) => {
    const source = typeof entry === "string" ? entry : (entry as { source?: unknown })?.source;
    if (typeof source !== "string" || /^(?:npm:|git:|https?:|ssh:|git@)/.test(source)) return [];
    return [resolve(dirname(file), source)];
  });
}
