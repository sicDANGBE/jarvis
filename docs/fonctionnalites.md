# Fonctionnalités

Inventaire de ce qui existe dans le code aujourd'hui, écran par écran. Légende :

- ✅ **Opérationnel** : branché et utilisable dans l'application ;
- 🧱 **Socle non branché** : code présent et testé, mais aucun écran ni flux ne l'appelle ;
- 📐 **Spécifié** : décrit dans la [spécification](specification.md), sans code.

> **Langue de l'interface.** Le **français est la langue par défaut** (décision D2), quelle que
> soit la langue du système ; l'anglais reste proposé dans **Apparence** (le chinois a été retiré).
> Tous les écrans passent par les catalogues
> ([`fr.ts`](../apps/desktop/src/i18n/messages/fr.ts), [`en.ts`](../apps/desktop/src/i18n/messages/en.ts)),
> et le test `renderer-copy` refuse un nouveau texte en dur. Les dialogues natifs, notifications
> et menus du process main suivent la langue de l'interface
> ([`main-messages.ts`](../apps/desktop/electron/i18n/main-messages.ts), garde `main-copy`). Les
> libellés anglais cités ci-dessous sont ceux de la version anglaise.

## Structure générale de la fenêtre

| Zone                                                       | Contenu                                                                                                  | État |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---- |
| Barre latérale                                             | Dossiers (« workspaces »), fils de conversation, accès aux tâches, compétences, extensions, réglages.    | ✅   |
| Centre                                                     | Fil de conversation ou écran secondaire (nouveau fil, tâches, réglages…).                                | ✅   |
| Panneau latéral (« side panel »)                           | Atelier : fichiers, navigateur, diagrammes draw.io, terminal, revue des modifications, vues d'extension. | ✅   |
| Palette de commandes                                       | Recherche floue des actions et des fils.                                                                 | ✅   |
| Icône persistante dans la barre système, briefing du matin | —                                                                                                        | 📐   |

Les vues principales sont définies dans
[`contracts/desktop-state.ts`](../apps/desktop/contracts/desktop-state.ts) : `threads`,
`new-thread`, `scheduled`, `skills`, `extensions`, `settings`.

> **Mise en page (issues #66 à #68).** Une seule barre de titre : sous Linux, les boutons de fenêtre
> flottent au bout de la première barre de chaque écran. Les sessions tiennent sur une ligne ; point
> plein, l'agent travaille ; point creux, une réponse reste à lire. Dans la conversation, les actions
> terminées qui se suivent se replient en une ligne (« 2 fichiers lus, 1 commande ») ; un échec reste
> visible. L'heure de chaque étape se lit à gauche quand la fenêtre est assez large.

## Barre latérale et fils de conversation

Code : [`src/features/threads`](../apps/desktop/src/features/threads).

| Fonctionnalité                                                                                                                                                  | État |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| Ouvrir un dossier local comme espace de travail ; retirer un dossier (sans supprimer ses fichiers)                                                              | ✅   |
| Projets (issue #19) : créer un projet depuis le menu d'un dossier, y rattacher ou en retirer des dossiers, renommer, supprimer (dossiers et discussions gardés) | ✅   |
| Tri de la barre latérale par date, par dossier ou par projet (« Sans projet » pour le reste), choix mémorisé (issue #20)                                        | ✅   |
| Fils groupés par dossier, fils épinglés et récents, tri par activité                                                                                            | ✅   |
| Actions sur un fil : renommer, épingler, archiver ou restaurer, marquer comme lu, ajouter une tâche planifiée, copier l'identifiant de session                  | ✅   |
| Non lu, masquer, recherche, brouillons, fenêtres détachées, modèles favoris (issue #86) : voir l'encadré ci-dessous                                             | ✅   |
| Ouvrir le dossier du fil dans un éditeur détecté ou dans le gestionnaire de fichiers                                                                            | ✅   |
| Changement rapide de fil (sélecteur et raccourcis)                                                                                                              | ✅   |
| Découverte des sessions Pi existantes du dossier (celles du dossier de l'agent de Jarvis depuis l'issue #2)                                                     | ✅   |
| Worktrees Git : créer un fil dans un worktree isolé (« Worktree », « Fork environment »)                                                                        | ✅   |
| Espaces de travail distants via SSH (alias de `~/.ssh/config`, dossier Linux absolu)                                                                            | ✅   |
| Personnalisation de la barre latérale (regroupement)                                                                                                            | ✅   |
| Bloc utilisateur en bas de la barre latérale : prénom, rôle ou forfait, accès aux réglages (en mode local, l'utilisateur du poste)                              | ✅   |
| Menu du compte (issue #49) : Paramètres, Raccourcis clavier, Utilisation, Langue, Aide, Tutoriel, Nouveautés, En savoir plus ; souris et clavier                | ✅   |

> **Discussions (issue #86).** Le menu d'une discussion la **marque comme non lue** (point dans la
> barre latérale jusqu'à son ouverture) ou la **masque** 1 heure, 1 jour, 1 semaine ou **jusqu'à
> sa réponse** (nouvelle activité) ; les discussions masquées sont rangées dans « Masquées », et
> l'ouvrir ou « Afficher à nouveau » la fait revenir. Non lu et masqué survivent au redémarrage
> (`threadMarksBySession` dans `ui-state.json`). La palette (`Ctrl+K`) cherche aussi, au-delà de
> deux lettres, dans le **texte des conversations** de tous les dossiers, archives comprises, sans
> tenir compte de la casse ni des accents, et montre le passage trouvé ; la recherche lit les
> fichiers de session Pi sur le poste et rien n'est envoyé. Une discussion avec un **brouillon**
> non envoyé l'affiche à la place de l'heure ; `Ctrl+H` (raccourci modifiable) liste les brouillons
> et les **discussions fermées** (archivées), qu'un choix rouvre. Le sélecteur de modèle place en
> tête les **favoris** (étoile) puis les cinq derniers choisis, gardés sur le poste. « Ouvrir dans
> une nouvelle fenêtre » détache une discussion ; les fenêtres détachées ouvertes à la fermeture
> de Jarvis reviennent au démarrage suivant, à leur place (`detached-windows.json` dans le dossier
> de données de Jarvis).

> **Menu du compte (issue #49).** Un clic (ou `Entrée`) sur le bloc utilisateur ouvre le menu ;
> flèches, `Début`, `Fin` et `Échap` au clavier. **Utilisation** additionne les réponses des
> sessions Pi enregistrées sur le poste (aujourd'hui, 7 et 30 jours, par modèle : réponses, jetons,
> cache, coût), par projet et par jour, signale les modèles sans tarif et prévient au-delà d'un seuil
> quotidien choisi (issue #77) ; rien n'est envoyé. **Nouveautés** affiche les notes de version embarquées
> ([`release-notes.ts`](../apps/desktop/src/features/account/release-notes.ts)) et s'ouvre seule
> une fois après une mise à jour (jamais à la première installation ; version vue dans
> `~/.config/Jarvis/last-version.json`). **En savoir plus** donne les versions (Jarvis, Pi,
> Electron, Chromium, Node.js) et la licence ; **Aide** et **Tutoriel** (4 étapes) sont des textes
> embarqués, sans accès réseau.

Pour SSH, l'authentification passe par OpenSSH en mode `BatchMode` (clés déjà configurées) ; Node
et Pi doivent être installés sur la machine distante, où Jarvis installe un petit hôte
(`~/.local/share/jarvis-host`). Détails : [ssh-workspaces.md](ssh-workspaces.md).

## Nouveau fil

Code : [`new-thread-view.tsx`](../apps/desktop/src/features/threads/new-thread-view.tsx).

| Fonctionnalité                                                                    | État |
| --------------------------------------------------------------------------------- | ---- |
| Choix du dossier, du modèle, du niveau de raisonnement et des options d'extension | ✅   |
| Titre du fil généré automatiquement après le premier échange                      | ✅   |
| Choix du réseau au premier lancement : réseau local ou Internet (issue #63)       | ✅   |
| Indication d'aide quand aucun fournisseur de modèle n'est connecté                | ✅   |

## Conversation

> **Validation des actions (issue #53).** Sous le champ de saisie, « Validation » choisit le mode de
> la discussion : Lecture seule, Demander (défaut), Personnalisé, Approbation automatique (un modèle relecteur
> décide et ne vous sollicite que s'il doute, #54), Accès complet. En « Demander », chaque action qui n'est pas une lecture (commande, écriture, outil MCP)
> attend votre accord : une fois, toujours pour cet outil dans la discussion, toujours cette
> commande exacte, ou refus (l'agent voit pourquoi). Certaines actions sont toujours refusées
> (fichiers de Jarvis, `sudo`) ou toujours demandées (hooks git, CI, `AGENTS.md`, tâches
> planifiées), quel que soit le mode.

> **Repères de navigation (issue #24).** À partir de deux messages, un trait par message de
> l'utilisateur s'affiche à droite du fil, à la hauteur où se trouve ce message. Au survol : le
> début du message et les statistiques du tour (modèle, durée jusqu'à la dernière réponse, jetons
> en entrée et en sortie, cache lu et écrit, appels d'outils, coût s'il est connu). Les chiffres
> sont relus dans la session Pi à chaque survol, donc à jour pendant un tour en cours. Un clic
> ramène le fil sur le message. Les traits sont posés sur une piste où une bande montre la partie
> du fil à l'écran ; le message en cours de lecture est surligné, deux boutons vont au message
> précédent ou suivant, et les flèches du clavier passent d'un trait à l'autre.

> **Exécuter une commande proposée (issue #23, mode développeur).** Un bloc `bash`, `sh` ou
> `shell` d'une réponse porte un bouton **Exécuter**. Jarvis demande confirmation (commande et
> dossier affichés), l'exécute dans le dossier de la discussion (`bash -lc`, 2 minutes au plus),
> puis envoie à l'agent le code retour et la fin de la sortie (8 000 caractères), secrets du
> coffre masqués. Le process main refuse cette exécution sans mode développeur. La trace dans le
> journal d'audit viendra avec l'issue #31.

> **Conversations annexes (issue #21, décision D11).** Sur un passage sélectionné de la
> discussion, **Demander à côté** ouvre un panneau où l'on pose des questions à une session sans
> outils (donc sans accès aux fichiers du dossier), amorcée avec l'extrait. La discussion
> principale n'est pas modifiée. **Réintégrer** met l'échange, sous forme de message explicite,
> dans le champ de saisie de la discussion principale ; l'utilisateur le relit et l'envoie. Une
> conversation annexe n'en ouvre pas d'autre. Rien n'est enregistré sur le disque.

> **Fin de tour expliquée (issue #52).** Une réponse arrêtée à la limite de longueur affiche
> « Réponse interrompue » avec **Continuer** ; une fenêtre de contexte pleine (le modèle n'a rien
> pu produire) affiche « La discussion est trop longue pour le modèle » avec **Compacter la
> discussion**. Un tour terminé sans aucune réponse affiche « Jarvis n'a pas répondu » avec
> **Relancer** ; un tour en erreur affiche l'erreur avec **Réessayer**. Chaque tour est noté, sans
> contenu, dans `~/.config/Jarvis/logs/turns.log`.
>
> **Barre sous le champ de saisie (issue #26).** Modèle, niveau de raisonnement, jauge de contexte
> (détail au survol : contexte, cache, quotas du fournisseur), pièce jointe et envoi. Au-delà de
> 70 % de la fenêtre de contexte, la part utilisée s'affiche à côté de la jauge ; au-delà de 90 %,
> un bouton **Compacter** lance `/compact`.
>
> **Panneau « Contexte » (issue #82).** Un clic sur la jauge ouvre le détail : répartition du
> contexte par source (instructions système, mémoire `AGENTS.md`, compétences, outils, résumé des
> échanges compactés, messages, sorties d'outils, pièces jointes), dont la somme est exactement le
> nombre de la jauge (chaque part est estimée à 4 caractères par jeton, puis ramenée au total
> mesuré par le modèle) ; jetons d'entrée, de sortie, de cache lu et écrit par tour et pour la
> discussion, avec la différence entre contexte et cache cumulé expliquée ; contexte brut
> (instructions, outils déclarés, messages ; images résumées) et export JSON, les valeurs du
> coffre masquées ; **Compacter en arrière-plan** : un message envoyé pendant la compaction part
> dès qu'elle se termine, au lieu d'être refusé.
>
> **Compaction automatique.** Une discussion se résume d'elle-même, en arrière-plan, dès que son
> contexte dépasse **400 000 jetons** (réglage `context.compactionThreshold`, Réglages › Application
> › « Résumer la discussion au-delà de » : 100k, 200k, 400k, 800k ou la limite propre au modèle) ;
> un modèle à la fenêtre plus petite se résume avant de la remplir, comme le prévoit Pi. Une réserve
> par modèle écrite dans les réglages de Pi (`compaction.modelOverrides`) reste prioritaire, et
> l'agence peut imposer le seuil. La jauge indique le seuil effectif.

Code : [`src/features/conversation`](../apps/desktop/src/features/conversation).

| Fonctionnalité                                                                                              | État |
| ----------------------------------------------------------------------------------------------------------- | ---- |
| Envoi de messages, réponse en flux, rendu Markdown (GFM), coloration syntaxique                             | ✅   |
| Bouton « Copier » sur chaque bloc de code                                                                   | ✅   |
| `Entrée` envoie ; `Maj+Entrée` et l'`Entrée` du pavé numérique ajoutent une ligne                           | ✅   |
| Consignes de Jarvis ajoutées au prompt système : réponses en français par défaut                            | ✅   |
| Bouton « Stop » qui interrompt l'exécution en cours                                                         | ✅   |
| File de messages : écrire pendant que l'agent travaille, modifier ou retirer un message en attente          | ✅   |
| Pièces jointes (fichiers, images collées ou glissées), aperçu des images                                    | ✅   |
| Commandes `/` : commandes de Pi, des extensions et des compétences (activables dans les réglages)           | ✅   |
| Mentions de fichiers du dossier dans le compositeur                                                         | ✅   |
| Sélecteur de modèle et de niveau de raisonnement par fil                                                    | ✅   |
| Jauge de contexte et d'usage (tokens en entrée et sortie, cache, coût, expiration du cache)                 | ✅   |
| Panneau « Contexte » : répartition par source, contexte brut, export JSON, compaction en arrière-plan (#82) | ✅   |
| Affichage des appels d'outils, de leurs sorties et des images produites                                     | ✅   |
| Recherche dans le fil                                                                                       | ✅   |
| Repères à droite du fil, un par message, avec statistiques du tour au survol                                | ✅   |
| Bifurquer (« fork ») la conversation à partir d'un message                                                  | ✅   |
| Naviguer dans l'arbre de la session (branches de l'historique Pi), avec résumé personnalisable              | ✅   |
| Carte « fichiers modifiés pendant ce tour », avec accès à la revue                                          | ✅   |
| Cartes et cartes épinglées ajoutées par une extension (`jarvis.card`, `jarvis.pin`)                         | ✅   |
| Brouillons conservés par fil, y compris à la fermeture de la fenêtre                                        | ✅   |
| Commandes Pi réservées au terminal : refusées avec un message explicite                                     | ✅   |

### Outils que l'agent reçoit de Jarvis

| Extension intégrée   | Outils                                                                                                              | État |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- | ---- |
| Thread orchestration | `create_child_thread`, `list_threads`, `read_thread`, `send_message_to_thread`, `archive_child_threads`             | ✅   |
| Scheduled tasks      | `create_scheduled_task`, `list_scheduled_tasks`, `update_scheduled_task`                                            | ✅   |
| Watches              | `start_watch`, `list_watches`, `stop_watch` (décision D26)                                                          | ✅   |
| Built-in browser     | `browser_open`, `browser_read`, `browser_click`, `browser_fill` (#28)                                               | ✅   |
| Diagrams (draw.io)   | `drawio_open`, `drawio_export` (#29)                                                                                | ✅   |
| Office suite         | `office_convert` : PDF, DOCX, ODT, XLSX, ODS, PPTX, ODP, HTML, texte, avec LibreOffice (#30)                        | ✅   |
| Office suite         | `office_open`, `office_read`, `office_run`, `office_export` : éditeurs ONLYOFFICE hors ligne (#81)                  | ✅   |
| Text recognition     | `ocr_read` : texte d'une image ou d'un PDF numérisé, par le service d'OCR réglé ([ocr.md](ocr.md), #45)             | ✅   |
| Mail and calendar    | `mail_search`, `mail_read`, `mail_draft` ; `mail_send` et `calendar_propose` après accord ; `calendar_events` (#51) | ✅   |

Ces extensions se désactivent pour toute l'application dans **Skills and extensions**.

### Assistants (décision D25, issue #92)

Un assistant prend la discussion en main pour un métier précis. `/assistant` liste les assistants
disponibles ; `/assistant serveurs` (identifiant ou nom, sans casse ni accents) active
l'assistant, `/assistant off` rend la main à Jarvis. Tant qu'il est actif :

- son nom reste affiché au-dessus du champ de saisie (« Assistant : Serveurs ») ;
- sa **fiche métier** (raison, mission, quand l'appeler, hors périmètre, consignes, livrables, ton,
  critères de réussite) s'ajoute au prompt système à chaque tour ;
- sa **fiche technique** restreint les outils proposés au modèle, et tout autre appel est refusé ;
  elle choisit le modèle et le niveau de raisonnement si l'agence les permet ; elle n'ajoute
  jamais d'outil ni de droit ;
- le choix est enregistré dans la discussion : il suit la branche, survit à la réouverture et à la
  compaction, et chaque changement est noté dans le journal d'activité.

**Activation (issue #93).** Trois façons d'appeler un assistant :

- `@serveurs …` en tête de message : le menu `@` propose les assistants en premier ; l'assistant
  prend la main et le reste du message lui est envoyé (sans la mention) ;
- le **sélecteur d'assistant**, à côté du modèle sous le champ de saisie : « Jarvis » (aucun
  assistant) ou l'un des assistants ;
- la **reconnaissance** : sans assistant actif, le modèle voit un catalogue court (une ligne par
  assistant : identifiant, raison, trois cas d'appel) et un outil `propose_assistant`. Selon le
  réglage `assistants.recognition` (Réglages › Application › Assistants, verrouillable par
  l'agence) :
  - **Proposer** (défaut) : une fenêtre demande « Confier cette demande à l'assistant … ? » ; un
    refus garde Jarvis, et l'assistant n'est plus proposé dans cette discussion ;
  - **Déléguer** : l'assistant prend la main directement, la notice et le nom au-dessus du champ de
    saisie l'indiquent ;
  - **Jamais** : ni catalogue ni outil ; seul l'utilisateur appelle un assistant.

  Le choix se règle aussi assistant par assistant (`assistants.recognitionByAssistant`,
  `identifiant=mode`). Une fois l'assistant accepté, ses consignes et ses outils s'appliquent dès
  l'appel suivant du même tour.

**Atelier (issue #94).** Réglages › Assistants (aussi dans la barre latérale) :

- « Créer avec Jarvis » ouvre un entretien guidé (`/atelier`) qui produit un brouillon des deux
  fiches ;
- l'éditeur modifie les deux fiches et le jeu d'essai (5 cas au plus) ;
- « Essayer le jeu d'essai » montre côte à côte la nouvelle version et celle en service, sans aucun
  outil ;
- chaque enregistrement crée une version, toutes sont gardées et peuvent être restaurées ;
- « Exporter » produit un paquet `.tgz`, et « Importer… » lit un `.json` ou un `.tgz` sans rien
  exécuter. Un paquet peut livrer des assistants (`jarvis.assistants`).

**Premier lot (issue #97).** Livrés avec Jarvis (`resources/assistants`), chacun avec ses deux
fiches, une liste d'outils au plus juste et un jeu d'essai de cinq cas :

| Assistant                                 | Outils                                                                                                                                                                            |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Serveurs** (`@serveurs`)                | `read`, `ls`, `find`, `grep`, `bash`, `host_command` (pas d'outil d'écriture ; `host_command` demande un accord à chaque fois, sauf réparation accordée d'avance pour une veille) |
| **Documents** (`@documents`)              | `read`, `write`, `edit`, `ls`, `find`, `office_open`, `office_read`, `office_run`, `office_export`, `office_convert`                                                              |
| **Tableurs** (`@tableurs`)                | les mêmes, plus `grep` et `bash` (calculs de contrôle sur les CSV)                                                                                                                |
| **Développement** (`@developpement`)      | `read`, `write`, `edit`, `ls`, `find`, `grep`, `bash`                                                                                                                             |
| **Schémas** (`@schemas`)                  | `read`, `write`, `edit`, `ls`, `find`, `drawio_open`, `drawio_export`                                                                                                             |
| **Recherche documentaire** (`@recherche`) | `read`, `ls`, `find`, `grep`, `office_open`, `office_read`, `ocr_read` (lecture seule)                                                                                            |

Un fichier JSON déposé dans `<userData>/assistants` ajoute un assistant, ou remplace celui livré au
même identifiant ; un fichier invalide est ignoré. Format, catalogue et suite (missions, carnet) :
[assistants.md](assistants.md).

**Mode équipe (issue #98).** Une demande qui touche plusieurs métiers est confiée à une équipe
d'assistants : Jarvis la découpe en 2 à 5 sous-tâches, chacune traitée par un assistant dans un fil
enfant de la discussion, avec ses seuls outils ; une relecture finale sans outil vérifie l'ensemble et
renvoie une fois ses remarques ; Jarvis assemble la réponse. La reconnaissance propose l'équipe (le
plan s'affiche avant tout travail) ; `/equipe <demande>` la demande directement. La carte de l'outil
montre l'avancement de chaque sous-tâche. Détails : [assistants.md](assistants.md#mode-équipe-a7-livré).

**Missions (issue #95).** Réglages › Missions (aussi dans la barre latérale) : un travail régulier
confié à un ou plusieurs assistants, lancé à la main, à heure fixe ou à l'arrivée d'un fichier dans
un dossier. Chaque traitement est une discussion en arrière-plan qui enchaîne les étapes et se
termine par un compte rendu. On y réagit (Valider, Corriger, Refaire, Ne plus faire ceci) depuis le
tableau de bord de la mission ou depuis la barre au-dessus du champ de saisie de la discussion. Le
tableau de bord montre les traitements, le taux de validation, le coût et la durée, calculés et
gardés sur le poste (`<userData>/missions.json`). Les missions tournent tant que Jarvis est ouvert.
Détails : [assistants.md](assistants.md#missions-a4-livrée).

**Automatisations et mode objectif (issue #84).** Une mission peut aussi partir d'une expression
cron ou d'un événement d'un serveur MCP (Jarvis appelle un outil à intervalle régulier et réagit
quand sa réponse change : nouveau mail, nouveau ticket), et son action peut être un script dans le
bac à sable ou une commande sur le poste, au lieu des étapes confiées à l'agent. À l'enregistrement,
Jarvis montre le déclencheur et l'action complète et attend l'accord de l'utilisateur ; accords et
traitements vont au journal d'activité. `/objectif <but>` fait travailler l'agent jusqu'à ce qu'un
relecteur juge l'objectif atteint, dans un budget de passages et de coût, avec pause, reprise et
abandon. Détails : [assistants.md](assistants.md#mode-objectif-issue-84).

**Sous-agents en arrière-plan (issue #88).** L'agent délègue une sous-tâche à un fil enfant qui
travaille en arrière-plan ; il continue pendant ce temps, en lance plusieurs à la fois, et reçoit
le compte rendu de chacun en message quand il termine. Deux niveaux d'imbrication au plus
(`subagents.maxDepth`). Une barre au-dessus du champ de saisie montre le coût, les jetons et le taux
de cache de chaque sous-agent, et ses demandes d'accord, auxquelles on répond sans quitter la
discussion. Détails : [assistants.md](assistants.md#sous-agents-en-arrière-plan-issue-88).

**Carnet (issue #96).** Après une réaction Corriger, Refaire ou Ne plus faire ceci, Jarvis propose
au plus trois leçons pour le carnet des assistants de la mission. On les accepte, les modifie ou
les refuse sous le traitement, ou dans Réglages › Assistants › Carnet, où l'on peut aussi écrire
une leçon, en retirer une, proposer une fusion au-delà du plafond d'environ 2 000 jetons et, en
administrateur, inscrire une leçon dans l'assistant. Seules les leçons acceptées entrent dans le
contexte de l'assistant. Détails : [assistants.md](assistants.md#carnet-a5-livré).

## Panneau latéral (atelier)

Code : [`src/features/workbench`](../apps/desktop/src/features/workbench).

| Outil              | Fonctionnalité                                                                                                                                                                                                                                                                                                                    | État |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| Fichiers           | Explorateur du dossier, ouverture et édition de fichiers, copie de chemin                                                                                                                                                                                                                                                         | ✅   |
| Terminal           | Terminal intégré (node-pty, xterm), plusieurs sessions, redémarrage ; shell configurable                                                                                                                                                                                                                                          | ✅   |
| Revue (« Review ») | Portées : non commité, indexé, non indexé, branche (depuis la base de fusion), dernier tour ; diff, arbre filtrable                                                                                                                                                                                                               | ✅   |
| Revue              | Indexer et désindexer un fichier (« Stage », « Unstage »), marquer un fichier comme relu                                                                                                                                                                                                                                          | ✅   |
| Captures de tour   | Arbres avant/après chaque tour de l'agent, dans un dépôt Git propre à Jarvis (sans toucher au dépôt de l'utilisateur)                                                                                                                                                                                                             | ✅   |
| Navigateur         | Navigateur intégré (#28) : page web dans le panneau, adresse, précédent/suivant, dernière action de l'agent affichée ; s'ouvre dès que l'agent agit ; connexions gardées et importables depuis le navigateur de l'utilisateur, site par site (#80) ; pour tous (hors mode développeur)                                            | ✅   |
| Diagramme          | Éditeur draw.io embarqué et hors ligne (#29) : diagramme `.drawio` du dossier de la discussion, enregistré à chaque modification, export SVG et PNG à côté ; s'ouvre quand l'agent ouvre un diagramme ; pour tous                                                                                                                 | ✅   |
| Document           | Suite bureautique ONLYOFFICE embarquée et hors ligne (#81) : documents Word, Excel, PowerPoint et OpenDocument, enregistrés à chaque modification au même format, export PDF ; s'ouvre quand l'agent ouvre un document                                                                                                            | ✅   |
| Messagerie         | Mails et agenda de l'utilisateur (#51, D20), à la manière de Thunderbird : dossiers, liste, recherche, lecture (non lu → lu), réponse et rédaction, envoi, brouillon dans le dossier Brouillons du serveur ; agenda par semaine (CalDAV) ; « Ouvrir dans Thunderbird » s'il est installé. Paquet intégré « Messagerie et agenda » | ✅   |
| Vues d'extension   | Panneaux fournis par une extension Pi, isolés dans une iframe sans réseau                                                                                                                                                                                                                                                         | ✅   |
| Disposition        | Onglets, largeur réglable sur toute la hauteur du bord (les vues natives — navigateur, diagramme, document — laissent la poignée libre et s'effacent pendant le glisser), disposition mémorisée par tâche                                                                                                                         | ✅   |

Les limites de la revue et des captures (nombre de fichiers, tailles, délais) sont détaillées dans
[architecture-ownership.en.md](architecture-ownership.en.md#review-and-captured-turns).

## Tâches planifiées

Code : [`src/features/scheduled-tasks`](../apps/desktop/src/features/scheduled-tasks),
[`electron/scheduled-tasks`](../apps/desktop/electron/scheduled-tasks).

| Fonctionnalité                                                                                                | État                                                                                            |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Planification : une fois, chaque jour, chaque semaine (jours choisis), à intervalle régulier ; fuseau horaire | ✅                                                                                              |
| Cible : nouveau fil dans un dossier, ou fil existant                                                          | ✅                                                                                              |
| Liste filtrable (actives, en pause, terminées), mise en pause, modification, suppression                      | ✅                                                                                              |
| Création par l'agent après un entretien avec l'utilisateur (outils ci-dessus)                                 | ✅                                                                                              |
| Exécution **uniquement quand l'application est ouverte**                                                      | ✅                                                                                              |
| Exécution application fermée par un daemon `systemd --user`                                                   | ✅ (#37 : réglage dans Réglages › Application, `--daemon --run-due`, repli application ouverte) |
| Démarrage à l'ouverture de session (autostart XDG, `--background`)                                            | 🧱 (fichier `.desktop` généré, option `--background` non gérée)                                 |
| Déclencheur `at-login` (briefing du matin)                                                                    | 📐                                                                                              |

### Veilles (décision D26)

Pour suivre un travail qui dure plus qu'une réponse, l'agent crée lui-même une **veille**
(`start_watch`), sans demander d'accord. Il termine sa réponse, puis Jarvis le réveille dans la même
discussion par un message « [Veille Jarvis] » qui dit ce qui s'est passé et rappelle la consigne.

| Déclencheur                                                                 | Exemple                              |
| --------------------------------------------------------------------------- | ------------------------------------ |
| `every_minutes` : à intervalle régulier (1 minute au moins)                 | Un point toutes les 20 minutes       |
| `contains` : un texte ajouté à un fichier, sans tenir compte des majuscules | « 502 », « terminé » dans un journal |
| `on_change` : un fichier ou un dossier apparaît, change ou disparaît        | Un export qui arrive                 |
| `quiet_minutes` : un fichier ou un dossier ne bouge plus                    | Un envoi bloqué                      |
| `pid` : la fin d'un processus                                               | La fin d'un script                   |

- Les déclencheurs se combinent. Ils sont vérifiés toutes les 5 secondes ; les réveils d'une veille
  sont espacés d'au moins 30 secondes, et ce qui arrive entre-temps, ou pendant une réponse, est
  regroupé.
- Une veille dure 4 heures par défaut, 24 au plus ; 5 par discussion. Elle se termine par un dernier
  point, ou dès que l'agent constate la fin du travail (`stop_watch`).
- Une barre au-dessus du champ de saisie montre chaque veille de la discussion, sa fin et son dernier
  réveil, avec un bouton **Arrêter**.
- Les veilles fonctionnent tant que Jarvis est ouvert et reprennent à sa réouverture si leur durée
  n'est pas écoulée. Elles suivent les fichiers et processus **de ce poste** : une discussion ouverte
  par SSH n'a pas ces outils.
- **Réparation accordée d'avance (décision D27).** Au lancement de la veille, l'agent peut proposer
  une commande de réparation, par exemple relancer l'envoi. Jarvis la montre en entier ; si vous
  l'autorisez, l'agent peut la lancer sans vous, 10 fois au plus, jusqu'à la fin de la veille. La
  barre la rappelle avec le nombre de lancements restants, et **Arrêter** retire l'accord. Toute
  autre commande attend votre accord ; fermer Jarvis ou modifier le script fait redemander.

Règles de sécurité : [securite.md](securite.md#veilles---décision-d26). Code :
[`watches.ts`](../apps/desktop/electron/jarvis/watches.ts),
[`watches-extension.ts`](../apps/desktop/electron/jarvis/watches-extension.ts),
[`watch-repairs.ts`](../apps/desktop/electron/jarvis/watch-repairs.ts).

## Compétences et extensions (« Skills and extensions »)

Code : [`src/features/extensions`](../apps/desktop/src/features/extensions).

| Fonctionnalité                                                                            | État |
| ----------------------------------------------------------------------------------------- | ---- |
| Liste des compétences (skills) et des extensions Pi chargées, avec compteurs et recherche | ✅   |
| Fiche détaillée d'une compétence ou d'une extension ; activation et désactivation         | ✅   |
| Recharger les extensions d'un dossier                                                     | ✅   |
| Notices et erreurs de chargement des extensions                                           | ✅   |
| Catalogue de plugins et de savoirs de l'agence, filtré par la configuration centrale      | 📐   |

## Réglages

Code : [`src/features/settings`](../apps/desktop/src/features/settings). Rubriques de navigation :

| Rubrique                                      | Contenu                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | État |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| General                                       | Portée des réglages de modèle (globale ou par dépôt), commandes `/` des compétences, shell du terminal                                                                                                                                                                                                                                                                                                                                                                     | ✅   |
| Appearance                                    | Préréglages (Sapin par défaut, Encre, Terre, Nuit, Lecture, Contraste élevé), enregistrables, exportables et importables (#70) ; langue, thème, palette, couleur d'accent corrigée pour rester lisible, teinte du fond, polices embarquées, tailles de l'interface, des discussions et du code, densité, largeur, détail du travail de l'agent, fil horodaté, animations (#69) ; transparence de la fenêtre (floutée sous macOS ; ailleurs, panneaux presque opaques, #48) | ✅   |
| Packages                                      | Fonctions de Jarvis à activer une par une, paquets installés et disponibles, installation depuis un dossier, une archive ou Git (#72 à #75) : voir [paquets.md](paquets.md)                                                                                                                                                                                                                                                                                                | ✅   |
| Notifications                                 | Fin de tâche en arrière-plan, échecs, demandes d'action ; accès aux notifications (écran pensé pour macOS)                                                                                                                                                                                                                                                                                                                                                                 | ✅   |
| Application                                   | Réglages administrés (accès Internet, envoi des traces) avec provenance et verrou ; formulaire de `jarvis-config.json` (tuiles, étiquettes, interrupteurs, listes ; JSON avancé), validé, réservé au développement et à l'administrateur, sauvegarde `.bak`, redémarrage ; tableau des outils de l'agent (outils de Pi et des extensions, état) et des logiciels du poste détectés sans réseau (navigateur, draw.io, trousseau, suite bureautique, git)                    | ✅   |
| SSH                                           | Hôtes de `~/.ssh/config` et des fichiers inclus : ajout, modification (adresse, utilisateur, port, clé, rebond, autres options) et suppression d'un hôte sans toucher au reste du fichier, sauvegarde `.jarvis.bak` ; réglages appliqués (`ssh -G`) ; test de connexion soumis à la passerelle réseau ; clés publiques à copier, création d'une clé ed25519 ; options qui lancent un programme conservées mais jamais écrites                                              |
| Coffre-fort                                   | Secrets de l'utilisateur (nom et date, jamais la valeur) et autorisations d'usage révocables                                                                                                                                                                                                                                                                                                                                                                               | ✅   |
| Activité                                      | Journal d'audit activé par l'agence (#31) : intégrité, filtres, étapes de chaque appel, actions faites sans demander, export ; indicateur visible tant qu'il est actif — réservé aux administrateurs (#32)                                                                                                                                                                                                                                                                 | ✅   |
| Keyboard shortcuts                            | Raccourcis modifiables (#85) : « Modifier » enregistre la combinaison tapée (Échap annule), « Retirer », « Rétablir », « Tout rétablir » ; refus motivé d'une combinaison déjà prise, réservée ou sans Ctrl/⌘ ; gardés au redémarrage, repris par les menus et la palette                                                                                                                                                                                                  | ✅   |
| Providers                                     | Connexion aux fournisseurs par OAuth ou clé d'API (stockées par Pi dans `auth.json`) — réservé aux administrateurs (#32)                                                                                                                                                                                                                                                                                                                                                   | ✅   |
| Network                                       | Accès à Internet, sites autorisés un par un (issue #63)                                                                                                                                                                                                                                                                                                                                                                                                                    | ✅   |
| Voice                                         | Dictée (#46) : micro dans le champ de saisie, service compatible OpenAI en `/v1/audio/transcriptions` ou `/v1/realtime`, adresse, modèle, langue, clé du coffre-fort. Lecture à voix haute (#47) : bouton « Lire » sous les réponses, service `/v1/audio/speech`, modèle, voix, vitesse ; avertissement quand la voix ou le texte quitte le poste : voir [voix.md](voix.md)                                                                                                | ✅   |
| Text recognition                              | Reconnaissance de texte (#45) : service d'OCR compatible OpenAI (`/v1/chat/completions`) ou Mistral OCR (`/v1/ocr`), modèle, consigne, clé du coffre-fort, images en texte pour les modèles sans vision ; avertissement quand les documents quittent le poste : voir [ocr.md](ocr.md)                                                                                                                                                                                      | ✅   |
| Models                                        | Une carte par fournisseur configuré, avec les modèles affichés (issue #65) ; recherche pour en ajouter dans les grands catalogues ; modèle par défaut, niveaux de raisonnement                                                                                                                                                                                                                                                                                             | ✅   |
| Points d'accès personnalisés                  | Serveur compatible OpenAI (Chat Completions, Responses), Anthropic Messages, vLLM, Ollama (`models.json`) ; par modèle : contexte, sortie max, tarifs ($/M jetons), raisonnement, images — pré-remplis depuis `/model/info` derrière LiteLLM, sinon saisis à la main (#58)                                                                                                                                                                                                 | ✅   |
| MCP servers                                   | Ajout, modification et suppression de serveurs MCP globaux ou de projet (`mcp.json`) — réservé aux administrateurs (#32)                                                                                                                                                                                                                                                                                                                                                   | ✅   |
| Skills and extensions                         | Voir la section précédente                                                                                                                                                                                                                                                                                                                                                                                                                                                 | ✅   |
| Catalogue de serveurs MCP de l'agence (#34)   | `mcpServers` : installation et retrait en un clic depuis Paquets, par tout utilisateur ; identifiants saisis une fois, gardés au coffre ([sécurité](securite.md#catalogue-de-serveurs-mcp-de-lagence--issue-34-décision-d13))                                                                                                                                                                                                                                              | ✅   |
| Outils validés et proposés par l'agence (#33) | `tools.allowed` retire à l'agent les outils non validés et refuse leur appel ; `tools.suggested` s'installe en un clic depuis Paquets, par tout utilisateur (voir [sécurité](securite.md#outils-validés-par-lagence--issue-33-décision-d13))                                                                                                                                                                                                                               | ✅   |
| Mail, mémoire, plugins                        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 📐   |

## Accessibilité (issue #85)

Jarvis vise tous les collaborateurs, y compris ceux qui utilisent un lecteur d'écran ou le clavier
seul.

- **Clavier.** Tout se fait au clavier ; l'anneau de focus est visible sur chaque élément
  interactif. Une demande d'accord prend le focus (« Autoriser une fois ») : `Entrée` répond,
  `Échap` refuse.
- **Lecteurs d'écran.** La conversation est une région nommée ; chaque message est un article
  (« Votre message », « Réponse de Jarvis »). Une région d'annonce polie dit « Jarvis travaille… »
  au début d'une exécution, puis la réponse une fois terminée (sans Markdown, 600 caractères au
  plus) : la réponse n'est pas lue jeton par jeton. Les demandes d'accord et les confirmations
  sont des `alertdialog`, lues aussitôt.
- **Contrastes.** Chaque gris de texte de chaque palette, en clair comme en sombre, atteint 4,5:1
  (WCAG 2.2 AA) sur toutes les surfaces où du texte s'affiche, y compris une ligne sélectionnée ;
  les icônes, 3:1. Un test unitaire le vérifie palette par palette. Tailles du texte réglables dans
  Réglages › Apparence (et préréglages « Lecture » et « Contraste élevé »).
- **Raccourcis modifiables** dans Réglages › Raccourcis clavier (voir le tableau des réglages).
  Pendant l'enregistrement d'une combinaison, le process main laisse passer toutes les touches
  vers la page au lieu d'exécuter l'ancienne commande.
- **Audit automatique.** Le test e2e `tests/core/accessibility.spec.ts` lance axe-core (règles
  WCAG 2.2 A et AA, dépendance de développement, rien ne sort du poste) sur la conversation, une
  demande d'accord, les réglages, la page des raccourcis et la palette de commandes : aucune
  violation admise.
- **À vérifier à la main** avant une version : Orca (Linux), NVDA (Windows) et VoiceOver (macOS)
  — envoyer un message, entendre la réponse, accepter une demande d'accord.

## Mises à jour (issue #35)

Code : [`platform/app-update.ts`](../apps/desktop/electron/platform/app-update.ts),
[`platform/app-update-service.ts`](../apps/desktop/electron/platform/app-update-service.ts) ;
Windows : [`platform/windows-fork-update.ts`](../apps/desktop/electron/platform/windows-fork-update.ts).

Jarvis propose lui-même ses mises à jour, pour le **canal installé** (`stable` ou `nightly`, d'après
la version ; `updates.channel` de la configuration peut le changer) :

1. **Source.** Sur Internet (releases GitHub de `sicDANGBE/jarvis`) quand la passerelle réseau
   autorise GitHub ; sinon, ou si GitHub ne répond pas, sur le **serveur de mise à jour de
   l'agence** (`updates.server`). Sans l'une ni l'autre, aucun appel : « Aucune source de mise à
   jour ». Chaque appel passe par la passerelle et est signalé.
2. **Vérification.** 15 s après le lancement puis toutes les 4 heures (`updates.autoCheck: false`
   les coupe), et à la demande : menu « Rechercher une mise à jour » et **À propos › Mises à jour**.
3. **Proposition.** Notification « Mise à jour de Jarvis disponible » une fois par version ;
   fenêtre avec les nouveautés, « Mettre à jour et redémarrer » / « Plus tard ».
4. **Téléchargement vérifié.** Le manifeste `jarvis-update.json` est signé (Ed25519, clé publique
   embarquée) ; le fichier est vérifié (taille et SHA-256 du manifeste signé) avant toute
   exécution. Un manifeste mal signé ou un fichier à l'empreinte fausse est refusé et l'erreur
   affichée ; la version installée ne change pas.
5. **Installation.** Jarvis attend qu'aucune réponse ne soit en cours ni qu'une tâche planifiée
   démarre dans les deux minutes, enregistre brouillons et discussions, remplace la version
   installée en gardant la précédente, puis redémarre.
6. **Version imposée** (`forced`, du manifeste signé ou de la liste du serveur de l'agence) :
   téléchargée sans question, installée au prochain moment calme après un avertissement d'une
   minute.

| Installation                                              | Remplacement                                                                        | État                                   |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------- |
| Linux, `scripts/install.sh` (`~/.local/share/jarvis/app`) | Nouvelle AppImage extraite à côté, `app` → `app.previous`, fichier `version` à jour | ✅                                     |
| Linux, AppImage lancée telle quelle (`$APPIMAGE`)         | Nouvelle AppImage à sa place, l'ancienne en `<fichier>.previous`                    | ✅                                     |
| Windows                                                   | Téléchargement vérifié (manifeste et SHA-256), installation au redémarrage          | ✅ (non construit par la CI de Jarvis) |
| Autres cas (développement, macOS)                         | Ouverture de la page de la release                                                  | ✅                                     |

## Socle Jarvis (sécurité et intégration à la session)

Détails : [securite.md](securite.md).

| Fonctionnalité                                                                                                            | État |
| ------------------------------------------------------------------------------------------------------------------------- | ---- |
| Lanceur Linux qui choisit la sandbox Chromium ; profil AppArmor optionnel pour l'admin                                    | ✅   |
| Configuration centrale signée Ed25519 servie par l'appel d'initialisation (#100), cache, mode restreint, refus (`403`)    | ✅   |
| Passerelle réseau : intranet seulement par défaut, chaque tentative d'accès réseau signalée à l'utilisateur               | ✅   |
| Garde de sortie réseau (liste d'hôtes autorisés, refus des redirections hors liste)                                       | 🧱   |
| Coffre-fort : écran de gestion (Réglages › Coffre-fort), valeurs chiffrées et jamais affichées                            | ✅   |
| Coffre-fort : références `{{secret:nom}}` dans les outils, autorisations, masquage des sorties                            | ✅   |
| Filtre « ceci ressemble à un secret » pour la mémoire                                                                     | 🧱   |
| Refus de démarrer en root (message, arrêt avant toute écriture)                                                           | ✅   |
| Daemon `systemd --user` des tâches planifiées (#37) ; autostart `--background` géré mais non installé                     | ✅   |
| Connexion OIDC à un ou plusieurs Keycloak (PKCE, rôles, session gardée chiffrée), y compris par carte à puce via Keycloak | ✅   |

## Modules métier

| Module                                                                         | État |
| ------------------------------------------------------------------------------ | ---- |
| Documents LibreOffice (création, conversion PDF/DOCX, modèles)                 | 📐   |
| Mail (IMAP/SMTP, envoi soumis à validation) — voir le panneau Messagerie (#51) | ✅   |
| Diagrammes (Mermaid, draw.io)                                                  | 📐   |
| Jira                                                                           | 📐   |
| Mémoire validée par l'utilisateur (`pi-memory`)                                | 📐   |
| Mode « non développeur » (terminal, diff et worktrees masqués)                 | 📐   |
