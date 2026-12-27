/**
 * Réglages administrés de Jarvis (issue #41, décision D15).
 *
 * Chaque réglage a une valeur par défaut propre à Jarvis. La configuration de l'agence peut, pour
 * chaque réglage, fixer une valeur, une valeur par défaut, et le verrouiller. Résolution :
 *
 *   1. verrouillé par l'agence  → valeur de l'agence (sinon son défaut) ;
 *   2. choix de l'utilisateur   → si le réglage n'est pas verrouillé ;
 *   3. défaut de l'agence       → `default`, sinon `value` ;
 *   4. défaut de Jarvis.
 *
 * Les choix de l'utilisateur sont enregistrés dans `<userData>/jarvis-settings.json`.
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { isAbsolute } from "node:path";

import { DICTATION_PROTOCOLS } from "../../contracts/dictation";
import { isMailAddress } from "../../contracts/mail";
import { OCR_PROTOCOLS } from "../../contracts/ocr";
import { SPEECH_SPEEDS } from "../../contracts/speech";
import { isDictationUrl } from "./dictation";
import { isHostPattern } from "./egress-guard";
import type { ManagedSettingSource, ManagedSettingView } from "../../contracts/managed-settings";

type SettingValue = boolean | string | readonly string[];

interface SettingDefinition {
  readonly type: "boolean" | "string" | "string-list";
  readonly jarvisDefault: SettingValue;
}

/** Réglages connus. Toute nouvelle clé s'ajoute ici avec son type et son défaut. */
export const SETTING_DEFINITIONS = {
  /** Accès à Internet (D16). L'intranet reste joignable dans tous les cas. */
  "network.internet": { type: "boolean", jarvisDefault: false },
  /** Hôtes Internet autorisés un par un par l'utilisateur (issue #63). */
  "network.hosts": { type: "string-list", jarvisDefault: [] },
  /** Dossiers de paquets proposés en plus de ceux livrés avec Jarvis (issue #74). */
  "packages.catalogs": { type: "string-list", jarvisDefault: [] },
  /** Dossiers que les commandes de l'agent lisent, en plus de celui de la discussion (#55). */
  "sandbox.readPaths": { type: "string-list", jarvisDefault: [] },
  /** Dossiers que les commandes de l'agent lisent et modifient. */
  "sandbox.writePaths": { type: "string-list", jarvisDefault: [] },
  /** Commandes sur le poste hors du bac à sable, avec l'accord de l'utilisateur à chaque fois (#79). */
  "sandbox.hostCommands": { type: "boolean", jarvisDefault: true },
  /** Envoi des traces des requêtes Internet au serveur de traces (D16). */
  "traces.internet.upload": { type: "boolean", jarvisDefault: false },
  /** Programme de la suite bureautique (issue #30) ; vide : détection sur le poste. */
  "office.path": { type: "string", jarvisDefault: "" },
  /**
   * Taille du contexte, en jetons, au-delà de laquelle une discussion se résume en arrière-plan ;
   * vide : le déclenchement propre au modèle (fenêtre moins la réserve de Pi).
   */
  "context.compactionThreshold": { type: "string", jarvisDefault: "400000" },
  /**
   * Quand une demande correspond à un assistant (D25) : le proposer, le lui confier directement,
   * ou jamais (appel explicite seulement).
   */
  "assistants.recognition": { type: "string", jarvisDefault: "propose" },
  /** Le même choix assistant par assistant : `identifiant=propose|delegate|never`. */
  "assistants.recognitionByAssistant": { type: "string-list", jarvisDefault: [] },
  /** Niveaux de sous-agents (#88) : 2, un sous-agent peut en lancer un ; 0, aucun. */
  "subagents.maxDepth": { type: "string", jarvisDefault: "2" },
  /** Leçons du carnet (A5) acceptées sans relecture ; désactivé : l'utilisateur relit chacune. */
  "assistants.lessons.autoAccept": { type: "boolean", jarvisDefault: false },
  /** Tâches planifiées application fermée (D8, #37) : minuterie `systemd --user` sous $HOME. */
  "tasks.runWhenClosed": { type: "boolean", jarvisDefault: false },
  /** Dictée (#46) : bouton micro du champ de saisie, quand un point d'accès est réglé. */
  "voice.dictation": { type: "boolean", jarvisDefault: true },
  /** Point d'accès de reconnaissance vocale, compatible OpenAI (`http://serveur:8000/v1`). */
  "voice.transcription.url": { type: "string", jarvisDefault: "" },
  /** `transcriptions` (par tranches, Whisper…) ou `realtime` (en continu, Voxtral Realtime). */
  "voice.transcription.protocol": { type: "string", jarvisDefault: "transcriptions" },
  /** Modèle servi par le point d'accès, par exemple `openai/whisper-large-v3-turbo`. */
  "voice.transcription.model": { type: "string", jarvisDefault: "" },
  /** Langue de la dictée (ISO 639-1) ; vide : détectée par le modèle. */
  "voice.transcription.language": { type: "string", jarvisDefault: "fr" },
  /** Nom de la clé d'accès dans le coffre-fort, s'il en faut une. */
  "voice.transcription.secret": { type: "string", jarvisDefault: "" },
  /** Lecture à voix haute (#47) : bouton « Lire » des réponses, quand un service est réglé. */
  "voice.speech": { type: "boolean", jarvisDefault: true },
  /** Point d'accès de synthèse vocale, compatible OpenAI ; vide : celui de la dictée. */
  "voice.speech.url": { type: "string", jarvisDefault: "" },
  /** Modèle de synthèse, par exemple `speaches-ai/piper-fr_FR-siwis-medium` ou `kokoro`. */
  "voice.speech.model": { type: "string", jarvisDefault: "" },
  /** Voix du service ; vide : celle du service. */
  "voice.speech.voice": { type: "string", jarvisDefault: "" },
  /** Vitesse de lecture. */
  "voice.speech.speed": { type: "string", jarvisDefault: "1" },
  /** Nom de la clé d'accès dans le coffre-fort ; vide avec l'adresse de la dictée : sa clé. */
  "voice.speech.secret": { type: "string", jarvisDefault: "" },
  /** Reconnaissance de texte (#45) : images en texte pour les modèles qui ne les lisent pas. */
  "ocr.automatic": { type: "boolean", jarvisDefault: true },
  /** Point d'accès d'OCR, compatible OpenAI (`http://serveur:8000/v1`). */
  "ocr.url": { type: "string", jarvisDefault: "" },
  /** `chat` (modèle de vision, `/v1/chat/completions`) ou `mistral` (`/v1/ocr`). */
  "ocr.protocol": { type: "string", jarvisDefault: "chat" },
  /** Modèle servi, par exemple `allenai/olmOCR-2-7B-1025-FP8`. */
  "ocr.model": { type: "string", jarvisDefault: "" },
  /** Consigne du protocole `chat` ; vide : celle de Jarvis. */
  "ocr.prompt": { type: "string", jarvisDefault: "" },
  /** Nom de la clé d'accès dans le coffre-fort, s'il en faut une. */
  "ocr.secret": { type: "string", jarvisDefault: "" },
  /** Messagerie et agenda (#51) : imaps://hôte:993 ou imap://hôte:143 (STARTTLS). */
  "mail.imap": { type: "string", jarvisDefault: "" },
  /** smtps://hôte:465 ou smtp://hôte:587 (STARTTLS). */
  "mail.smtp": { type: "string", jarvisDefault: "" },
  /** Adresse de la collection CalDAV du calendrier (https://…/calendars/anne/travail/). */
  "mail.caldav": { type: "string", jarvisDefault: "" },
  /** Adresse de l'utilisateur, expéditrice de ses mails. */
  "mail.address": { type: "string", jarvisDefault: "" },
  /** Identifiant de connexion ; vide : l'adresse. */
  "mail.username": { type: "string", jarvisDefault: "" },
  /** Nom du mot de passe dans le coffre-fort. */
  "mail.secret": { type: "string", jarvisDefault: "" },
} as const satisfies Record<string, SettingDefinition>;

export type SettingKey = keyof typeof SETTING_DEFINITIONS;

/** Réglage tel que fourni par la configuration de l'agence. */
export interface AgencySetting {
  readonly value?: SettingValue;
  readonly default?: SettingValue;
  readonly locked?: boolean;
}

export type AgencySettings = Readonly<Record<string, AgencySetting>>;

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTING_DEFINITIONS, key);
}

const DEFINITIONS: Readonly<Record<SettingKey, SettingDefinition>> = SETTING_DEFINITIONS;

export function isValidSettingValue(key: SettingKey, value: unknown): value is SettingValue {
  if (key === "network.hosts") return Array.isArray(value) && value.every(isHostPattern);
  if (key === "packages.catalogs" || key === "sandbox.readPaths" || key === "sandbox.writePaths") {
    return Array.isArray(value) && value.every((entry) => isAbsolute(String(entry)));
  }
  if (key === "assistants.recognition") {
    return isRecognitionMode(value);
  }
  if (key === "assistants.recognitionByAssistant") {
    return (
      Array.isArray(value) &&
      value.every((entry) => typeof entry === "string" && RECOGNITION_ENTRY.test(entry))
    );
  }
  if (key === "mail.imap") return isServerUrl(value, ["imap:", "imaps:"]);
  if (key === "mail.smtp") return isServerUrl(value, ["smtp:", "smtps:"]);
  if (key === "mail.caldav") return isServerUrl(value, ["http:", "https:"]);
  if (key === "mail.address") return value === "" || isMailAddress(value);
  if (key === "mail.username") {
    return typeof value === "string" && value.length <= 254 && !/[\s]/.test(value);
  }
  if (key === "mail.secret") {
    return typeof value === "string" && /^([a-z0-9][a-z0-9._-]{0,63})?$/.test(value);
  }
  if (key === "ocr.url") return typeof value === "string" && isDictationUrl(value);
  if (key === "ocr.protocol") return (OCR_PROTOCOLS as readonly unknown[]).includes(value);
  if (key === "ocr.model") {
    return typeof value === "string" && value.length <= 200 && !/[\s]/.test(value);
  }
  if (key === "ocr.prompt") return typeof value === "string" && value.length <= 2000;
  if (key === "ocr.secret") {
    return typeof value === "string" && /^([a-z0-9][a-z0-9._-]{0,63})?$/.test(value);
  }
  if (key === "voice.speech.url") return typeof value === "string" && isDictationUrl(value);
  if (key === "voice.speech.model" || key === "voice.speech.voice") {
    return typeof value === "string" && value.length <= 200 && !/[\s]/.test(value);
  }
  if (key === "voice.speech.speed") {
    return (SPEECH_SPEEDS as readonly unknown[]).includes(value);
  }
  if (key === "voice.speech.secret") {
    return typeof value === "string" && /^([a-z0-9][a-z0-9._-]{0,63})?$/.test(value);
  }
  if (key === "voice.transcription.url") return typeof value === "string" && isDictationUrl(value);
  if (key === "voice.transcription.protocol") {
    return (DICTATION_PROTOCOLS as readonly unknown[]).includes(value);
  }
  if (key === "voice.transcription.model") {
    return typeof value === "string" && value.length <= 200 && !/[\s]/.test(value);
  }
  if (key === "voice.transcription.language") {
    return typeof value === "string" && /^([a-z]{2,3})?$/.test(value);
  }
  if (key === "voice.transcription.secret") {
    return typeof value === "string" && /^([a-z0-9][a-z0-9._-]{0,63})?$/.test(value);
  }
  if (key === "subagents.maxDepth") return typeof value === "string" && /^[0-5]$/.test(value);
  if (key === "context.compactionThreshold") {
    return (
      value === "" || (typeof value === "string" && parseCompactionThreshold(value) !== undefined)
    );
  }
  switch (DEFINITIONS[key].type) {
    case "boolean":
      return typeof value === "boolean";
    case "string":
      return typeof value === "string";
    case "string-list":
      return Array.isArray(value) && value.every((item) => typeof item === "string");
  }
}

export const RECOGNITION_MODES = ["propose", "delegate", "never"] as const;
export type RecognitionMode = (typeof RECOGNITION_MODES)[number];
const RECOGNITION_ENTRY = /^[a-z0-9][a-z0-9-]{0,47}=(propose|delegate|never)$/;

export function isRecognitionMode(value: unknown): value is RecognitionMode {
  return RECOGNITION_MODES.includes(value as RecognitionMode);
}

/** Mode de reconnaissance d'un assistant : son propre choix, sinon le choix général. */
export function recognitionFor(
  assistantId: string,
  general: string,
  byAssistant: readonly string[],
): RecognitionMode {
  for (const entry of byAssistant) {
    const [id, mode] = entry.split("=");
    if (id === assistantId && isRecognitionMode(mode)) return mode;
  }
  return isRecognitionMode(general) ? general : "propose";
}

/** Plus petit seuil accepté : en dessous, le résumé reprendrait presque à chaque message. */
export const MIN_COMPACTION_THRESHOLD = 20_000;

/** Seuil de compaction en jetons ; undefined pour le déclenchement propre au modèle. */
export function parseCompactionThreshold(value: string): number | undefined {
  if (!/^\d{1,10}$/.test(value)) return undefined;
  const tokens = Number(value);
  return tokens >= MIN_COMPACTION_THRESHOLD ? tokens : undefined;
}

/** Valide le bloc `settings` de la configuration ; une clé inconnue ou mal typée est refusée. */
export function parseAgencySettings(raw: unknown): AgencySettings {
  if (raw === undefined) return {};
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("settings doit être un objet");
  }
  const result: Record<string, AgencySetting> = {};
  for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!isSettingKey(key)) throw new Error(`settings.${key} : réglage inconnu`);
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`settings.${key} doit être un objet { value, default, locked }`);
    }
    const { value, default: def, locked } = entry as Record<string, unknown>;
    if (value !== undefined && !isValidSettingValue(key, value)) {
      throw new Error(`settings.${key}.value n'a pas le bon type`);
    }
    if (def !== undefined && !isValidSettingValue(key, def)) {
      throw new Error(`settings.${key}.default n'a pas le bon type`);
    }
    if (locked !== undefined && typeof locked !== "boolean") {
      throw new Error(`settings.${key}.locked doit être un booléen`);
    }
    result[key] = {
      ...(value !== undefined ? { value } : {}),
      ...(def !== undefined ? { default: def } : {}),
      ...(locked !== undefined ? { locked } : {}),
    };
  }
  return result;
}

export interface ResolvedSetting {
  readonly value: SettingValue;
  readonly source: ManagedSettingSource;
  readonly locked: boolean;
}

export function resolveSetting(
  key: SettingKey,
  agency: AgencySetting | undefined,
  user: SettingValue | undefined,
): ResolvedSetting {
  // `value` is imposed: it wins over the user's choice, as if locked. `locked` alone locks the
  // agency's default.
  if (agency?.value !== undefined) return { value: agency.value, source: "agency", locked: true };
  const locked = agency?.locked === true;
  if (locked && agency?.default !== undefined) {
    return { value: agency.default, source: "agency", locked: true };
  }
  if (!locked && user !== undefined) return { value: user, source: "user", locked: false };
  if (agency?.default !== undefined) return { value: agency.default, source: "agency", locked };
  return { value: DEFINITIONS[key].jarvisDefault, source: "jarvis", locked };
}

export class ManagedSettings {
  private userValues: Record<string, SettingValue>;

  constructor(
    private agency: AgencySettings,
    private readonly userFile: string,
    private readonly onChange: (key: SettingKey) => void = () => {},
  ) {
    this.userValues = readUserValues(userFile);
  }

  /** Nouveau bloc `settings` de l'agence (appel d'initialisation, issue #100). */
  setAgency(agency: AgencySettings): void {
    this.agency = agency;
  }

  get(key: SettingKey): ResolvedSetting {
    return resolveSetting(key, this.agency[key], this.userValues[key]);
  }

  getBoolean(key: SettingKey): boolean {
    return this.get(key).value === true;
  }

  getString(key: SettingKey): string {
    const value = this.get(key).value;
    return typeof value === "string" ? value : "";
  }

  getList(key: SettingKey): readonly string[] {
    const value = this.get(key).value;
    return Array.isArray(value) ? (value as readonly string[]) : [];
  }

  list(): readonly ManagedSettingView[] {
    return (Object.keys(SETTING_DEFINITIONS) as SettingKey[]).map((key) => ({
      key,
      ...this.get(key),
    }));
  }

  /** Enregistre le choix de l'utilisateur ; refusé si le réglage est verrouillé ou mal typé. */
  set(key: string, value: unknown): ResolvedSetting {
    if (!isSettingKey(key)) throw new Error(`Réglage inconnu : ${key}`);
    if (this.agency[key]?.locked === true) {
      throw new Error(`Le réglage ${key} est verrouillé par l'agence.`);
    }
    if (!isValidSettingValue(key, value)) throw new Error(`Valeur invalide pour ${key}.`);
    this.userValues = { ...this.userValues, [key]: value };
    writeUserValues(this.userFile, this.userValues);
    this.onChange(key);
    return this.get(key);
  }
}

function readUserValues(path: string): Record<string, SettingValue> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const values: Record<string, SettingValue> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (isSettingKey(key) && isValidSettingValue(key, value)) values[key] = value;
    }
    return values;
  } catch {
    return {};
  }
}

function writeUserValues(path: string, values: Record<string, SettingValue>): void {
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(values, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, path);
}

/** Empty, or a server address of one of these schemes, without credentials in it. */
function isServerUrl(value: unknown, protocols: readonly string[]): boolean {
  if (value === "") return true;
  if (typeof value !== "string" || value.length > 500) return false;
  try {
    const url = new URL(value);
    return (
      protocols.includes(url.protocol) && url.hostname !== "" && !url.username && !url.password
    );
  } catch {
    return false;
  }
}
