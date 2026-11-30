/**
 * Suite bureautique (issue #30, décision D14) : LibreOffice (ou OpenOffice) trouvé sur le poste,
 * ou le programme que l'utilisateur indique (réglage `office.path`, que l'agence peut aussi fixer).
 * Rien n'est embarqué dans l'AppImage (D9 : une suite pèse plusieurs centaines de mégaoctets).
 *
 * L'agent écrit un document (HTML, texte, CSV, Markdown…) puis le convertit avec `soffice
 * --headless` : PDF, DOCX, ODT, XLSX, ODS, PPTX, ODP. La conversion tourne dans le bac à sable des
 * commandes (#55), avec un profil LibreOffice à part : le profil de l'utilisateur n'est pas touché
 * et une suite déjà ouverte ne gêne pas.
 */
import { access, constants, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import {
  basename,
  delimiter,
  dirname,
  extname,
  join,
  normalize,
  relative,
  resolve,
  sep,
} from "node:path";
import { pathToFileURL } from "node:url";

export const OFFICE_FORMATS = [
  "pdf",
  "docx",
  "odt",
  "xlsx",
  "ods",
  "pptx",
  "odp",
  "html",
  "txt",
] as const;
export type OfficeFormat = (typeof OFFICE_FORMATS)[number];

export class OfficeError extends Error {}

/** The programs that convert documents: LibreOffice's `soffice` first, then its wrappers. */
const PROGRAMS = ["soffice", "libreoffice", "openoffice4", "ooffice"];

export interface OfficeSuite {
  readonly program: string;
  /** Where it was found: the user's (or agency's) setting, or a search of this computer. */
  readonly source: "setting" | "detected";
}

/** The suite to use, or undefined when this computer has none (and none is configured). */
export async function findOfficeSuite(options: {
  readonly configured: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly exists?: (path: string) => Promise<boolean>;
}): Promise<OfficeSuite | undefined> {
  const exists = options.exists ?? isExecutable;
  const configured = options.configured.trim();
  if (configured) {
    if (await exists(configured)) return { program: configured, source: "setting" };
    // A configured program that is gone is not silently replaced by another one.
    return undefined;
  }
  const platform = options.platform ?? process.platform;
  const candidates = [
    ...(options.env?.PATH ?? process.env.PATH ?? "")
      .split(delimiter)
      .filter(Boolean)
      .flatMap((directory) =>
        PROGRAMS.map((program) =>
          join(directory, platform === "win32" ? `${program}.exe` : program),
        ),
      ),
    ...(platform === "darwin" ? ["/Applications/LibreOffice.app/Contents/MacOS/soffice"] : []),
    ...(platform === "win32"
      ? [
          "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
          "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
        ]
      : []),
    ...(platform === "linux"
      ? ["/opt/libreoffice/program/soffice", join(homedir(), ".local/bin/soffice")]
      : []),
  ];
  for (const candidate of candidates) {
    if (await exists(candidate)) return { program: candidate, source: "detected" };
  }
  return undefined;
}

/** The document to convert: a file of the discussion's folder. */
export async function resolveOfficeInput(folder: string, input: string): Promise<string> {
  const name = input.trim();
  if (!name) throw new OfficeError("path is required.");
  const absolute = resolve(folder, normalize(name));
  const inside = relative(resolve(folder), absolute);
  if (inside === "" || inside.startsWith("..") || inside.startsWith(sep)) {
    throw new OfficeError(`The document must be inside the discussion's folder: ${input}`);
  }
  const stats = await stat(absolute).catch(() => undefined);
  if (!stats?.isFile()) throw new OfficeError(`No such document: ${input}`);
  return absolute;
}

/** LibreOffice's export filter for a target format and a source document. */
export function convertTarget(format: OfficeFormat, input: string): string {
  const source = extname(input).toLowerCase();
  // Text and HTML open in Writer/Web; asking Writer's filters by name keeps them a document.
  if (format === "pdf" && (source === ".html" || source === ".htm"))
    return "pdf:writer_web_pdf_Export";
  if (format === "docx") return "docx:MS Word 2007 XML";
  if (format === "xlsx") return "xlsx:Calc MS Excel 2007 XML";
  if (format === "pptx") return "pptx:Impress MS PowerPoint 2007 XML";
  if (format === "txt") return "txt:Text";
  return format;
}

/** The command that converts `input` next to itself, with a profile of its own. */
export function convertArgv(options: {
  readonly program: string;
  readonly input: string;
  readonly format: OfficeFormat;
  readonly profile: string;
}): string[] {
  return [
    options.program,
    "--headless",
    "--norestore",
    "--nolockcheck",
    "--nologo",
    "--nodefault",
    `-env:UserInstallation=${pathToFileURL(options.profile).href}`,
    // The shared extensions' cache too: a suite run as root would otherwise write in /var.
    `-env:UNO_SHARED_PACKAGES_CACHE=${pathToFileURL(join(options.profile, "shared-packages")).href}`,
    "--convert-to",
    convertTarget(options.format, options.input),
    "--outdir",
    dirname(options.input),
    options.input,
  ];
}

/** Where the converted document lands: same folder, same name, new extension. */
export function convertedPath(input: string, format: OfficeFormat): string {
  return join(dirname(input), `${basename(input, extname(input))}.${format}`);
}

/**
 * What the suite reads besides its installation: Debian and Ubuntu keep its pre-registered
 * extensions under /var (linked from /usr/lib/libreoffice).
 */
export const OFFICE_SYSTEM_READ = ["/var/lib/libreoffice", "/var/spool/libreoffice"];

/** Variables that keep the suite's caches out of the home folder (read-only in the sandbox). */
export function officeEnv(profile: string): Record<string, string> {
  return {
    XDG_CACHE_HOME: join(profile, "cache"),
    XDG_CONFIG_HOME: join(profile, "config"),
  };
}

/** A LibreOffice profile for Jarvis only, in the temporary folder (writable in the sandbox). */
export function officeProfile(): string {
  return join(tmpdir(), `jarvis-office-profile-${process.getuid?.() ?? "user"}`);
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}
