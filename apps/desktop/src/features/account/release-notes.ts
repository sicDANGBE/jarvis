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
    version: "1.1.0",
    date: "2026-12-17",
    items: {
      fr: [
        "Jarvis fonctionne seul, sans serveur ni Internet : vous administrez vos réglages.",
        "Nouvelle interface, plus sobre : une seule barre de titre, sessions sur une ligne, actions de l'agent repliées.",
        "Réglages › Apparence : couleur, polices, tailles, disposition, préréglages à exporter et importer.",
        "Réglages › Paquets : activez les fonctions dont vous avez besoin, ajoutez les vôtres.",
        "Seuls les modèles de vos fournisseurs apparaissent, et vous choisissez lesquels.",
        "Réglages › Réseau : Internet en entier, ou site par site.",
        "Réglages › Application : ouvrez d'autres dossiers aux commandes de l'agent, en lecture ou en écriture.",
        "Les commandes de l'agent voient mieux le poste (journaux, paquets, noms des fichiers de votre dossier personnel) et, avec votre accord à chaque fois, peuvent s'exécuter sur le poste lui-même.",
        "Onglet Document : une vraie suite bureautique, hors ligne. Ouvrez et modifiez vos documents Word, Excel et PowerPoint dans Jarvis ; l'agent les remplit sous vos yeux et les exporte en PDF.",
        "Le navigateur intégré garde vos connexions, et Réglages › Réseau reprend celles de votre navigateur (Chrome, Edge, Brave, Firefox…), site par site.",
        "Un clic sur la jauge de contexte montre ce qui le remplit, source par source, et compacte la discussion sans vous empêcher d'écrire.",
        "Accessibilité : réponses annoncées aux lecteurs d'écran, demandes d'accord au clavier, textes plus contrastés, et raccourcis clavier à votre main (Réglages › Raccourcis clavier).",
        "Réglages › SSH : vos hôtes SSH se consultent, s'ajoutent et se modifient dans un formulaire, avec un test de connexion ; les boutons réduire et agrandir de la fenêtre répondent de nouveau sous Linux.",
        "Les longues discussions se résument d'elles-mêmes, en arrière-plan, au-delà de 400 000 jetons (Réglages › Application) ; le panneau latéral se redimensionne sur toute sa hauteur et la frise de navigation de la discussion est plus lisible.",
        "Assistants : tapez /assistant serveurs (ou documents, tableurs, developpement) pour confier la discussion à un assistant métier, qui suit ses consignes et n'utilise que ses outils ; /assistant off rend la main à Jarvis.",
        "Assistants : tapez @serveurs en tête de message, ou choisissez l'assistant à côté du modèle. Quand une demande relève d'un assistant, Jarvis vous propose de le lui confier ; Réglages › Application permet de le laisser passer la main directement, ou de ne jamais le faire, en général ou assistant par assistant.",
        "Atelier d'assistants (Réglages › Assistants) : créez un assistant en répondant aux questions de Jarvis ou en remplissant ses deux fiches, essayez-le sur son jeu d'essai à côté de la version en service, revenez à une version précédente, exportez-le en paquet ou importez-en un.",
        "Missions (Réglages › Missions) : confiez un travail régulier à un ou plusieurs assistants, à la main, à heure fixe ou à l'arrivée d'un fichier dans un dossier ; réagissez à chaque compte rendu (Valider, Corriger, Refaire, Ne plus faire ceci) et suivez taux de validation et coût dans son tableau de bord, gardé sur le poste.",
        "Carnet des assistants : après une correction, Jarvis propose au plus trois leçons, que vous acceptez, modifiez ou refusez ; les leçons acceptées guident l'assistant la fois suivante (Réglages › Assistants › Carnet).",
        "Mises à jour : Jarvis propose lui-même ses nouvelles versions, depuis Internet quand il y a accès, sinon depuis le serveur de mise à jour de l'agence. Chaque version est signée et vérifiée avant d'être installée ; « Mettre à jour et redémarrer » dans À propos, la version précédente reste gardée.",
        "Mode équipe : une demande qui touche plusieurs métiers est partagée entre les assistants, chacun dans son fil sous la discussion et avec ses seuls outils ; une relecture finale vérifie l'ensemble avant la réponse de Jarvis. Jarvis vous montre le plan d'abord, ou tapez /equipe suivi de votre demande.",
        "Premier lot d'assistants : Serveurs, Documents, Tableurs et Développement sont revus (outils au plus juste, jeu d'essai de cinq cas) ; deux nouveaux arrivent, @schemas pour les schémas draw.io et @recherche pour retrouver et synthétiser l'information de vos dossiers en citant les sources (les documents numérisés attendront l'OCR).",
        "Limites des assistants (Réglages › Assistants) : réservez un assistant à certains dossiers et à certains sites, et donnez-lui un budget en jetons ou en dollars, par tour ou par discussion ; une écriture ou un site hors limites est refusé et signalé, et Jarvis arrête le tour dès que le budget est atteint.",
        "Dictée : un micro dans le champ de saisie transcrit votre voix, que vous relisez avant d'envoyer. Réglez le service dans Réglages › Voix : par tranches (/v1/audio/transcriptions, par exemple Whisper sur vLLM) ou en continu (/v1/realtime, Voxtral Realtime sur vLLM), le texte s'affichant alors pendant que vous parlez.",
        "Lecture à voix haute : un bouton « Lire » sous chaque réponse la fait lire par le service de synthèse vocale réglé dans Réglages › Voix (Piper ou Kokoro, par défaut le serveur de la dictée), sans le code ni les liens ; un nouveau clic l'arrête aussitôt.",
        "Reconnaissance de texte : Jarvis lit les images et les documents numérisés (factures, courriers, photos) par le service d'OCR réglé dans Réglages › Reconnaissance de texte (olmOCR sur le serveur de l'agence, ou Mistral OCR). L'agent a un outil pour les lire, et un modèle qui ne voit pas les images en reçoit le texte.",
        "Discussions : marquez-en une comme non lue, masquez-la une heure, un jour, une semaine ou jusqu'à sa réponse ; Ctrl+K cherche aussi dans le texte de toutes vos discussions, Ctrl+H retrouve vos brouillons et rouvre les discussions fermées, et une discussion peut s'ouvrir dans sa propre fenêtre, rouverte au démarrage suivant. Le choix du modèle commence par vos favoris et vos derniers choix.",
        "Veilles : Jarvis suit seul un travail long (envoi, script, export). Il se réveille quand un journal signale une erreur, quand plus rien ne bouge ou quand le travail se termine, réagit et vous rend compte, pour une durée limitée ; vous voyez chaque veille au-dessus du champ de saisie et l'arrêtez d'un clic. Vos accords restent nécessaires ; au départ, vous pouvez autoriser d'avance une commande de réparation précise, valable seulement pendant la veille.",
        "Missions : déclenchez-les selon une expression cron ou sur un événement d'un serveur MCP (nouveau mail, nouveau ticket), et faites lancer un script dans le bac à sable ou une commande, avec votre accord sur l'action complète.",
        "/objectif : l'agent travaille jusqu'à ce qu'un relecteur juge l'objectif atteint, dans un budget de passages et de coût.",
        "Un démarrage sur cinquante environ pouvait s'arrêter aussitôt : corrigé.",
        "Utilisation par jour, modèle et projet, avec une alerte au seuil de votre choix.",
        "Le moteur de l'agent (Pi) passe en version 1.10 : catalogue de modèles à jour, et Jarvis retire les en-têtes par lesquels Pi se signale à certains fournisseurs.",
        "Jarvis passe à Electron 45 (Chromium et Node.js à jour, correctifs de sécurité suivis) ; coller une image dans la zone de saisie passe par le collage natif.",
      ],
      en: [
        "Jarvis runs on its own, without a server or the Internet: you administer its settings.",
        "New, quieter interface: a single title bar, one-line threads, the agent's actions folded.",
        "Settings › Appearance: colour, fonts, sizes, layout, presets to export and import.",
        "Settings › Packages: turn on the functions you need, add your own.",
        "Only your providers' models show, and you choose which ones.",
        "Settings › Network: the whole Internet, or one site at a time.",
        "Settings › Application: open more folders to the agent's commands, to read or to write.",
        "The agent's commands see more of the computer (logs, packages, the names of your home folder's files) and, with your approval each time, can run on the computer itself.",
        "Document tab: a real office suite, offline. Open and edit your Word, Excel and PowerPoint documents in Jarvis; the agent fills them in before your eyes and exports them as PDF.",
        "The built-in browser keeps your sign-ins, and Settings › Network brings over those of your own browser (Chrome, Edge, Brave, Firefox…), one site at a time.",
        "A click on the context gauge shows what fills it, source by source, and compacts the thread without stopping you from writing.",
        "Accessibility: replies announced to screen readers, approval requests from the keyboard, higher-contrast text, and keyboard shortcuts of your own (Settings › Keyboard shortcuts).",
        "Settings › SSH: view, add and edit your SSH hosts in a form, with a connection test; the window's minimize and maximize buttons work again on Linux.",
        "Long conversations summarize themselves, in the background, past 400,000 tokens (Settings › Application); the side panel resizes along its full height and the conversation's navigation rail is easier to read.",
        "Assistants: type /assistant serveurs (or documents, tableurs, developpement) to hand the conversation to a business assistant that follows its instructions and uses only its tools; /assistant off hands it back to Jarvis.",
        "Assistants: type @serveurs at the start of a message, or choose the assistant next to the model. When a request fits an assistant, Jarvis offers to hand it over; Settings › Application lets it hand over directly, or never, in general or per assistant.",
        "Assistants workshop (Settings › Assistants): create an assistant by answering Jarvis's questions or by filling in its two sheets, try it on its test set next to the version in service, go back to an earlier version, export it as a package or import one.",
        "Missions (Settings › Missions): hand regular work to one or more assistants, started by hand, on a schedule or when a file arrives in a folder; react to each report (Validate, Correct, Redo, Never do this again) and follow the validation rate and cost on its dashboard, kept on this computer.",
        "Assistants' notebook: after a correction, Jarvis proposes up to three lessons that you accept, edit or refuse; accepted lessons guide the assistant next time (Settings › Assistants › Notebook).",
        "Updates: Jarvis offers its new versions itself, from the Internet when it can reach it, otherwise from the agency's update server. Each version is signed and verified before it is installed; « Update and restart » in About, the previous version is kept.",
        "Team mode: a request that spans several areas is shared out among the assistants, each in its own thread under the conversation and with its own tools only; a final review checks the whole before Jarvis answers. Jarvis shows you the plan first, or type /equipe followed by your request.",
        "First lot of assistants: Servers, Documents, Spreadsheets and Development are revised (tools kept to what they need, a five-case test set); two new ones arrive, @schemas for draw.io diagrams and @recherche to find and summarise the information in your folders, citing the sources (scanned documents will wait for OCR).",
        "Assistant limits (Settings › Assistants): keep an assistant to some folders and some sites, and give it a budget in tokens or dollars, per turn or per conversation; a write or a site outside its limits is refused and reported, and Jarvis stops the turn as soon as the budget is reached.",
        "Dictation: a microphone in the message field transcribes your voice, which you review before sending. Set the service in Settings › Voice: in slices (/v1/audio/transcriptions, for instance Whisper on vLLM) or continuously (/v1/realtime, Voxtral Realtime on vLLM), the text then appearing while you speak.",
        "Reading aloud: a “Read aloud” button under each answer has it read by the speech service set in Settings › Voice (Piper or Kokoro, by default the dictation server), without its code or links; click again to stop at once.",
        "Text recognition: Jarvis reads images and scanned documents (invoices, letters, photos) through the OCR service set in Settings › Text recognition (olmOCR on the agency's server, or Mistral OCR). The agent has a tool to read them, and a model that cannot see images receives their text.",
        "Threads: mark one as unread, hide it for an hour, a day, a week or until it answers; Ctrl+K also searches the text of all your threads, Ctrl+H finds your drafts and reopens closed threads, and a thread can open in its own window, brought back at the next start. The model menu starts with your favorites and your last choices.",
        "Watches: Jarvis follows a long job on its own (upload, script, export). It wakes up when a log reports an error, when nothing moves any more or when the job ends, reacts and reports, for a limited time; you see each watch above the message field and stop it with one click. Your approvals are still needed; at the start, you can approve one exact repair command in advance, valid only while the watch lasts.",
        "Missions: start them on a cron schedule or on an event from an MCP server (a new mail, a new ticket), and have them run a script in the sandbox or a command, once you approve the full action.",
        "/objectif: the agent works until a reviewer says the objective is reached, within a budget of steps and cost.",
        "About one start in fifty could stop at once: fixed.",
        "Usage per day, model and project, with an alert at the threshold you choose.",
        "The agent engine (Pi) moves to version 1.10: an up-to-date model catalogue, and Jarvis removes the headers by which Pi announces itself to some providers.",
        "Jarvis moves to Electron 45 (current Chromium and Node.js, security fixes tracked); pasting an image into the composer uses the native paste.",
      ],
    },
  },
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
