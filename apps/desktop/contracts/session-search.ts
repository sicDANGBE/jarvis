/** A thread found by the search of titles and contents (issue #86). */
export interface SessionSearchHit {
  readonly workspaceId: string;
  readonly sessionId: string;
  readonly title: string;
  readonly updatedAt: string;
  readonly archived: boolean;
  /** Every word of the query is in the title. */
  readonly inTitle: boolean;
  /** The passage of the conversation that matched, when found in the content. */
  readonly snippet?: string;
}
