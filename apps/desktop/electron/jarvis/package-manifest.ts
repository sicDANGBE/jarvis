/** Lit et valide la description d'un paquet (décision D22, issue #72). N'exécute rien. */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";

import {
  packageCategories,
  type LocalizedText,
  type PackageAccess,
  type PackageCategory,
  type PackageManifest,
} from "../../contracts/packages";
import { isHostPattern } from "./egress-guard";

export class PackageError extends Error {}

const MAX_MANIFEST_BYTES = 256 * 1024;
const NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const RESOURCES = ["extensions", "skills", "prompts", "themes"] as const;
const JARVIS_KEYS = ["title", "description", "category", "access", "minVersion", "assistants"];
const ACCESS_KEYS = ["files", "network", "programs", "secrets"];

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function readPackageManifest(dir: string, jarvisVersion?: string): PackageManifest {
  const file = join(dir, "package.json");
  if (!existsSync(file)) throw new PackageError("Ce dossier n'a pas de fichier package.json.");
  if (statSync(file).size > MAX_MANIFEST_BYTES) {
    throw new PackageError("Le fichier package.json est trop volumineux.");
  }
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new PackageError("Le fichier package.json n'est pas un JSON valide.");
  }
  if (!isRecord(json)) throw new PackageError("Le fichier package.json n'est pas un objet.");
  if (typeof json.name !== "string" || json.name.length > 214 || !NAME.test(json.name)) {
    throw new PackageError("« name » doit être un nom de paquet npm en minuscules.");
  }
  const jarvis = json.jarvis ?? {};
  if (!isRecord(jarvis)) throw new PackageError("« jarvis » doit être un objet.");
  rejectUnknown(jarvis, JARVIS_KEYS, "jarvis");
  if (jarvis.minVersion !== undefined) {
    if (typeof jarvis.minVersion !== "string" || !/^\d+\.\d+\.\d+$/.test(jarvis.minVersion)) {
      throw new PackageError("« jarvis.minVersion » doit être une version X.Y.Z.");
    }
    if (jarvisVersion && olderThan(jarvisVersion, jarvis.minVersion)) {
      throw new PackageError(
        `Ce paquet demande Jarvis ${jarvis.minVersion} ou plus récent (version installée : ${jarvisVersion}).`,
      );
    }
  }
  const category = jarvis.category ?? "other";
  if (!packageCategories.includes(category as PackageCategory)) {
    throw new PackageError(
      `« jarvis.category » doit être l'une de ces valeurs : ${packageCategories.join(", ")}.`,
    );
  }
  const adds = {
    ...readResources(dir, json.pi),
    assistants: readAssistants(dir, jarvis.assistants),
  };
  if ([...RESOURCES, "assistants" as const].every((kind) => adds[kind].length === 0)) {
    throw new PackageError(
      "Ce paquet n'ajoute rien : ni extension, ni compétence, ni modèle de prompt, ni thème, ni assistant.",
    );
  }
  return {
    name: json.name,
    version: typeof json.version === "string" ? json.version : "0.0.0",
    title: readText(jarvis.title, "jarvis.title", json.name),
    description: readText(
      jarvis.description,
      "jarvis.description",
      typeof json.description === "string" ? json.description : "",
    ),
    category: category as PackageCategory,
    ...(jarvis.access === undefined ? {} : { access: readAccess(jarvis.access) }),
    adds,
  };
}

function readText(value: unknown, key: string, fallback: string): LocalizedText {
  if (value === undefined) return fallback;
  if (typeof value === "string" && value.trim()) return value.trim().slice(0, 600);
  if (isRecord(value) && typeof value.fr === "string" && value.fr.trim()) {
    return {
      fr: value.fr.trim().slice(0, 600),
      ...(typeof value.en === "string" && value.en.trim()
        ? { en: value.en.trim().slice(0, 600) }
        : {}),
    };
  }
  throw new PackageError(`« ${key} » doit être un texte, ou un objet { "fr": …, "en": … }.`);
}

function readAccess(value: unknown): PackageAccess {
  if (!isRecord(value)) throw new PackageError("« jarvis.access » doit être un objet.");
  rejectUnknown(value, ACCESS_KEYS, "jarvis.access");
  const list = (key: "network" | "programs" | "secrets"): readonly string[] => {
    const entries = value[key] ?? [];
    if (!Array.isArray(entries) || !entries.every((e) => typeof e === "string" && e.trim())) {
      throw new PackageError(`« jarvis.access.${key} » doit être une liste de textes.`);
    }
    return entries as string[];
  };
  const files = value.files ?? "none";
  if (files !== "none" && files !== "read" && files !== "write") {
    throw new PackageError("« jarvis.access.files » doit valoir none, read ou write.");
  }
  const network = list("network");
  const invalid = network.find((host) => !isHostPattern(host));
  if (invalid !== undefined) {
    throw new PackageError(`« jarvis.access.network » : hôte invalide « ${invalid} ».`);
  }
  return { files, network, programs: list("programs"), secrets: list("secrets") };
}

/** Same rules as Pi: the `pi` key when there is one, else the conventional folders. */
/** Les assistants d'un paquet (A3, issue #94) : un dossier de fichiers JSON dans le paquet. */
function readAssistants(dir: string, declared: unknown): readonly string[] {
  if (declared === undefined) return [];
  if (typeof declared !== "string") {
    throw new PackageError("« jarvis.assistants » doit être le chemin d'un dossier du paquet.");
  }
  const target = resolve(dir, declared);
  const inside = relative(dir, target);
  if (inside === "" || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new PackageError(`« jarvis.assistants » sort du dossier du paquet : ${declared}`);
  }
  if (!existsSync(target) || !statSync(target).isDirectory()) {
    throw new PackageError(`« jarvis.assistants » désigne un dossier absent : ${declared}`);
  }
  return readdirSync(target)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.replace(/\.json$/, ""));
}

function readResources(dir: string, pi: unknown): Omit<PackageManifest["adds"], "assistants"> {
  if (pi !== undefined && !isRecord(pi)) throw new PackageError("« pi » doit être un objet.");
  const read = (kind: (typeof RESOURCES)[number]): readonly string[] => {
    const declared = pi?.[kind];
    if (pi === undefined) {
      const folder = join(dir, kind);
      if (!existsSync(folder) || !statSync(folder).isDirectory()) return [];
      return readdirSync(folder)
        .filter(
          (name) =>
            !name.startsWith(".") && (kind !== "extensions" || /\.[jt]s$|^[^.]+$/.test(name)),
        )
        .map((name) => basename(name).replace(/\.(?:md|json|[jt]s)$/, ""));
    }
    if (declared === undefined) return [];
    if (!Array.isArray(declared) || !declared.every((e) => typeof e === "string")) {
      throw new PackageError(`« pi.${kind} » doit être une liste de chemins.`);
    }
    return (declared as string[]).flatMap((entry) => {
      const path = entry.replace(/^[!+-]/, "");
      const target = resolve(dir, path);
      const inside = relative(dir, target);
      if (inside === ".." || inside.startsWith(`..${sep}`)) {
        throw new PackageError(`« pi.${kind} » sort du dossier du paquet : ${entry}`);
      }
      if (/^[!-]/.test(entry)) return [];
      if (/[*?{[]/.test(path)) return [path];
      if (!existsSync(target)) {
        throw new PackageError(`« pi.${kind} » désigne un fichier absent : ${entry}`);
      }
      // A skills folder lists its skills; anything else is named after its path.
      if (kind !== "extensions" && statSync(target).isDirectory()) {
        if (existsSync(join(target, "SKILL.md"))) return [basename(target)];
        return readdirSync(target)
          .filter((name) => !name.startsWith("."))
          .map((name) => name.replace(/\.(?:md|json)$/, ""));
      }
      return [path.replace(/^\.\//, "")];
    });
  };
  return {
    extensions: read("extensions"),
    skills: read("skills"),
    prompts: read("prompts"),
    themes: read("themes"),
  };
}

function rejectUnknown(value: Json, known: readonly string[], where: string): void {
  const unknown = Object.keys(value).find((key) => !known.includes(key));
  if (unknown) throw new PackageError(`Clé inconnue « ${where}.${unknown} ».`);
}

function olderThan(version: string, minimum: string): boolean {
  const parts = (text: string) => text.split("-")[0]!.split(".").map(Number);
  const [a, b] = [parts(version), parts(minimum)];
  for (let index = 0; index < 3; index += 1) {
    if ((a[index] ?? 0) !== (b[index] ?? 0)) return (a[index] ?? 0) < (b[index] ?? 0);
  }
  return false;
}
