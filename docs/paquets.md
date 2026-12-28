# Paquets

Jarvis reste simple : le socle contient les discussions, les fichiers, les modèles, les demandes
d'accord et l'utilisation. Le reste s'ajoute à la carte, depuis **Réglages > Paquets**
([décision D22](decisions.md#d22--paquets)).

| Origine             | Contenu                                                                                                                              | Réseau   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| Fonctions de Jarvis | Terminal, revue, worktrees, SSH, navigateur, diagrammes, documents, messagerie ; livrées avec l'application, un interrupteur chacune | Aucun    |
| Paquets disponibles | Livrés dans l'AppImage (`resources/catalog`) ou dans les dossiers de `packages.catalogs`                                             | Aucun    |
| Dossier ou archive  | Un paquet de votre poste ; archive `.tgz` telle que `npm pack` la produit                                                            | Aucun    |
| Dépôt Git           | `https://…`, cloné par `git` sans exécuter ses scripts, après accord de la passerelle réseau                                         | Ce dépôt |

Le catalogue livré contient **Git** (indexer, valider, envoyer après accord, récupérer, branches),
**GitHub** (demandes de fusion et issues, avec `gh`), **Contexte et consommation**, **Trace des réponses**
et **Relecture de demande de fusion**. Seul le panneau Git est en français pour le moment.

Une nouvelle installation démarre avec le socle seul et propose la page Paquets. Une mise à jour ne
retire aucune fonction.

## Installer

1. Jarvis copie le paquet dans une zone d'attente et le **lit sans l'exécuter**.
2. Un écran montre ce qu'il ajoute, ce à quoi il accède et d'où il vient.
3. Après votre accord, il est placé dans `~/.config/Jarvis/agent/packages` et activé partout ou dans
   un seul dossier. Une installation qui échoue laisse l'ancienne version en place.

Un paquet doit arriver **déjà construit**, dépendances comprises : Jarvis n'appelle jamais `npm`. Les
modules que Pi fournit aux extensions (`@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`,
`@earendil-works/pi-tui`, `typebox`) sont toujours disponibles et n'ont pas à être inclus.

> Un paquet exécute du code avec vos droits. Les accès déclarés vous informent ; ils n'isolent pas le
> paquet. Les protections restent la passerelle réseau (process main), les demandes d'accord et le bac
> à sable des commandes de l'agent.

Un paquet qui lance un programme réseau doit le faire passer par la passerelle de Jarvis, dont
l'adresse (un proxy HTTP local) est dans la variable `JARVIS_NETWORK_PROXY` : l'utilisateur est alors
averti et ses réglages s'appliquent. Le paquet Git le fait pour HTTPS et SSH.

## Activer par dossier

Pi lit deux fichiers : `~/.config/Jarvis/agent/settings.json` (partout) et `.pi/settings.json` dans le
dossier du projet. L'interrupteur « Tous les dossiers » écrit dans le premier, ceux des dossiers dans
le second. Un paquet désactivé n'est pas chargé : ni outil, ni commande, ni prompt n'arrive au modèle.

## Écrire un paquet

Partez du [paquet modèle](../examples/packages/modele) : une extension, une compétence et la clé
`jarvis`. Aucune construction n'est nécessaire, Pi charge le TypeScript directement.

```json
{
  "name": "mon-paquet",
  "version": "1.0.0",
  "pi": { "extensions": ["./index.ts"], "skills": ["./skills"] },
  "jarvis": {
    "title": { "fr": "Mon paquet", "en": "My package" },
    "description": { "fr": "Ce qu'il fait, en une phrase." },
    "category": "code",
    "minVersion": "1.0.0",
    "access": { "files": "read", "network": ["api.exemple.fr"], "programs": ["git"], "secrets": [] }
  }
}
```

- **`pi`** est le format de Pi ; un paquet Pi sans clé `jarvis` s'installe aussi, avec la mention
  « accès non déclarés ».
- **`category`** : `code`, `documents`, `data`, `tracking` ou `other`.
- **`access`** : `files` vaut `none`, `read` ou `write` ; `network` liste des hôtes (`*.exemple.fr`
  accepté) ; `programs` les commandes lancées ; `secrets` les noms attendus dans le coffre-fort.
- **`assistants`** nomme un dossier du paquet qui contient des assistants, un fichier JSON chacun
  ([format](assistants.md#format-a1-livré)). Un paquet peut ne livrer que des assistants : c'est ce
  que produit l'export de l'atelier (Réglages › Assistants). Activé partout, il les ajoute à ceux de
  Jarvis ; au même identifiant, celui du paquet remplace celui de Jarvis et celui de l'utilisateur
  remplace les deux.
- Le [schéma JSON](exemples/jarvis-package.schema.json) décrit le fichier ; une clé `jarvis` inconnue ou
  mal typée est refusée, avec la raison.

Pour un panneau latéral, voir les [extensions avec vue](../examples/desktop-extensions/README.md). Un
paquet qui les utilise doit inclure `@jarvis/extension-ui` et Chord dans son fichier construit, comme
le fait [`build-catalog.mjs`](../apps/desktop/scripts/build-catalog.mjs).

## Proposer une bibliothèque

### Outils proposés par l'agence

La configuration de l'agence peut proposer des paquets d'outils dans `tools.suggested` :

```json
"tools": {
  "allowed": ["read", "write", "edit", "office_*", "outils_jira_*"],
  "suggested": [
    {
      "id": "@agence/outils-jira",
      "label": { "fr": "Jira", "en": "Jira" },
      "description": "Lire et commenter les tickets de l'agence.",
      "source": { "kind": "git", "url": "https://git.agence.fr/outils-jira.git" }
    }
  ]
}
```

Ils apparaissent dans Réglages › Paquets, groupe « Proposés par l'agence », pour tous les
utilisateurs, et s'installent en un clic pour tous les projets. L'`id` doit être le nom du paquet
(`package.json`). Pensez à lister ses outils dans `allowed` si la liste existe.

Un paquet proposé se retire aussi en un clic (bouton Retirer du même groupe).

### Serveurs MCP de l'agence

La configuration de l'agence peut aussi proposer des serveurs MCP prêts à l'emploi (`mcpServers`,
issue #34) :

```json
"mcpServers": [
  {
    "id": "docs",
    "label": { "fr": "Documentation", "en": "Docs" },
    "url": "https://mcp.agence.fr/docs",
    "headers": { "Authorization": "Bearer {{secret:docs-token}}" },
    "secrets": [{ "name": "docs-token", "label": { "fr": "Jeton", "en": "Token" } }]
  },
  { "id": "fichiers", "label": "Fichiers", "command": "npx", "args": ["-y", "serveur-fichiers"] }
]
```

Ils apparaissent dans Réglages › Paquets, groupe « Serveurs MCP de l'agence », pour tous les
utilisateurs. Un clic les écrit dans le `mcp.json` global ; les identifiants déclarés dans
`secrets` sont saisis une fois, gardés dans le coffre et liés à ce serveur. Retirer le serveur
laisse le secret dans le coffre (Réglages › Coffre), réutilisé s'il est réinstallé.

### Catalogue

Un catalogue est un dossier qui contient un sous-dossier par paquet. Ajoutez son chemin absolu au
réglage `packages.catalogs` de la [configuration](exploitation.md#configuration-locale-de-développement),
par exemple un partage monté. Les paquets apparaissent dans « Disponibles » ; une version différente
de celle installée est proposée en mise à jour.
