import type { AppLocale } from "../../i18n";

/**
 * Release notes shipped with the application (issue #49), newest first. Write one entry for each
 * release, in French and English; « Nouveautés » shows them once after an update.
 */
export interface ReleaseNote {
  readonly version: string;
  readonly date: string;
  readonly items: Readonly<Record<AppLocale, readonly string[]>>;
}

export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    version: "1.0.6",
    date: "2026-11-29",
    items: {
      fr: [
        "Menu du compte : utilisation, aide, nouveautés, tutoriel, langue et paramètres.",
        "Repères à droite de la conversation, avec les statistiques de chaque tour au survol.",
        "Réglages › Application : tableau des outils de l'agent et des logiciels du poste.",
        "Transparence de la fenêtre lisible sous Linux.",
        "Projets pour regrouper des dossiers, conversations annexes et commandes proposées exécutables.",
        "Connexion par l'annuaire de l'agence (Keycloak), coffre-fort de secrets chiffré.",
      ],
      en: [
        "Account menu: usage, help, what's new, tutorial, language and settings.",
        "Markers on the right of the conversation, with each turn's statistics on hover.",
        "Settings › Application: the agent's tools and the programs on this computer.",
        "Window transparency readable on Linux.",
        "Projects to group folders, side conversations and runnable proposed commands.",
        "Sign-in with the agency directory (Keycloak), encrypted secrets vault.",
      ],
    },
  },
];
