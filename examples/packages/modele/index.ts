import { Type } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const countWords = (text: string): number => text.split(/\s+/).filter(Boolean).length;

/** Une extension Pi ordinaire : un outil pour le modèle, une commande pour vous. */
export default function modele(pi: ExtensionAPI): void {
  pi.registerTool({
    name: "compter_mots",
    label: "Compter les mots",
    description: "Compte les mots d'un texte.",
    parameters: Type.Object({ texte: Type.String({ description: "Le texte à mesurer." }) }),
    execute: async (_id, { texte }) => ({
      content: [{ type: "text", text: `${countWords(texte)} mots` }],
      details: undefined,
    }),
  });
  pi.registerCommand("mots", {
    description: "Compte les mots du texte qui suit la commande",
    handler: async (args, ctx) => {
      ctx.ui.notify(`${countWords(args)} mots`, "info");
    },
  });
}
