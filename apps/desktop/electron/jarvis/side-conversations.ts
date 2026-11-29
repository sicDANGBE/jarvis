/**
 * Conversations annexes (décision D11, issue #21).
 *
 * Une question posée « à côté » sur un passage de la discussion : une session Pi en mémoire, sans
 * outils (donc sans accès aux fichiers du dossier), amorcée avec l'extrait. La discussion
 * principale n'est pas touchée ; la réintégration se fait côté interface, par un message explicite
 * que l'utilisateur envoie. Rien n'est enregistré sur le disque.
 */
import { randomUUID } from "node:crypto";

import type { SideConversation } from "@jarvis/pi-sdk-driver";

import type { SideConversationView } from "../../contracts/side-conversation";

export const MAX_EXCERPT_LENGTH = 8000;
const MAX_QUESTION_LENGTH = 4000;
const MAX_OPEN = 8;

export function sideConversationPrompt(base: readonly string[], excerpt: string): string {
  return [
    ...base,
    "Tu réponds dans une conversation annexe, ouverte sur un passage d'une discussion. Tu n'as " +
      "accès à aucun fichier ni outil : appuie-toi sur l'extrait et sur tes connaissances, " +
      "réponds simplement et brièvement.",
    `<extrait>\n${excerpt}\n</extrait>`,
  ].join("\n\n");
}

interface Entry {
  view: SideConversationView;
  conversation: SideConversation | undefined;
}

export class SideConversations {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly create: (systemPrompt: string) => Promise<SideConversation>,
    private readonly basePrompt: () => readonly string[],
  ) {}

  async start(excerpt: string, question: string): Promise<SideConversationView> {
    const trimmed = excerpt.trim().slice(0, MAX_EXCERPT_LENGTH);
    if (!trimmed) throw new Error("Sélectionnez un passage de la discussion.");
    while (this.entries.size >= MAX_OPEN) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.close(oldest);
    }
    const id = randomUUID();
    this.entries.set(id, {
      view: { id, excerpt: trimmed, messages: [], busy: false },
      conversation: undefined,
    });
    return this.ask(id, question);
  }

  async ask(id: string, question: string): Promise<SideConversationView> {
    const entry = this.entries.get(id);
    if (!entry) throw new Error("Conversation annexe fermée.");
    const text = question.trim().slice(0, MAX_QUESTION_LENGTH);
    if (!text) throw new Error("Posez une question.");
    if (entry.view.busy) throw new Error("Une réponse est déjà en cours.");
    entry.view = {
      ...entry.view,
      busy: true,
      messages: [...entry.view.messages, { role: "user", text }],
    };
    delete (entry.view as { error?: string }).error;
    try {
      entry.conversation ??= await this.create(
        sideConversationPrompt(this.basePrompt(), entry.view.excerpt),
      );
      const answer = await entry.conversation.ask(text);
      entry.view = {
        ...entry.view,
        busy: false,
        messages: [...entry.view.messages, { role: "assistant", text: answer }],
      };
    } catch (error) {
      entry.view = { ...entry.view, busy: false, error: (error as Error).message };
    }
    return entry.view;
  }

  close(id: string): void {
    this.entries.get(id)?.conversation?.dispose();
    this.entries.delete(id);
  }

  dispose(): void {
    for (const id of [...this.entries.keys()]) this.close(id);
  }
}
