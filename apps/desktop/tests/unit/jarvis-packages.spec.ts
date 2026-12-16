import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { readPackageManifest } from "../../electron/jarvis/package-manifest";
import { PackageStore } from "../../electron/jarvis/package-store";

const MODELE = resolve(__dirname, "../../../../examples/packages/modele");
const temp = () => mkdtemp(join(tmpdir(), "jarvis-packages-"));

async function store(options: { catalogs?: readonly string[]; allowed?: boolean } = {}) {
  const agentDir = await temp();
  const checked: string[] = [];
  return {
    agentDir,
    checked,
    store: new PackageStore({
      agentDir,
      jarvisVersion: "1.2.0",
      catalogs: () => options.catalogs ?? [],
      checkUrl: async (url) => {
        checked.push(url);
        return { allowed: options.allowed ?? true };
      },
    }),
  };
}

async function packageWith(manifest: Record<string, unknown>): Promise<string> {
  const dir = await temp();
  await writeFile(join(dir, "index.ts"), "export default () => {};\n");
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({ name: "essai", pi: { extensions: ["./index.ts"] }, ...manifest }),
  );
  return dir;
}

test("le paquet modèle se lit, et un paquet Pi ordinaire aussi", async () => {
  const modele = readPackageManifest(MODELE, "1.2.0");
  expect(modele.adds).toMatchObject({ extensions: ["index.ts"], skills: ["note-de-reunion"] });
  expect(modele.access).toEqual({ files: "none", network: [], programs: [], secrets: [] });
  const ordinary = readPackageManifest(await packageWith({ description: "Un paquet Pi" }));
  expect(ordinary).toMatchObject({ title: "essai", description: "Un paquet Pi" });
  expect(ordinary.access).toBeUndefined();
});

test("un paquet invalide est refusé avec la raison", async () => {
  const cases: readonly (readonly [Record<string, unknown>, RegExp])[] = [
    [{ name: "Pas Bon" }, /« name »/],
    [{ pi: {} }, /n'ajoute rien/],
    [{ pi: { extensions: ["./absent.ts"] } }, /fichier absent/],
    [{ pi: { extensions: ["../ailleurs.ts"] } }, /sort du dossier/],
    [{ jarvis: { categorie: "code" } }, /Clé inconnue/],
    [{ jarvis: { category: "jeux" } }, /category/],
    [{ jarvis: { access: { network: ["http://x"] } } }, /hôte invalide/],
    [{ jarvis: { minVersion: "9.0.0" } }, /demande Jarvis 9.0.0/],
  ];
  for (const [manifest, reason] of cases) {
    const dir = await packageWith(manifest);
    expect(() => readPackageManifest(dir, "1.2.0")).toThrow(reason);
  }
});

test("rien n'est en place avant l'accord ; une nouvelle version remplace, un échec ne casse rien", async () => {
  const { store: packages, agentDir } = await store();
  const dir = await packageWith({ version: "1.0.0" });
  const preview = await packages.prepare({ kind: "folder", path: dir });
  expect(preview.manifest.version).toBe("1.0.0");
  expect(existsSync(join(agentDir, "packages", "essai"))).toBe(false);
  const path = await packages.commit(preview.token);
  await expect(packages.commit(preview.token)).rejects.toThrow(/plus en attente/);

  const next = await packages.prepare({
    kind: "folder",
    path: await packageWith({ version: "2.0.0" }),
  });
  expect(next.replaces).toBe("1.0.0");
  await packages.discard(next.token);
  expect(readPackageManifest(path).version).toBe("1.0.0");

  await expect(
    packages.prepare({ kind: "folder", path: await packageWith({ pi: {} }) }),
  ).rejects.toThrow(/n'ajoute rien/);
  expect(readPackageManifest(path).version).toBe("1.0.0");
  await packages.remove(path);
  expect(existsSync(path)).toBe(false);
  // A folder of the user's is never deleted.
  await packages.remove(dir);
  expect(existsSync(dir)).toBe(true);
});

test("une archive npm s'installe ; un lien qui sort du paquet est refusé", async () => {
  const { store: packages } = await store();
  const root = await temp();
  await cp(MODELE, join(root, "package"), { recursive: true });
  execFileSync("tar", ["-czf", join(root, "modele.tgz"), "-C", root, "package"]);
  const preview = await packages.prepare({ kind: "archive", path: join(root, "modele.tgz") });
  expect(preview.manifest.name).toBe("jarvis-paquet-modele");
  expect(existsSync(join(await packages.commit(preview.token), "index.ts"))).toBe(true);

  const dir = await packageWith({});
  await symlink("/etc/passwd", join(dir, "lien"));
  await expect(packages.prepare({ kind: "folder", path: dir })).rejects.toThrow(/extérieur/);
});

test("un dépôt Git passe par la passerelle réseau avant tout accès", async () => {
  const { store: packages, checked } = await store({ allowed: false });
  await expect(
    packages.prepare({ kind: "git", url: "https://forge.exemple.fr/equipe/paquet.git" }),
  ).rejects.toThrow(/n'est pas autorisé/);
  expect(checked).toEqual(["https://forge.exemple.fr/equipe/paquet.git"]);
  for (const url of ["ssh://x/y", "file:///tmp/x", "--upload-pack=x", "https://a:b@c.fr/d"]) {
    await expect(packages.prepare({ kind: "git", url })).rejects.toThrow();
  }
  expect(checked).toHaveLength(1);
});

test("les catalogues s'ajoutent par configuration, et l'état dit où chaque paquet est actif", async () => {
  const catalog = await temp();
  await cp(MODELE, join(catalog, "modele"), { recursive: true });
  const { store: packages, agentDir } = await store({ catalogs: [catalog, "/absent"] });
  const offered = await packages.available();
  expect(offered.available.map((entry) => entry.manifest.name)).toEqual(["jarvis-paquet-modele"]);
  expect(offered.catalogErrors.map((entry) => entry.catalog)).toEqual(["/absent"]);

  const { token } = await packages.prepare({ kind: "folder", path: join(catalog, "modele") });
  const path = await packages.commit(token);
  const project = await temp();
  await mkdir(join(project, ".pi"));
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ packages: [path] }));
  const workspaces = [
    { id: "a", path: project },
    { id: "b", path: await temp() },
  ];
  const [entry] = await packages.installed(workspaces);
  expect(entry).toMatchObject({ managed: true, everywhere: false, workspaceIds: ["a"] });
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({ packages: [{ source: path }] }),
  );
  expect((await packages.installed(workspaces))[0]).toMatchObject({ everywhere: true });
  expect((await packages.available()).available[0]?.installedVersion).toBe("1.0.0");
  expect(await readFile(join(path, ".jarvis-package.json"), "utf8")).toContain(catalog);
});
