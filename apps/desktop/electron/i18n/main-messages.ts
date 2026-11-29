/**
 * Texts the main process shows itself (native dialogs, notifications, menus), issue #9.
 *
 * The renderer has its own catalogs (src/i18n); these few strings live apart because the main
 * process cannot import React code. French is the default (decision D2); the renderer reports the
 * language it shows through `setUiLocale`, and the test harness forces English with
 * `JARVIS_UI_LOCALE=en`. tests/unit/main-copy.spec.ts keeps new dialogs from bypassing this file.
 */
const en = {
  "dialog.mcpLink.message": "Open this MCP sign-in link yourself",
  "dialog.mcpLink.detail": "{reason} Check the link before you open it:\n\n{url}",
  "dialog.mcpLink.browserFailed": "Jarvis could not open your browser.",
  "dialog.mcpLink.copy": "Copy link",
  "dialog.close": "Close",
  "dialog.later": "Later",
  "dialog.ok": "OK",
  "dialog.openFolder.title": "Open workspace folder",
  "dialog.attachFiles.title": "Attach files",
  "dialog.localConfigInvalid": "The local configuration is invalid and was ignored.",
  "update.available.message": "Version {latest} is available.",
  "update.available.detail": "You have {current}. Update source: sicDANGBE/jarvis.",
  "update.download": "Download",
  "update.prepare": "Prepare update",
  "update.ready.title": "Jarvis update ready",
  "update.ready.message": "Install version {latest} and restart?",
  "update.ready.detail":
    "The download has been verified. Your previous application will be retained. Sessions and model credentials remain in their existing locations.",
  "update.install": "Install and restart",
  "update.upToDate": "Jarvis is up to date.",
  "update.upToDate.detail": "You have {current}, the latest release.",
  "update.checkFailed": "Could not check for updates right now.",
  "update.notification.title": "Jarvis update available",
  "update.notification.body":
    "Version {latest} is available (you have {current}). Click to view the release.",
  "menu.file": "File",
  "menu.edit": "Edit",
  "menu.view": "View",
  "menu.help": "Help",
  "menu.checkForUpdates": "Check for Updates…",
  "menu.newThread": "New Thread",
  "menu.newWindow": "New Window",
  "menu.openFolder": "Open Folder…",
  "menu.reload": "Reload",
  "menu.forceReload": "Force Reload",
  "menu.undo": "Undo",
  "menu.redo": "Redo",
  "menu.cut": "Cut",
  "menu.copy": "Copy",
  "menu.paste": "Paste",
  "menu.selectAll": "Select All",
  "menu.resetZoom": "Actual Size",
  "menu.zoomIn": "Zoom In",
  "menu.zoomOut": "Zoom Out",
  "menu.fullscreen": "Toggle Full Screen",
  "menu.devTools": "Toggle Developer Tools",
  "menu.quit": "Quit Jarvis",
  "menu.closeWindow": "Close Window",
  "secret.message": "The agent wants to use the secret “{secret}”.",
  "secret.detail":
    "Tool: {tool}\nProject: {project}\n\nThe value is placed in the tool when it runs: the agent never sees it, and it is masked in the results.",
  "secret.deny": "Deny",
  "secret.once": "Allow once",
  "secret.session": "Allow for this discussion",
  "secret.project": "Allow for this project",
  "notification.finished": "Agent finished responding",
  "notification.error": "Error: {message}",
  "notification.warning": "Warning: {message}",
  "notification.needsInput": "Needs your input",
  "notification.untitled": "Jarvis discussion",
  "runCommand.message": "Run this command proposed by the agent?",
  "runCommand.detail":
    "Folder: {cwd}\n\n{command}\n\nIt runs with your rights; its exit code and output go back to the agent.",
  "runCommand.run": "Run",
  "runCommand.cancel": "Cancel",
} as const;

export type MainMessageKey = keyof typeof en;

const fr: Record<MainMessageKey, string> = {
  "dialog.mcpLink.message": "Ouvrez vous-même ce lien de connexion MCP",
  "dialog.mcpLink.detail": "{reason} Vérifiez le lien avant de l'ouvrir :\n\n{url}",
  "dialog.mcpLink.browserFailed": "Jarvis n'a pas pu ouvrir votre navigateur.",
  "dialog.mcpLink.copy": "Copier le lien",
  "dialog.close": "Fermer",
  "dialog.later": "Plus tard",
  "dialog.ok": "OK",
  "dialog.openFolder.title": "Ouvrir un dossier de travail",
  "dialog.attachFiles.title": "Joindre des fichiers",
  "dialog.localConfigInvalid": "La configuration locale est invalide et a été ignorée.",
  "update.available.message": "La version {latest} est disponible.",
  "update.available.detail": "Vous avez la {current}. Source des mises à jour : sicDANGBE/jarvis.",
  "update.download": "Télécharger",
  "update.prepare": "Préparer la mise à jour",
  "update.ready.title": "Mise à jour de Jarvis prête",
  "update.ready.message": "Installer la version {latest} et redémarrer ?",
  "update.ready.detail":
    "Le téléchargement a été vérifié. L'application précédente est conservée. Les sessions et les identifiants des modèles restent où ils sont.",
  "update.install": "Installer et redémarrer",
  "update.upToDate": "Jarvis est à jour.",
  "update.upToDate.detail": "Vous avez la {current}, la dernière version.",
  "update.checkFailed": "Impossible de rechercher les mises à jour pour le moment.",
  "update.notification.title": "Mise à jour de Jarvis disponible",
  "update.notification.body":
    "La version {latest} est disponible (vous avez la {current}). Cliquez pour voir la version.",
  "menu.file": "Fichier",
  "menu.edit": "Édition",
  "menu.view": "Affichage",
  "menu.help": "Aide",
  "menu.checkForUpdates": "Rechercher des mises à jour…",
  "menu.newThread": "Nouvelle discussion",
  "menu.newWindow": "Nouvelle fenêtre",
  "menu.openFolder": "Ouvrir un dossier…",
  "menu.reload": "Recharger",
  "menu.forceReload": "Forcer le rechargement",
  "menu.undo": "Annuler",
  "menu.redo": "Rétablir",
  "menu.cut": "Couper",
  "menu.copy": "Copier",
  "menu.paste": "Coller",
  "menu.selectAll": "Tout sélectionner",
  "menu.resetZoom": "Taille réelle",
  "menu.zoomIn": "Zoom avant",
  "menu.zoomOut": "Zoom arrière",
  "menu.fullscreen": "Plein écran",
  "menu.devTools": "Outils de développement",
  "menu.quit": "Quitter Jarvis",
  "menu.closeWindow": "Fermer la fenêtre",
  "secret.message": "L'agent veut utiliser le secret « {secret} ».",
  "secret.detail":
    "Outil : {tool}\nProjet : {project}\n\nLa valeur sera placée dans l'outil au moment de l'exécuter : l'agent ne la voit pas, et elle est masquée dans les résultats.",
  "secret.deny": "Refuser",
  "secret.once": "Autoriser une fois",
  "secret.session": "Autoriser pour cette discussion",
  "secret.project": "Autoriser pour ce projet",
  "notification.finished": "Jarvis a fini de répondre",
  "notification.error": "Erreur : {message}",
  "notification.warning": "Attention : {message}",
  "notification.needsInput": "Votre réponse est attendue",
  "notification.untitled": "Discussion Jarvis",
  "runCommand.message": "Exécuter cette commande proposée par l'agent ?",
  "runCommand.detail":
    "Dossier : {cwd}\n\n{command}\n\nElle s'exécute avec vos droits ; son code retour et sa sortie sont renvoyés à l'agent.",
  "runCommand.run": "Exécuter",
  "runCommand.cancel": "Annuler",
};

const CATALOGS = { en, fr } as const;
export type MainLocale = keyof typeof CATALOGS;

let current: MainLocale = process.env.JARVIS_UI_LOCALE === "en" ? "en" : "fr";

/** Follows the language the renderer shows; anything but English reads French (decision D2). */
export function setMainLocale(locale: string): boolean {
  const next: MainLocale = locale === "en" || locale.startsWith("en-") ? "en" : "fr";
  const changed = next !== current;
  current = next;
  return changed;
}

export function mainLocale(): MainLocale {
  return current;
}

export function mainT(key: MainMessageKey, params: Record<string, string | number> = {}): string {
  return CATALOGS[current][key].replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
