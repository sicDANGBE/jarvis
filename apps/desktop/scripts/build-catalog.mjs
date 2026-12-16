/**
 * Construit le catalogue de paquets livré avec Jarvis (issues #74 à #76) dans build/catalog : un
 * dossier par paquet, autonome, sans dépendance à installer. Les paquets partent des exemples
 * d'extension du dépôt ; seuls les modules que Pi fournit à ses extensions restent externes.
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const desktopDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoDir = join(desktopDir, "..", "..");
const out = join(desktopDir, "build", "catalog");
const sources = ["git", "github", "usage", "trace", "pr-review"].map((name) => ({
  name,
  dir: join(repoDir, "examples", "desktop-extensions", name),
}));
const { version } = JSON.parse(await readFile(join(desktopDir, "package.json"), "utf8"));

await rm(out, { recursive: true, force: true });
for (const { name, dir } of sources) {
  const target = join(out, name);
  await mkdir(join(target, "dist"), { recursive: true });
  const manifest = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
  const common = { bundle: true, format: "esm", target: "es2022", absWorkingDir: repoDir };
  await build({
    ...common,
    entryPoints: [join(dir, "index.ts")],
    outfile: join(target, "index.js"),
    platform: "node",
    external: ["@earendil-works/pi-*", "typebox", "typebox/*"],
  });
  await build({
    ...common,
    entryPoints: [join(dir, "desktop.ts")],
    outfile: join(target, "dist", "desktop.js"),
    platform: "browser",
  });
  await writeFile(
    join(target, "package.json"),
    `${JSON.stringify(
      {
        name: manifest.name.replace("@jarvis/example-", "@jarvis/"),
        version,
        private: true,
        type: "module",
        license: "MIT",
        pi: { extensions: ["./index.js"] },
        jarvis: manifest.jarvis,
      },
      null,
      2,
    )}\n`,
  );
  // ssh-proxy.mjs runs as its own process, so it stays a file beside the bundle.
  for (const file of ["README.md", "ssh-proxy.mjs"])
    if (existsSync(join(dir, file))) await cp(join(dir, file), join(target, file));
}
console.log(`Catalogue : ${sources.map(({ name }) => name).join(", ")} -> ${out}`);
