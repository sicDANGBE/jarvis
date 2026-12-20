#!/usr/bin/env node
// Manifeste signé des mises à jour (issue #35) : jarvis-update.json, publié avec l'AppImage.
//
//   JARVIS_UPDATE_SIGNING_KEY=<PEM Ed25519 privée> node scripts/sign-update-manifest.mjs \
//     --version 1.2.0-nightly.40 --appimage release/jarvis-1.2.0-nightly.40-x86_64.AppImage \
//     --out release/jarvis-update.json [--notes-file notes.txt] [--forced]
//
// Sans clé, le script n'écrit rien et le signale : une version sans manifeste signé n'est jamais
// proposée par l'application. La clé doit correspondre à la clé publique embarquée
// (electron/platform/app-update.ts) ; sinon le script échoue.
import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { createReadStream, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    version: { type: "string" },
    appimage: { type: "string" },
    out: { type: "string" },
    "notes-file": { type: "string" },
    forced: { type: "boolean", default: false },
  },
});
const { version, appimage, out } = values;
if (!version || !appimage || !out) {
  console.error("usage: --version <v> --appimage <fichier> --out <jarvis-update.json>");
  process.exit(2);
}
if (!/^\d+\.\d+\.\d+(?:-nightly\.\d+)?$/.test(version)) {
  console.error(`version invalide : ${version}`);
  process.exit(2);
}

const pem = process.env.JARVIS_UPDATE_SIGNING_KEY;
if (!pem?.trim()) {
  console.warn(
    "::warning::JARVIS_UPDATE_SIGNING_KEY absent : pas de manifeste signé, cette version ne sera pas proposée par l'application.",
  );
  process.exit(0);
}

const here = dirname(fileURLToPath(import.meta.url));
const embedded = readFileSync(join(here, "..", "electron", "platform", "app-update.ts"), "utf8");
const publicPem = /-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----/.exec(embedded)?.[0];
const privateKey = createPrivateKey(pem);
if (privateKey.asymmetricKeyType !== "ed25519") {
  console.error("la clé de signature doit être Ed25519");
  process.exit(1);
}
const derived = createPublicKey(privateKey).export({ type: "spki", format: "der" });
const expected = publicPem
  ? createPublicKey(publicPem).export({ type: "spki", format: "der" })
  : undefined;
if (!expected || !derived.equals(expected)) {
  console.error("la clé de signature ne correspond pas à la clé publique embarquée dans Jarvis");
  process.exit(1);
}

const sha256 = await new Promise((resolve, reject) => {
  const hash = createHash("sha256");
  createReadStream(appimage)
    .on("data", (chunk) => hash.update(chunk))
    .on("end", () => resolve(hash.digest("hex")))
    .on("error", reject);
});
const notes = values["notes-file"] ? readFileSync(values["notes-file"], "utf8").trim() : "";
const manifest = {
  schema: 2,
  product: "jarvis",
  channel: version.includes("-nightly.") ? "nightly" : "stable",
  version,
  publishedAt: new Date().toISOString(),
  forced: values.forced === true,
  notes: notes.slice(0, 20_000),
  files: {
    "linux-x64": { name: basename(appimage), sha256, size: statSync(appimage).size },
  },
};
const payload = Buffer.from(JSON.stringify(manifest), "utf8");
const envelope = {
  payload: payload.toString("base64"),
  signature: sign(null, payload, privateKey).toString("base64"),
};
writeFileSync(out, `${JSON.stringify(envelope, null, 2)}\n`);
console.log(
  `manifeste signé : ${out} (${manifest.channel} ${version}${manifest.forced ? ", forced" : ""})`,
);
