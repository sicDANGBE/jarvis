/**
 * Carnet de leçons (A5, issue #96) : ce qu'un assistant a appris des réactions de l'utilisateur.
 * Un carnet par personne (il vit sur son poste), une liste de leçons par assistant.
 */

/** Au plus trois leçons proposées par réflexion. */
export const MAX_LESSONS_PER_REFLECTION = 3;
/** Plafond du carnet injecté dans le contexte de l'assistant, en jetons (estimation). */
export const NOTEBOOK_TOKEN_BUDGET = 2000;
export const MAX_LESSON_TEXT = 400;
export const MAX_LESSONS_PER_ASSISTANT = 100;

export type LessonState = "proposed" | "accepted" | "retired";

export type LessonSource =
  | {
      readonly kind: "reaction";
      readonly missionId: string;
      readonly missionTitle: string;
      readonly runId: string;
      readonly reaction: "correct" | "redo" | "never";
    }
  | { readonly kind: "manual" }
  | { readonly kind: "merge"; readonly replaces: readonly string[] };

export interface Lesson {
  readonly id: string;
  readonly assistantId: string;
  readonly text: string;
  readonly state: LessonState;
  readonly source: LessonSource;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Version de l'assistant dans laquelle un administrateur a inscrit la leçon. */
  readonly promotedVersion?: number;
}

/** La réflexion qui suit une réaction : en cours, faite (n leçons), ou en échec. */
export interface Reflection {
  readonly runId: string;
  readonly status: "running" | "done" | "failed" | "skipped";
  readonly at: string;
  readonly error?: string;
}

export interface NotebookState {
  readonly lessons: readonly Lesson[];
  readonly reflections: readonly Reflection[];
  /** Fusions en cours, par assistant. */
  readonly merging: readonly string[];
  readonly budget: number;
}

export type LessonAction = "accept" | "refuse" | "retire" | "restore" | "remove" | "promote";

export interface LessonUpdate {
  readonly id: string;
  readonly action: LessonAction | "edit";
  readonly text?: string;
}

/** Estimation grossière, sans tokenizer : environ quatre caractères par jeton. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function acceptedTokens(lessons: readonly Lesson[], assistantId: string): number {
  return lessons
    .filter((lesson) => lesson.assistantId === assistantId && lesson.state === "accepted")
    .reduce((sum, lesson) => sum + estimateTokens(lesson.text) + 2, 0);
}
