#!/usr/bin/env node
/**
 * Récupère les éditeurs ONLYOFFICE hors ligne pour la suite bureautique de Jarvis (issue #81,
 * décision D24).
 *
 * Ce sont les constructions que CryptPad publie pour un usage sans serveur de documents : les
 * éditeurs web (texte, classeur, présentation) et le convertisseur x2t compilé en WebAssembly.
 * Composants AGPL-3.0, livrés tels quels dans leur propre dossier avec leur licence et l'adresse de
 * leurs sources ; Jarvis (MIT) les charge sans les modifier.
 *
 * Versions épinglées et empreintes SHA-512 vérifiées. Seule la partie utile est gardée : ni aide en
 * ligne, ni versions compressées, ni cartes de sources, ni éditeurs mobiles ou intégrés, ni PDF ni
 * Visio, ni langues autres que le français et l'anglais. Résultat dans `vendor/onlyoffice/`, ignoré
 * par Git et copié dans l'AppImage. Lancé par la CI ; en développement :
 * `node apps/desktop/scripts/fetch-onlyoffice.mjs`.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "v9.3.2+3";
const PARTS = [
  {
    name: "editor",
    url: `https://github.com/cryptpad/onlyoffice-editor/releases/download/${VERSION}/onlyoffice-editor.zip`,
    sha512:
      "181978176e443b9ff9cce127e6aa9668a4ee8e81473cb0c0c4cf0d83dea9b6636c730d40e704ebe8fdf313498a3106bafe5c4021ae937b269d05a07b7be6bbb4",
  },
  {
    name: "x2t",
    url: `https://github.com/cryptpad/onlyoffice-x2t-wasm/releases/download/${VERSION}/x2t.zip`,
    sha512:
      "ed0579097a0269877d6622b28b1e2718e1f9f4e8ac99301f5f13f5f052b3db24db789deab8c654044db588be103c139be74f83a0ca066dee1789522241c1af6e",
  },
];
const LICENSE_URL = "https://raw.githubusercontent.com/cryptpad/onlyoffice-x2t-wasm/main/LICENSE";
const LICENSE_SHA256 = "0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(appRoot, "vendor", "onlyoffice");
const stamp = path.join(target, "jarvis-onlyoffice-version.txt");

const KEPT_DICTIONARIES = new Set(["fr_FR", "en_US", "en_GB", "README.md"]);
const REMOVED_DIRECTORIES = new Set(["help", "ie", "embed", "forms", "mobile"]);
const REMOVED_SDK = new Set(["pdf", "visio"]);

/** True when the editor does not need this file or folder. */
function removed(relativePath, isDirectory) {
  const parts = relativePath.split("/");
  const name = parts.at(-1);
  if (name.endsWith(".br") || name.endsWith(".map")) return true;
  if (isDirectory && REMOVED_DIRECTORIES.has(name)) return true;
  if (parts[0] === "dictionaries" && parts.length > 1 && !KEPT_DICTIONARIES.has(parts[1])) {
    return true;
  }
  if (parts[0] === "sdkjs" && parts.length > 1 && REMOVED_SDK.has(parts[1])) return true;
  if (!isDirectory && parts.includes("locale") && name.endsWith(".json")) {
    return !/^(fr|en)([-_.]|$)/.test(name);
  }
  return false;
}

function prune(root, relative = "") {
  for (const name of readdirSync(path.join(root, relative))) {
    const child = relative ? `${relative}/${name}` : name;
    const absolute = path.join(root, child);
    const isDirectory = statSync(absolute).isDirectory();
    if (removed(child, isDirectory)) rmSync(absolute, { recursive: true, force: true });
    else if (isDirectory) prune(root, child);
  }
}

if (existsSync(stamp) && readFileSync(stamp, "utf8").trim() === VERSION) {
  console.log(`ONLYOFFICE ${VERSION} already in ${target}`);
  process.exit(0);
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

const work = mkdtempSync(path.join(tmpdir(), "jarvis-onlyoffice-"));
try {
  const unpacked = path.join(work, "onlyoffice");
  mkdirSync(unpacked);
  for (const part of PARTS) {
    const archive = await download(part.url);
    const digest = createHash("sha512").update(archive).digest("hex");
    if (digest !== part.sha512) throw new Error(`${part.name} checksum mismatch: ${digest}`);
    const zip = path.join(work, `${part.name}.zip`);
    writeFileSync(zip, archive);
    execFileSync("unzip", ["-q", zip, "-d", path.join(unpacked, part.name)]);
    rmSync(zip);
    prune(path.join(unpacked, part.name));
  }
  const license = await download(LICENSE_URL);
  if (createHash("sha256").update(license).digest("hex") !== LICENSE_SHA256) {
    throw new Error("ONLYOFFICE license text checksum mismatch");
  }
  writeFileSync(path.join(unpacked, "LICENSE"), license);
  writeFileSync(
    path.join(unpacked, "NOTICE.txt"),
    [
      "ONLYOFFICE editors and x2t converter, offline builds published by CryptPad.",
      "License: GNU Affero General Public License v3 (see LICENSE). Distributed unmodified.",
      `Editors: https://github.com/cryptpad/onlyoffice-editor/releases/tag/${VERSION}`,
      `Converter: https://github.com/cryptpad/onlyoffice-x2t-wasm/releases/tag/${VERSION}`,
      "Sources: https://github.com/cryptpad/onlyoffice-builds and https://github.com/ONLYOFFICE",
      "",
    ].join("\n"),
  );
  writeFileSync(path.join(unpacked, "jarvis-onlyoffice-version.txt"), `${VERSION}\n`);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(path.dirname(target), { recursive: true });
  renameSync(unpacked, target);
  console.log(`ONLYOFFICE ${VERSION} ready in ${target}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
