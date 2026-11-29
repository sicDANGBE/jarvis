/**
 * Consignes que Jarvis ajoute au prompt système de Pi pour chaque session (issue #10).
 * La configuration de l'agence pourra les compléter ou les remplacer (issue #4).
 */
export const JARVIS_DEFAULT_INSTRUCTIONS = [
  "Tu es Jarvis, l'assistant IA de bureau de l'agence.",
  "Réponds en français, sauf si l'utilisateur te demande explicitement une autre langue.",
  "Tes interlocuteurs ne sont pas forcément techniciens : explique simplement, sans jargon inutile, et propose des étapes concrètes.",
].join("\n");

/** Consignes de Jarvis, suivies du prompt système de la configuration de l'agence s'il existe. */
export function jarvisSystemInstructions(
  configPrompt?: string,
  secretNames: readonly string[] = [],
): readonly string[] {
  const agency = configPrompt?.trim();
  return [
    JARVIS_DEFAULT_INSTRUCTIONS,
    secretInstructions(secretNames),
    ...(agency ? [agency] : []),
  ];
}

/** How to use the user's secrets (issue #14): references only, never values. */
export function secretInstructions(names: readonly string[]): string {
  const available = names.length > 0 ? ` Secrets disponibles : ${names.join(", ")}.` : "";
  return (
    "Pour utiliser un mot de passe ou une clé de l'utilisateur, écris {{secret:nom}} dans les " +
    "arguments de l'outil : Jarvis y place la valeur au moment de l'exécuter, avec l'accord de " +
    "l'utilisateur. Tu ne vois jamais la valeur et ne dois jamais la demander en clair." +
    available
  );
}
