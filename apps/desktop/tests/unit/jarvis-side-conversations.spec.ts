import { expect, test } from "@playwright/test";

import {
  MAX_EXCERPT_LENGTH,
  SideConversations,
  sideConversationPrompt,
} from "../../electron/jarvis/side-conversations";

test.describe("conversations annexes", () => {
  test("amorce la session avec l'extrait, sans outils, et garde l'échange", async () => {
    const prompts: string[] = [];
    const asked: string[] = [];
    const side = new SideConversations(
      (systemPrompt) => {
        prompts.push(systemPrompt);
        return Promise.resolve({
          ask: (question: string) => {
            asked.push(question);
            return Promise.resolve(`Réponse à : ${question}`);
          },
          dispose: () => undefined,
        });
      },
      () => ["Consignes de Jarvis"],
    );
    const view = await side.start("x".repeat(MAX_EXCERPT_LENGTH + 50), "Pourquoi ?");
    expect(view.excerpt).toHaveLength(MAX_EXCERPT_LENGTH);
    const next = await side.ask(view.id, "Et ensuite ?");
    expect(next.messages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
    ]);
    // One session for the whole side conversation.
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("aucun fichier ni outil");
    side.close(view.id);
    await expect(side.ask(view.id, "encore")).rejects.toThrow(/fermée/);
    expect(sideConversationPrompt([], "extrait")).toContain("<extrait>\nextrait\n</extrait>");
  });

  test("une erreur du modèle s'affiche sans perdre la question", async () => {
    const side = new SideConversations(
      () =>
        Promise.resolve({
          ask: () => Promise.reject(new Error("Modèle indisponible")),
          dispose: () => undefined,
        }),
      () => [],
    );
    const view = await side.start("passage", "Question");
    expect(view).toMatchObject({ busy: false, error: "Modèle indisponible" });
    expect(view.messages).toEqual([{ role: "user", text: "Question" }]);
  });
});
