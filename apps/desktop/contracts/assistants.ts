/*
 * Assistants (decision D25, issue #92): a business capability, active only when needed, with a
 * business sheet and a technical sheet. Shared by main and renderer.
 */
import type { LocalizedText } from "./packages";

export const assistantThinkingLevels = ["off", "minimal", "low", "medium", "high"] as const;
export type AssistantThinking = (typeof assistantThinkingLevels)[number];

/** What the assistant is for, in the business's words. */
export interface AssistantBusinessSheet {
  readonly reason: LocalizedText;
  readonly mission: string;
  /** Requests it is meant for; also what recognition reads (A2). */
  readonly whenToCall: readonly string[];
  readonly outOfScope: readonly string[];
  readonly instructions: string;
  readonly deliverables: readonly string[];
  readonly tone?: string;
  readonly successCriteria: readonly string[];
}

/** How it runs. It can only narrow what the conversation already allows. */
export interface AssistantTechnicalSheet {
  /** `provider/model`; ignored when the agency does not allow that model. */
  readonly model?: string;
  readonly thinking?: AssistantThinking;
  /** Tools it may use; absent: the conversation's tools. */
  readonly tools?: readonly string[];
}

export interface AssistantDefinition {
  readonly id: string;
  readonly version: number;
  /** Shipped with Jarvis, or written by the user. */
  readonly origin: "builtin" | "user";
  readonly name: LocalizedText;
  readonly icon?: string;
  readonly business: AssistantBusinessSheet;
  readonly technical: AssistantTechnicalSheet;
}

/** What the renderer lists. */
export interface AssistantSummary {
  readonly id: string;
  readonly version: number;
  readonly origin: AssistantDefinition["origin"];
  readonly name: LocalizedText;
  readonly icon?: string;
  readonly reason: LocalizedText;
  readonly whenToCall: readonly string[];
  readonly model?: string;
  readonly tools?: readonly string[];
}

export interface AssistantCatalog {
  readonly assistants: readonly AssistantSummary[];
  /** The assistant active in the session asked about, if any. */
  readonly activeId?: string;
  /** Files that could not be read, with why. */
  readonly errors: readonly { readonly file: string; readonly error: string }[];
}
