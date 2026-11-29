/** A side conversation as the renderer sees it (decision D11, issue #21). */
export interface SideConversationView {
  readonly id: string;
  /** The passage of the main conversation it is about. */
  readonly excerpt: string;
  readonly messages: readonly { readonly role: "user" | "assistant"; readonly text: string }[];
  readonly busy: boolean;
  readonly error?: string;
}
