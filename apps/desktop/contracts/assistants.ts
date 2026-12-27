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
  /** Test set (A3, issue #94): typical requests and what a good answer does, 5 at most. */
  readonly trials?: readonly AssistantTrialCase[];
}

export interface AssistantTrialCase {
  readonly request: string;
  readonly expected?: string;
}

/** How it runs. It can only narrow what the conversation already allows. */
export interface AssistantTechnicalSheet {
  /** `provider/model`; ignored when the agency does not allow that model. */
  readonly model?: string;
  readonly thinking?: AssistantThinking;
  /** Tools it may use; absent: the conversation's tools. */
  readonly tools?: readonly string[];
  /**
   * Folders it may write in, relative to the conversation's folder or absolute (issue #99). Only
   * those inside a folder the conversation already grants count; absent: the conversation's.
   */
  readonly folders?: readonly string[];
  /** Hosts its tools may reach (`example.com`, `*.example.com`); absent: the conversation's. */
  readonly network?: readonly string[];
  readonly budget?: AssistantBudget;
}

/** Spending caps; reaching one stops the turn and tells the user (issue #99). */
export interface AssistantBudget {
  /** Tokens of one turn: the request and everything the agent does for it. */
  readonly turnTokens?: number;
  /** Cost of one turn, in dollars as the model catalogue prices it. */
  readonly turnCost?: number;
  /** Cost since the assistant was activated in the conversation, in dollars. */
  readonly conversationCost?: number;
}

export interface AssistantDefinition {
  readonly id: string;
  readonly version: number;
  /**
   * Shipped with Jarvis, brought by an installed package, provided by the agency's configuration
   * (locked: the user can narrow it, never widen it), or written by the user.
   */
  readonly origin: "builtin" | "package" | "agency" | "user";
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

/** A saved version of a user assistant (A3): every save is kept, a restore saves anew. */
export interface AssistantVersionInfo {
  readonly version: number;
  /** ISO date of the save. */
  readonly savedAt: string;
}

/** Everything the workshop (Settings › Assistants) shows. */
export interface AssistantWorkshopState {
  readonly assistants: readonly AssistantDefinition[];
  /** Drafts written by the guided interview, waiting for review. */
  readonly drafts: readonly AssistantDefinition[];
  /** The version Jarvis or a package ships, for assistants the user replaced. */
  readonly shipped: Readonly<Record<string, number>>;
  readonly errors: readonly { readonly file: string; readonly error: string }[];
}

/** The first answer of one assistant version to one trial request, without tools. */
export interface AssistantTrialResult {
  readonly text: string;
  readonly error?: string;
}
