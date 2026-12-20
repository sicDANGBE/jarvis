/*
 * The workshop's form (A3, issue #94): an assistant's two sheets as editable text. Lists are one
 * item per line. The main process validates what is saved; this only reshapes.
 */
import type { AssistantDefinition, AssistantThinking } from "../../../contracts/assistants";
import type { LocalizedText } from "../../../contracts/packages";

export interface AssistantTrialRow {
  readonly request: string;
  readonly expected: string;
}

export interface AssistantForm {
  readonly id: string;
  readonly nameFr: string;
  readonly nameEn: string;
  readonly icon: string;
  readonly reasonFr: string;
  readonly reasonEn: string;
  readonly mission: string;
  readonly whenToCall: string;
  readonly outOfScope: string;
  readonly instructions: string;
  readonly deliverables: string;
  readonly tone: string;
  readonly successCriteria: string;
  readonly model: string;
  readonly thinking: AssistantThinking | "";
  readonly tools: readonly string[];
  /** Restrictions (issue #99) : dossiers d'écriture, hôtes, plafonds (texte du champ). */
  readonly folders: readonly string[];
  readonly network: readonly string[];
  readonly turnTokens: string;
  readonly turnCost: string;
  readonly conversationCost: string;
  readonly trials: readonly AssistantTrialRow[];
}

export const MAX_TRIALS = 5;

export const emptyAssistantForm: AssistantForm = {
  id: "",
  nameFr: "",
  nameEn: "",
  icon: "",
  reasonFr: "",
  reasonEn: "",
  mission: "",
  whenToCall: "",
  outOfScope: "",
  instructions: "",
  deliverables: "",
  tone: "",
  successCriteria: "",
  model: "",
  thinking: "",
  tools: [],
  folders: [],
  network: [],
  turnTokens: "",
  turnCost: "",
  conversationCost: "",
  trials: [],
};

const fr = (text: LocalizedText) => (typeof text === "string" ? text : text.fr);
const en = (text: LocalizedText) => (typeof text === "string" ? "" : (text.en ?? ""));
const lines = (items: readonly string[]) => items.join("\n");

export function assistantToForm(assistant: AssistantDefinition): AssistantForm {
  const { business, technical } = assistant;
  return {
    id: assistant.id,
    nameFr: fr(assistant.name),
    nameEn: en(assistant.name),
    icon: assistant.icon ?? "",
    reasonFr: fr(business.reason),
    reasonEn: en(business.reason),
    mission: business.mission,
    whenToCall: lines(business.whenToCall),
    outOfScope: lines(business.outOfScope),
    instructions: business.instructions,
    deliverables: lines(business.deliverables),
    tone: business.tone ?? "",
    successCriteria: lines(business.successCriteria),
    model: technical.model ?? "",
    thinking: technical.thinking ?? "",
    tools: technical.tools ?? [],
    folders: technical.folders ?? [],
    network: technical.network ?? [],
    turnTokens: technical.budget?.turnTokens?.toString() ?? "",
    turnCost: technical.budget?.turnCost?.toString() ?? "",
    conversationCost: technical.budget?.conversationCost?.toString() ?? "",
    trials: (business.trials ?? []).map((trial) => ({
      request: trial.request,
      expected: trial.expected ?? "",
    })),
  };
}

const split = (text: string) =>
  text
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
const localized = (frText: string, enText: string): LocalizedText =>
  enText.trim() ? { fr: frText.trim(), en: enText.trim() } : { fr: frText.trim() };

/** The JSON sent to the main process; its version is set there. */
export function formToAssistant(form: AssistantForm): Record<string, unknown> {
  const trials = form.trials
    .filter((trial) => trial.request.trim())
    .map((trial) =>
      trial.expected.trim()
        ? { request: trial.request.trim(), expected: trial.expected.trim() }
        : { request: trial.request.trim() },
    );
  const clean = (items: readonly string[]) => items.map((item) => item.trim()).filter(Boolean);
  const tools = clean(form.tools);
  const folders = clean(form.folders);
  const network = clean(form.network);
  // A comma is accepted as the decimal separator; the main process rejects what is not a number.
  const amount = (text: string) => Number(text.trim().replace(",", "."));
  const budget = Object.fromEntries(
    (["turnTokens", "turnCost", "conversationCost"] as const)
      .filter((key) => form[key].trim())
      .map((key) => [key, amount(form[key])]),
  );
  return {
    id: form.id.trim(),
    version: 1,
    name: localized(form.nameFr, form.nameEn),
    ...(form.icon.trim() ? { icon: form.icon.trim() } : {}),
    business: {
      reason: localized(form.reasonFr, form.reasonEn),
      mission: form.mission.trim(),
      whenToCall: split(form.whenToCall),
      outOfScope: split(form.outOfScope),
      instructions: form.instructions.trim(),
      deliverables: split(form.deliverables),
      ...(form.tone.trim() ? { tone: form.tone.trim() } : {}),
      successCriteria: split(form.successCriteria),
      ...(trials.length > 0 ? { trials } : {}),
    },
    technical: {
      ...(form.model.trim() ? { model: form.model.trim() } : {}),
      ...(form.thinking ? { thinking: form.thinking } : {}),
      ...(tools.length > 0 ? { tools } : {}),
      ...(folders.length > 0 ? { folders } : {}),
      ...(network.length > 0 ? { network } : {}),
      ...(Object.keys(budget).length > 0 ? { budget } : {}),
    },
  };
}

/** A readable id from a name: "Comptes rendus" → "comptes-rendus". */
export function idFromName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}
