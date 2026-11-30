#!/usr/bin/env node
/**
 * Récupère l'éditeur draw.io (application web, Apache-2.0) pour l'embarquer dans Jarvis (issue #29).
 *
 * Version épinglée et empreinte SHA-256 vérifiée ; seule la partie utile au mode intégré est gardée
 * (ni modèles, ni visionneuses, ni sources non minifiées, ni langues autres que le français et
 * l'anglais). Résultat dans `vendor/drawio/`, ignoré par Git et copié dans l'AppImage. Lancé par la
 * CI ; en développement : `node apps/desktop/scripts/fetch-drawio.mjs`.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "32.7.10";
const SHA256 = "104ca6c64479a0306b9e0d6c53df1e6f76de287758bd616b1cb0d2c29ae95ac3";
const URL = `https://github.com/jgraph/drawio/releases/download/v${VERSION}/draw.war`;
const LICENSE_URL = `https://raw.githubusercontent.com/jgraph/drawio/v${VERSION}/LICENSE`;

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(appRoot, "vendor", "drawio");
const stamp = path.join(target, "jarvis-drawio-version.txt");

/** What the embedded editor does not need. */
const REMOVED = [
  "META-INF",
  "WEB-INF",
  "templates",
  "connect",
  "math4",
  "service-worker.js",
  "service-worker.js.map",
  "workbox-05b6c01b.js",
  "workbox-05b6c01b.js.map",
  "clear.html",
  "export3.html",
  "onedrive3.html",
  "open.html",
  "teams.html",
  "vsdxImporter.html",
  "monday-app-association.json",
  "js/integrate.min.js",
  "js/viewer.min.js",
  "js/viewer-static.min.js",
  "js/diagramly",
  "js/grapheditor",
  "js/onedrive",
  "js/embed.dev.js",
];
const KEPT_LANGUAGES = new Set(["dia.txt", "dia_fr.txt", "dia_en.txt"]);

if (existsSync(stamp) && readFileSync(stamp, "utf8").trim() === VERSION) {
  console.log(`draw.io ${VERSION} already in ${target}`);
  process.exit(0);
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

const archive = await download(URL);
const digest = createHash("sha256").update(archive).digest("hex");
if (digest !== SHA256) throw new Error(`draw.war checksum mismatch: ${digest}`);

const work = mkdtempSync(path.join(tmpdir(), "jarvis-drawio-"));
try {
  const war = path.join(work, "draw.war");
  const unpacked = path.join(work, "drawio");
  writeFileSync(war, archive);
  execFileSync("unzip", ["-q", war, "-d", unpacked]);
  for (const entry of REMOVED) rmSync(path.join(unpacked, entry), { recursive: true, force: true });
  const resources = path.join(unpacked, "resources");
  for (const file of execFileSync("ls", [resources], { encoding: "utf8" }).split("\n")) {
    if (file.startsWith("dia") && !KEPT_LANGUAGES.has(file)) rmSync(path.join(resources, file));
  }
  writeFileSync(path.join(unpacked, "LICENSE"), await download(LICENSE_URL));
  writeFileSync(path.join(unpacked, "jarvis-drawio-version.txt"), `${VERSION}\n`);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(path.dirname(target), { recursive: true });
  renameSync(unpacked, target);
  console.log(`draw.io ${VERSION} ready in ${target}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
