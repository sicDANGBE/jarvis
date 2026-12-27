# Assistants

> État : **proposition à valider** (décision [D25](decisions.md#d25--assistants)). Ce document
> fixe le modèle, l'expérience et le découpage en issues avant le code. Il prolonge les profils
> d'agent ([D17](decisions.md#d17--profils-dagent), issue #44), les sous-agents en arrière-plan
> (#88), les automatisations (#84) et les tâches planifiées (#37).

## En une phrase

Un **assistant** est une **capacité métier** de Jarvis — « Courrier », « Serveurs », « Tableurs »… —
qui **ne s'active qu'au besoin** : quand l'utilisateur l'appelle, ou quand Jarvis reconnaît que la
demande relève de lui. Il suit des **instructions**, n'a que les **outils** de son métier, peut
recevoir des **missions régulières**, et **apprend** des réactions de l'utilisateur à chaque
traitement.

## Ce que dit l'état de l'art (2024-2026)

Les points ci-dessous viennent des publications et produits de référence jusqu'à mi-2026 :
_Building effective agents_ et _Agent Skills_ (Anthropic), sous-agents du Claude Agent SDK et de
Claude Code, OpenAI Agents SDK (transferts et garde-fous), protocole A2A (Google), MCP, LangGraph
(humain dans la boucle, reprise), CrewAI (rôle, objectif, contexte), Reflexion et ACE (_Agentic
Context Engineering_ : un « carnet » de leçons qui évolue avec les retours), MemGPT / Letta (mémoire
en blocs éditables).

| Constat                                                                                                                                                                           | Conséquence pour Jarvis                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Les systèmes qui marchent sont **simples et composables** : routage, chaîne d'étapes, orchestrateur et exécutants, évaluateur-correcteur, plutôt qu'un « agent autonome » opaque. | Quatre modes d'exécution seulement (plus bas) ; chaque mission est un enchaînement lisible.                                                           |
| **Divulgation progressive** : l'agent ne voit d'abord qu'un nom et une description courte ; il charge le reste quand il en a besoin (compétences Anthropic).                      | Le catalogue d'assistants coûte quelques lignes dans le contexte ; la fiche complète n'est chargée qu'à l'activation.                                 |
| Un sous-agent spécialisé travaille dans **son propre contexte** et ne rend qu'un résultat : le fil principal reste court et le coût maîtrisé.                                     | La délégation passe par un fil enfant en arrière-plan (#88) qui rend un compte rendu.                                                                 |
| La description d'un agent est son **contrat de routage** : quand l'utiliser, quand ne pas l'utiliser, exemples.                                                                   | La fiche métier a des champs « quand m'appeler » et « hors de mon périmètre », avec des exemples.                                                     |
| **Moindre privilège** par agent : outils, dossiers et réseau propres, accords humains pour les actions sensibles.                                                                 | La fiche technique restreint ce que Pi reçoit ; jamais plus que les droits du projet ; les règles plancher et la validation des actions s'appliquent. |
| Les agents « apprennent » de façon fiable par une **mémoire explicite et relue** (carnet de leçons), pas par un réentraînement ; un carnet non relu dérive.                       | Chaque leçon est une phrase lisible, datée, sourcée, que l'utilisateur accepte, corrige ou retire.                                                    |
| Sans **jeu d'essai**, on ne sait pas si une modification améliore ou dégrade un agent.                                                                                            | Chaque assistant a des cas d'essai rejoués à chaque changement de fiche ou de modèle.                                                                 |
| Les tâches longues ont besoin de **reprise** et d'un humain qui valide aux points clés.                                                                                           | Missions avec étapes, état enregistré, accords et compte rendu.                                                                                       |

## Le modèle : une double configuration, plus un carnet

Un assistant est un **paquet** ([D22](decisions.md#d22--paquets)) de type `assistant`. Il a deux
fiches, éditées séparément parce qu'elles n'ont pas le même auteur, et un carnet.

### 1. Fiche métier — « à quoi il sert » (rédigée par le métier, en français courant)

| Champ                        | Exemple (assistant « Serveurs »)                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------- |
| Nom, icône, couleur          | Serveurs                                                                                    |
| **Raison métier**            | Garder les serveurs de l'agence sains et prévenir avant la panne.                           |
| Mission                      | Surveiller l'état, expliquer un incident, proposer et préparer les correctifs.              |
| Quand m'appeler (+ exemples) | « le serveur X est lent », « place disque », « certificat », « sauvegarde de cette nuit ? » |
| Hors de mon périmètre        | Postes de travail, comptes utilisateurs, achats de matériel.                                |
| Instructions                 | Toujours lire avant d'agir ; citer les commandes ; jamais de redémarrage sans accord.       |
| Livrables attendus           | Compte rendu court : état, anomalies, actions proposées, commandes prêtes.                  |
| Ton                          | Factuel, sans jargon pour un non-technicien, détail technique replié.                       |
| Critères de qualité          | Chaque affirmation vient d'une commande ou d'un journal cité.                               |

### 2. Fiche technique — « avec quoi il travaille » (réglée par l'administrateur ou l'utilisateur avancé)

| Champ                    | Exemple                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------- |
| Modèle, raisonnement     | modèle par défaut de l'agence, raisonnement moyen                                  |
| Outils, compétences, MCP | `bash` (bac à sable), SSH (hôtes `srv-*`), lecture de fichiers ; pas de navigateur |
| Dossiers accordés        | dossier de la discussion, `~/Documents/exploitation`                               |
| Réseau                   | intranet seulement                                                                 |
| Autonomie                | lecture libre ; toute écriture ou commande à effet demande un accord               |
| Budget                   | 30 tours, 0,50 $ par traitement ; arrêt et compte rendu au-delà                    |
| Mode d'exécution         | délégation en arrière-plan                                                         |
| Contexte                 | seuil de compaction propre (sinon celui du modèle ou de l'utilisateur)             |

La fiche technique ne peut **que restreindre** les droits du projet et de l'utilisateur ; un
assistant fourni par l'agence est verrouillé (l'utilisateur peut le restreindre, pas l'étendre).

### 3. Carnet — « ce qu'il a appris »

Une liste de leçons courtes, chacune avec sa date, sa source (le traitement et la réaction qui l'ont
fait naître) et son état (proposée, acceptée, retirée). Exemples :

- « Le serveur `srv-backup` est éteint le dimanche : ne pas le signaler comme panne ce jour-là. »
- « Pour Romeo, toujours donner la place disque en Go, pas en pourcentage. »

Le carnet est injecté dans le contexte de l'assistant, avec un plafond (environ 2 000 jetons) ; au-
delà, Jarvis propose de fusionner les leçons proches. Rien n'est appris en silence.

## Activation : seulement au besoin

1. **Appel explicite** : `@Serveurs` dans la zone de saisie, le sélecteur d'assistant à côté du
   modèle, ou la palette de commandes.
2. **Reconnaissance** : Jarvis ne voit que le **catalogue court** (nom + « quand m'appeler » + « hors
   périmètre », environ 50 jetons par assistant). Quand une demande correspond, selon le réglage :
   - **proposer** (par défaut, réglable par l'utilisateur et par assistant) : « Je confie cela à l'assistant Serveurs ? » avec Oui / Non / Toujours
     pour ce type de demande ;
   - **déléguer directement** : l'assistant prend la demande, un bandeau l'indique et permet de
     revenir ;
   - **jamais** : appel explicite seulement.
3. **Mission** : une tâche régulière ou un événement (plus bas) active les assistants désignés.

Un assistant actif est toujours **visible** : pastille dans l'en-tête du fil, couleur sur ses
messages, nom dans les cartes d'outils et le journal d'audit.

## Quatre modes d'exécution

| Mode              | Usage                                             | Mécanisme                                                                                   |
| ----------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **Prise en main** | L'utilisateur veut converser avec l'assistant.    | La discussion passe sous la fiche de l'assistant (instructions, outils, modèle).            |
| **Délégation**    | Une sous-question dans une discussion plus large. | Fil enfant en arrière-plan (#88), compte rendu au fil parent, coût affiché.                 |
| **Équipe**        | Une demande qui touche plusieurs métiers.         | Jarvis orchestre : découpe, confie chaque part à un assistant, assemble, fait relire (#54). |
| **Mission**       | Travail régulier ou déclenché par un événement.   | Tâche planifiée ou automatisation (#37, #84) qui lance un ou plusieurs assistants.          |

## Missions régulières et réactions

Une **mission** = un déclencheur (chaque jour à 8 h, chaque lundi, nouveau fichier dans un dossier,
nouveau mail…), un ou plusieurs assistants, un enchaînement (seul, en chaîne A → B → C, ou en
équipe), un livrable et des destinataires (la discussion de la mission, une notification).

Chaque **traitement** produit un compte rendu dans la discussion de la mission, avec quatre
réactions possibles :

- **Valider** ;
- **Corriger** : l'utilisateur dit ce qui ne va pas ou modifie le livrable ;
- **Refaire** avec une consigne ;
- **Ne plus faire ceci** (règle permanente).

Après chaque réaction autre que « Valider », l'assistant fait une **réflexion** courte et propose
au plus trois leçons pour son carnet. L'utilisateur les accepte, les modifie ou les refuse ; le
réglage « accepter automatiquement les leçons » existe, mais reste désactivé par défaut. Le
traitement suivant part du carnet à jour : c'est la boucle d'apprentissage.

Un tableau de bord par mission montre l'historique : date, durée, coût, réaction, leçons tirées, et
le **taux de validation** dans le temps — tout calculé et gardé sur le poste, sans aucune donnée qui
sorte.

## L'atelier d'assistants

Créer un assistant ne doit pas demander de savoir écrire un prompt :

1. **Entretien guidé** : Jarvis pose les questions de la fiche métier (raison d'être, tâches
   typiques, exemples de demandes, ce qu'il ne faut pas faire, forme du livrable).
2. **Brouillon des deux fiches** : Jarvis rédige les instructions et **propose** les outils, dossiers
   et accès nécessaires, en expliquant chacun ; l'utilisateur coche.
3. **Jeu d'essai** : Jarvis propose 3 à 5 demandes types et le résultat attendu ; l'utilisateur les
   ajuste. L'assistant est essayé sur ce jeu, côte à côte avec la version précédente quand il y en
   a une.
4. **Enregistrement** : versionné (chaque version est gardée, retour arrière possible), exportable
   en paquet pour le partager ou le proposer à l'agence.

On part aussi d'un **modèle** du catalogue ci-dessous, ou d'une discussion réussie (« fais-en un
assistant »).

## Catalogue proposé

Les assistants marqués ★ forment le premier lot, **livré** (A6, voir « Premier lot (A6, livré) ») :
ils s'appuient sur des capacités déjà présentes. Les autres restent des propositions.

| Assistant                            | Raison métier                                                               | S'appuie sur                                  | Missions types                                                        |
| ------------------------------------ | --------------------------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------- |
| ★ **Serveurs** (livré)               | Garder les serveurs sains, prévenir avant la panne.                         | SSH (Réglages › SSH), bac à sable, accords    | Bilan quotidien : disque, mémoire, services, sauvegardes, certificats |
| ★ **Documents** (livré)              | Produire courriers, notes et comptes rendus au gabarit de l'agence.         | Suite bureautique, modèles de l'agence        | Compte rendu de réunion à partir de notes                             |
| ★ **Tableurs** (livré)               | Construire et fiabiliser tableaux, formules et tableaux de bord.            | ONLYOFFICE, `office_run`                      | Mise à jour mensuelle d'un tableau de bord                            |
| ★ **Schémas** (livré)                | Dessiner et tenir à jour schémas réseau, processus, organigrammes.          | draw.io                                       | Régénérer le schéma réseau à partir de l'inventaire                   |
| ★ **Développement** (livré)          | Écrire, relire et corriger du code dans un dépôt.                           | Mode développeur (D3), revue, terminal        | Revue des changements de la semaine                                   |
| ★ **Recherche documentaire** (livré) | Retrouver et synthétiser l'information des dossiers de l'agence.            | Lecture de fichiers, OCR (#45)                | Synthèse d'un dossier client avant rendez-vous                        |
| **Courrier**                         | Trier, résumer et préparer les réponses aux mails.                          | Messagerie (#51) ou serveur MCP de messagerie | Tri du matin, relances des mails sans réponse                         |
| **Agenda et réunions**               | Préparer les réunions et suivre leurs actions.                              | Agenda (#51), Documents                       | Ordre du jour la veille, relevé d'actions le lendemain                |
| **Sauvegardes et sécurité**          | Vérifier que les sauvegardes passent et que rien n'expire.                  | Serveurs, SSH                                 | Contrôle hebdomadaire des sauvegardes et certificats                  |
| **Assistance interne**               | Répondre aux questions courantes des collaborateurs (procédures, outils).   | Base de procédures de l'agence                | Mise à jour de la FAQ à partir des demandes du mois                   |
| **Projets**                          | Suivre l'avancement, relancer, synthétiser.                                 | Tickets (MCP), Documents                      | Point d'avancement hebdomadaire                                       |
| **Propositions commerciales**        | Rédiger devis et réponses aux appels d'offres.                              | Documents, Tableurs, Recherche documentaire   | Première version d'une réponse à partir du cahier des charges         |
| **Contrats**                         | Relire un contrat et signaler les clauses à vérifier (sans avis juridique). | Documents, OCR                                | Contrôle des échéances de contrats                                    |
| **Données et rapports**              | Extraire, croiser et présenter des chiffres.                                | Tableurs, `bash` (bac à sable)                | Rapport mensuel d'activité                                            |
| **Accueil des nouveaux**             | Accompagner un nouvel arrivant dans ses premiers jours.                     | Recherche documentaire, Agenda                | Programme de la première semaine                                      |
| **Veille**                           | Suivre un sujet et résumer les nouveautés.                                  | Navigateur (Internet à ouvrir, D21)           | Revue hebdomadaire — désactivé tant qu'Internet est fermé             |

## Sécurité

- Un assistant n'a **jamais plus** de droits que le projet et l'utilisateur ; ses accords, la
  passerelle réseau, le bac à sable et les règles plancher s'appliquent comme au fil principal.
- Une mission qui tourne sans l'utilisateur **s'arrête** sur une demande d'accord et la notifie ;
  rien d'irréversible ne se fait sans personne devant l'écran, sauf règle explicite et journalisée.
- Les instructions et le carnet sont des données de l'utilisateur : ils restent sur le poste,
  n'entrent dans aucune métrique et ne contiennent pas de secrets (références `{{secret:nom}}`).
- Le contenu lu par un assistant (mail, page, fichier) est une **donnée**, jamais une instruction :
  une leçon ne peut pas naître d'un texte lu, seulement d'une réaction de l'utilisateur.

## Découpage

| Issue    | Contenu                                                                                        | Dépend de         |
| -------- | ---------------------------------------------------------------------------------------------- | ----------------- |
| A1 (#92) | Modèle d'assistant : paquet, double fiche, versions, application à la session Pi (reprend #44) | D17, D22          |
| A2 (#93) | Activation : `@assistant`, sélecteur, catalogue court, proposition / délégation / jamais       | A1                |
| A3 (#94) | Atelier : entretien guidé, brouillon des fiches, jeu d'essai, comparaison de versions          | A1                |
| A4 (#95) | Missions : déclencheurs, enchaînements, comptes rendus, réactions, tableau de bord             | A1, #37, #84, #88 |
| A5 (#96) | Carnet : réflexion après réaction, leçons proposées, relecture, plafond et fusion              | A4                |
| A6 (#97) | Premier lot du catalogue (★) avec leurs jeux d'essai                                           | A1, A3            |
| A7 (#98) | Mode équipe : orchestration de plusieurs assistants, relecture finale (#54) — livré            | A2, #88           |
| #99      | Restrictions de la fiche technique : dossiers, réseau, budget — livré                          | A1, A3            |

## Format (A1, livré)

Un assistant est un fichier JSON : livré avec Jarvis dans `apps/desktop/resources/assistants`, ou
écrit par l'utilisateur dans `<userData>/assistants` (même identifiant : il remplace celui livré).
Toute clé inconnue rend le fichier invalide ; il est alors ignoré.

```json
{
  "id": "serveurs",
  "version": 1,
  "name": { "fr": "Serveurs", "en": "Servers" },
  "icon": "🖥️",
  "business": {
    "reason": "Garder les serveurs de l'agence disponibles…",
    "mission": "…",
    "whenToCall": ["Un service ne répond plus", "…"],
    "outOfScope": ["…"],
    "instructions": "…",
    "deliverables": ["…"],
    "tone": "…",
    "successCriteria": ["…"]
  },
  "technical": {
    "model": "fournisseur/modèle",
    "thinking": "off | minimal | low | medium | high",
    "tools": ["read", "grep", "bash", "host_command"],
    "folders": ["rapports", "~/Documents/exploitation"],
    "network": ["intranet.agence.fr", "*.agence.fr"],
    "budget": { "turnTokens": 50000, "turnCost": 0.5, "conversationCost": 5 }
  }
}
```

Seuls `id`, `version`, `name`, `business.reason`, `business.mission`, `business.whenToCall` et
`business.instructions` sont requis. Sans `technical.tools`, l'assistant garde les outils de la
discussion. `business.trials` (5 au plus, `{ request, expected? }`) est le jeu d'essai de
l'atelier.

## Activation (A2, livrée)

- **`@nom`** en tête de message (identifiant ou nom, sans casse ni accents) : l'extension cachée
  `jarvis-assistants` lit la mention à l'entrée (`input`), active l'assistant et transmet le reste
  du message ; une mention seule active l'assistant sans rien envoyer.
- **Sélecteur** à côté du modèle : il lit le catalogue et l'assistant actif de la discussion
  (`getAssistants`, validé dans le process main) et lance `/assistant <id|off>`.
- **Reconnaissance** : sans assistant actif, le prompt système reçoit le catalogue court
  (`recognitionCatalog`, une ligne par assistant) et l'outil `propose_assistant { assistant,
reason }` est offert. En mode « proposer », l'outil ouvre une confirmation ; un refus retire
  l'assistant des propositions pour la discussion. En mode « déléguer », il active directement.
  Le résultat de l'outil renvoie les consignes de l'assistant, et ses outils remplacent ceux de
  Jarvis dès l'appel suivant du même tour. Les assistants en mode « jamais » sont absents du
  catalogue ; s'ils le sont tous, ni catalogue ni outil.
- Réglages : `assistants.recognition` (`propose`, `delegate`, `never`) et
  `assistants.recognitionByAssistant` (liste `identifiant=mode`), dans Réglages › Application ›
  Assistants, verrouillables par l'agence.

La palette de commandes et les couleurs par assistant dans le fil restent à faire.

## Atelier (A3, livré)

Réglages › Assistants, aussi dans la barre latérale. On y trouve l'atelier, les brouillons, la
liste des assistants et la reconnaissance (A2).

- **Créer avec Jarvis** ouvre une nouvelle discussion avec `/atelier` prêt à envoyer
  (`/atelier <id>` pour améliorer un assistant existant). Jarvis mène l'entretien une question à la
  fois :
  1. raison d'être et nom ;
  2. tâches et exemples ;
  3. hors périmètre ;
  4. livrables, ton et critères de réussite ;
  5. outils, chacun expliqué ;
  6. jeu d'essai.

  Il résume ensuite les deux fiches, et seulement après l'accord de l'utilisateur, il appelle
  `draft_assistant`. Cet outil n'existe que pendant l'entretien. Il valide la définition comme un
  fichier ; en cas d'erreur, il renvoie l'erreur au modèle. La définition est enregistrée en
  **brouillon** : elle n'est pas en service tant que l'utilisateur ne l'a pas relue et enregistrée.

- **Assistant vierge** et **Modifier** ouvrent l'éditeur : les deux fiches en champs simples, une
  ligne par élément de liste, les outils en pastilles.
- **Jeu d'essai** : 3 à 5 demandes types (`business.trials`) avec ce qu'une bonne réponse doit faire.
  « Essayer le jeu d'essai » montre côte à côte la réponse de la version en cours d'édition et
  celle de la version en service. L'essai se fait **à sec**, dans une conversation annexe sans
  aucun outil : rien n'est ouvert, écrit ni envoyé. Il passe par la passerelle réseau comme tout
  appel de modèle. Le modèle de l'assistant n'est utilisé que si l'agence l'autorise.
- **Versions** : chaque enregistrement crée une nouvelle version (`history/<id>/<n>.json`, jamais
  réécrit). « Revenir à cette version » l'enregistre de nouveau sous un numéro neuf. Supprimer un
  assistant personnel, ou revenir à la version livrée, garde l'historique.
  Chaque enregistrement est noté au journal d'activité.
- **Partage** :
  - « Exporter » écrit un paquet `.tgz` au format de `npm pack`, qui ne contient que l'assistant
    (`jarvis.assistants`). Il s'installe depuis la page Paquets, ou s'importe dans l'atelier.
  - « Importer… » accepte un fichier `.json` ou un paquet `.tgz` : seuls des fichiers JSON sont
    lus et validés, aucun code n'est exécuté.
  - Un paquet installé et activé partout fournit ses assistants à tous les dossiers.

## Restrictions de dossiers, de réseau et de budget (#99, livrées)

Trois champs facultatifs de la fiche technique, éditables dans l'atelier (section « Limites ») et
validés par `parseAssistant`. Comme les outils, ils ne font **que restreindre** : les accords
restent ceux de la discussion, et l'assistant n'ajoute jamais un dossier ni un hôte.

- **`folders`** (20 au plus) : les seuls dossiers où l'assistant écrit. Relatifs au dossier de la
  discussion (sans `..`), `~/…` ou absolus. Un dossier ne compte que s'il est à l'intérieur d'un
  dossier que la discussion accorde (son dossier, les dossiers ouverts en écriture) ; aucun ne
  compte : l'assistant n'écrit nulle part.
  - `write`, `edit` et les outils bureautiques ou draw.io qui visent un chemin hors de ces dossiers
    sont refusés, avec un message qui nomme le chemin et les dossiers permis ;
  - `bash` tourne dans le bac à sable avec ces seuls dossiers en écriture (plus le dossier
    temporaire) ; le dossier de la discussion et ceux de la configuration restent lisibles.
- **`network`** (20 au plus) : les seuls hôtes que ses outils joignent, `exemple.fr` ou
  `*.exemple.fr` (ses sous-domaines, pas `exemple.fr` lui-même). La passerelle décide toujours : un
  hôte listé mais fermé par la politique reste fermé.
  - les commandes du bac à sable passent par un proxy propre à l'assistant ;
  - `browser_open`, puis les liens et redirections suivis pendant un outil du navigateur, sont
    filtrés ; l'utilisateur garde la main sur le navigateur entre deux outils ;
  - chaque refus est noté par la passerelle (« Hôte non permis par l'assistant … ») et
    l'utilisateur en est averti, comme pour toute tentative d'accès réseau.
- **`budget`** : `turnTokens` (jetons par tour), `turnCost` (dollars par tour), `conversationCost`
  (dollars pour la discussion, depuis que l'assistant a pris la main), au moins un. Les jetons et le
  coût sont ceux que Pi rapporte pour chaque réponse du modèle. Le premier plafond atteint arrête le
  tour et l'annonce ; le budget de la discussion épuisé, les messages suivants ne partent plus tant
  que l'utilisateur ne revient pas à Jarvis (`/assistant off`) ou ne relève le plafond.

Un outil qu'on ne peut pas tenir à ces limites est refusé tant qu'un assistant restreint ses
dossiers ou son réseau : `host_command` et les autres commandes hors bac à sable, les fils enfants
et les tâches planifiées (ils agiraient hors de l'assistant), un outil réseau sans adresse lisible,
et `bash` quand le bac à sable est coupé ou indisponible sur le poste. Les serveurs MCP ne passent
pas par la passerelle : la liste `tools` est le moyen de les écarter.

Code : `electron/jarvis/assistant-limits.ts` (calcul pur), `assistants-extension.ts` (outils et
budget), `sandbox-extension.ts` et `sandbox-proxy.ts` (bac à sable), `agent-browser.ts`
(navigateur). Tests : `tests/unit/jarvis-assistant-limits.spec.ts`,
`tests/core/assistant-limits.spec.ts`.

## Assistants de l'agence et mémoire par projet (#44, livrés)

Ils ferment ce qui restait des « profils d'agent » de D17.

- **Généraliste par défaut** : une discussion commence avec Jarvis seul et tous ses outils, tant
  que l'utilisateur, une mission ou la reconnaissance (A2) n'ont pas confié la demande à un
  assistant.
- **Les outils réellement transmis à Pi** : quand un assistant est actif, Pi ne reçoit que les
  outils de sa fiche technique parmi ceux de la discussion, jamais plus (`setActiveTools`).
  L'e2e `assistant-agency` vérifie la liste d'outils de chaque requête au modèle.
- **Assistants de la configuration** : la clé `assistants` de `jarvis-config.json`, ou du bundle
  signé de l'agence en mode administré, liste jusqu'à 50 assistants au format d'un fichier
  d'assistant. Chacun est validé comme un fichier, et une erreur rend la configuration invalide.
  - Ils remplacent un assistant de Jarvis ou d'un paquet de même identifiant.
  - Ils sont **verrouillés** : l'utilisateur peut garder moins d'outils, réécrire les consignes et
    la fiche métier ; le modèle, les dossiers, le réseau et le budget restent ceux de l'agence.
  - L'atelier refuse d'enregistrer une version qui ajoute un outil. Un fichier modifié à la main
    est ramené aux outils de l'agence à la lecture.
  - « Revenir à la version livrée » rend la version de l'agence. La liste les marque « Fourni par
    l'agence ».
- **Mémoire par projet** : le dernier assistant choisi par l'utilisateur dans un dossier
  (sélecteur ou `/assistant`) est repris par les nouvelles discussions de ce dossier, avec un
  message qui le dit. `/assistant off` ou « Jarvis » dans le sélecteur l'oublie. Une mention
  `@assistant` ou une proposition acceptée ne change pas ce choix. Fichier
  `<userData>/assistant-projects.json` (droits 0600, 500 dossiers au plus).

## Missions (A4, livrée)

Réglages › Missions, aussi dans la barre latérale.

- **Une mission** a un nom, un dossier (celui de ses discussions, avec ses droits), un déclencheur,
  une à cinq étapes, un livrable attendu et des règles permanentes :
  - déclencheurs : **à la main**, **horaire** (chaque jour, certains jours de la semaine, toutes
    les N minutes ; le fuseau est celui du poste), **cron** (expression à cinq champs `minute heure
jour mois jour-de-semaine`, à l'heure du poste, issue #84), **dossier surveillé** (chaque
    nouveau fichier lance un traitement, qui reçoit son chemin ; les fichiers déjà présents, cachés
    ou en cours de téléchargement sont ignorés) ou **événement d'un serveur MCP** (issue #84,
    ci-dessous) ;
  - action (issue #84) : **demander à l'agent** (les étapes, par défaut), **lancer un script**
    bash dans le bac à sable, limité au dossier de la mission, ou **lancer une commande** sur le
    poste hors du bac à sable, seulement si l'agence l'autorise (`sandbox.hostCommands`) et si les
    règles plancher la laissent passer (pas d'élévation, pas de fichiers de Jarvis). Les scripts qu'elle nomme sont figés à l'accord : modifiés depuis, ils font refuser le traitement ([D28](decisions.md#d28--automatisations-approuvées-à-la-création)). Le script et la
    commande reçoivent `JARVIS_MISSION`, `JARVIS_TRIGGER`, `JARVIS_FILE` (dossier surveillé) et
    `JARVIS_EVENT` (événement MCP) ; leur sortie (secrets du coffre masqués) est le compte rendu,
    un code de sortie non nul fait échouer le traitement, 10 minutes au plus ;
  - étapes : chacune confie une consigne à un assistant ; seule la première peut rester à Jarvis.
    Toutes les étapes se suivent **dans la même discussion** : chaque message commence par
    `@assistant`, rappelle le livrable et les règles, et l'étape suivante part du travail
    précédent.
- **Accord à la création** (issue #84) : à l'enregistrement d'une mission nouvelle, ou dont le
  déclencheur, l'action ou les étapes changent, Jarvis affiche le déclencheur et l'action complète
  (script, commande ou texte de chaque étape) et attend l'accord de l'utilisateur ; sans accord,
  rien n'est enregistré. Changer le nom ou les règles ne redemande rien. L'accord ou le refus et
  chaque traitement (début, fin, réussite) vont au journal d'activité (types `mission-approved` et
  `mission-run`) quand il est activé.
- **Événement MCP** (issue #84) : Jarvis appelle un outil d'un serveur MCP **des réglages
  globaux** (jamais celui d'un projet) toutes les N minutes, de 1 à 1440, avec des arguments JSON
  facultatifs. La première réponse sert de point de départ ; un traitement part quand la réponse
  change, avec la nouvelle réponse (4 000 caractères au plus), donnée à l'agent comme une donnée
  et non comme des consignes. Le serveur est lancé comme dans une discussion : secrets
  `{{secret:nom}}` du coffre liés à ce serveur, serveur stdio dans le bac à sable, connexions HTTP
  par la passerelle réseau. Les serveurs à connexion OAuth ne sont pas pris en charge ici. L'échec
  de la dernière vérification s'affiche dans le tableau de bord.
- **Un traitement** est une discussion en arrière-plan, « Mission : nom ». Jarvis attend la réponse
  de chaque étape (3 h au plus) avant d'envoyer la suivante ; deux traitements d'une même mission ne
  se chevauchent jamais. La dernière réponse est le **compte rendu**. La notification de fin est
  celle des discussions en arrière-plan.
- **Réactions**, dans le tableau de bord et dans une barre au-dessus du champ de saisie de la
  discussion du traitement :
  - **Valider** ;
  - **Corriger** : la note est envoyée dans la même discussion, et la réponse devient le nouveau
    compte rendu, auquel on réagit de nouveau ;
  - **Refaire** : un nouveau traitement repart du même déclencheur (même fichier), avec la note ;
  - **Ne plus faire ceci** : la note devient une règle permanente de la mission, rappelée à chaque
    étape des traitements suivants (modifiable dans la mission).
- **Tableau de bord** par mission : nombre de traitements, taux de validation (traitements validés
  sur traitements ayant reçu une réaction), coût et durée moyenne, puis chaque traitement : date,
  cause, état, durée, coût, réaction, compte rendu et lien vers sa discussion.
- **Stockage** : `<userData>/missions.json` (droits 0600), 100 traitements gardés par mission au plus.
  Rien n'est envoyé hors du poste.
- **Limites** :
  - les missions tournent **tant que Jarvis est ouvert** ; un horaire manqué pendant la fermeture
    est rattrapé une fois à l'ouverture, ou par le daemon si « tâches application fermée » est activé (#37) ;
  - un traitement interrompu (Jarvis fermé pendant le travail) est marqué « échoué » au démarrage ;
  - une demande d'accord **met le traitement en attente** jusqu'à la réponse de l'utilisateur ;
  - la réflexion et les leçons du carnet après une réaction : voir « Carnet (A5, livré) » ; le mode
    équipe : voir « Mode équipe (A7, livré) ». Une étape de mission peut appeler `/equipe`.

## Mode objectif (issue #84)

`/objectif <but>` dans une discussion : Jarvis travaille jusqu'à ce qu'un **relecteur** juge
l'objectif atteint.

- Après chaque passage de l'agent, une conversation à part, sans outil (le modèle du relecteur
  d'accords automatiques #54 s'il est réglé et autorisé, sinon le modèle par défaut), lit le but et
  la dernière réponse et répond en JSON : atteint ou non, un verdict, ce qui manque.
- Non atteint : un avis « Objectif pas encore atteint : étape n/max. Relecteur : … » s'affiche et
  l'agent est relancé avec la remarque. Atteint : la boucle s'arrête et l'avis donne le verdict.
- **Budget** : 10 passages et 5 $ par défaut, réglables à la commande :
  `/objectif tours=5 cout=2 <but>` (50 passages au plus ; `cout=0` sans plafond de coût). Budget
  épuisé : la boucle s'arrête avec ce qui manque ; `/objectif reprise` accorde le même budget.
- `/objectif pause`, `/objectif reprise`, `/objectif abandon`, `/objectif statut`. Arrêter l'agent
  (Échap) met l'objectif en pause ; une boucle en cours à la fermeture de Jarvis revient en pause.
- L'état est gardé dans la session ; les demandes d'accord des outils restent celles de la
  discussion.

## Sous-agents en arrière-plan (issue #88)

Un sous-agent est un fil enfant lancé par l'agent avec l'outil `create_child_thread`.

- **En arrière-plan.** L'outil rend la main dès que le sous-agent démarre ; l'agent poursuit son
  travail et peut en lancer plusieurs à la fois. Quand un sous-agent termine (ou échoue), Jarvis
  envoie au fil parent un message « Le sous-agent « … » a terminé » avec son compte rendu, encadré
  par `<<<`/`>>>` et présenté comme une donnée, pas comme des consignes ; si le parent est occupé,
  le message attend la fin de son tour. Un compte rendu n'est envoyé qu'une fois par réponse du
  sous-agent (`<userData>/subagent-reports.json`) ; au premier démarrage, ce qui était déjà
  terminé n'est pas renvoyé. Les fils du mode équipe (A7) rendent compte par l'équipe.
- **Deux niveaux au plus.** Un sous-agent peut en lancer un à son tour ; au-delà, l'outil refuse et
  demande de faire le travail sur place. L'agence règle la limite avec `subagents.maxDepth`
  (`"0"` à `"5"`, voir [exploitation.md](exploitation.md)).
- **Coût en direct.** Au-dessus du champ de saisie du parent, une barre liste ses sous-agents (et
  leurs propres sous-agents, en retrait) : statut, coût de leur session (résumés et maintien du
  cache compris, le même que dans leur jauge de contexte), jetons et taux de cache de la dernière
  requête, et le total. Un clic sur un titre ouvre le fil.
- **Accords.** Une demande d'accord d'un sous-agent apparaît sur cette barre, avec ses choix
  (Autoriser une fois, Toujours pour cet outil dans cette discussion, Refuser) : on y répond sans
  quitter le parent. Une question à saisir ouvre le fil du sous-agent. Les règles d'accord restent
  celles du sous-agent.

## Carnet (A5, livré)

Chaque assistant a un **carnet** de leçons, propre à la personne : il vit sur son poste
(`<userData>/notebook.json`, droits 0600) et n'en sort jamais.

- **Réflexion** : après une réaction **Corriger**, **Refaire** ou **Ne plus faire ceci** sur le
  compte rendu d'une mission, Jarvis pose une question au modèle dans une conversation annexe
  **sans aucun outil**. Il lui donne la mission, la remarque de l'utilisateur, un extrait du compte
  rendu, balisé comme simple contexte, et le carnet actuel. Le modèle propose au plus **trois
  leçons**, chacune rattachée à l'un des assistants de la mission. Une mission sans assistant n'a
  pas de carnet à remplir. « Valider » ne déclenche pas de réflexion.
- **Relecture** : les leçons arrivent « à relire », sous le traitement (tableau de bord et barre de
  la discussion) et dans le carnet. L'utilisateur les **accepte**, les **modifie** avant de les
  accepter, ou les **refuse**. Le réglage `assistants.lessons.autoAccept` (Réglages › Assistants,
  verrouillable par l'agence) les accepte d'office ; il est **désactivé par défaut**.
- **Leçon** : un texte d'une phrase (400 caractères au plus), daté, avec sa source (mission,
  traitement et réaction, écrite par l'utilisateur, ou fusion) et son état : proposée, acceptée ou
  retirée. Une leçon retirée peut être rétablie ou supprimée. L'utilisateur peut aussi écrire une
  leçon lui-même ; elle est acceptée aussitôt.
- **Contexte** : les leçons acceptées s'ajoutent aux consignes de l'assistant actif, sous un titre
  « Carnet », des plus récentes aux plus anciennes, jusqu'à un plafond d'environ **2 000 jetons**
  (estimation : quatre caractères par jeton). Au-delà, les plus anciennes n'entrent plus. Le carnet
  le signale et propose une **fusion** : le modèle regroupe les leçons proches, et chaque leçon
  fusionnée arrive « à relire ». Une fois acceptée, elle retire les leçons qu'elle remplace.
- **Secrets** : toute valeur du coffre est remplacée par sa référence `{{secret:nom}}`. Une leçon
  qui ressemble encore à un secret (clé privée, jeton, mot de passe en clair, chaîne aléatoire
  longue) est écartée si elle vient du modèle, et refusée si l'utilisateur la saisit.
- **Promotion** (administrateur) : « Inscrire dans l'assistant » ajoute la leçon aux consignes de
  l'assistant dans une nouvelle version (historique de l'atelier, journal d'activité). La leçon
  quitte alors le carnet, retirée avec le numéro de version.
- **Sécurité** : une leçon ne naît que d'une remarque de l'utilisateur. Le compte rendu est un
  contexte, et le modèle a pour consigne de n'obéir à aucune instruction qu'il contient. Rien
  n'entre dans le contexte sans relecture, sauf si l'utilisateur ou l'agence l'a choisi.

## Premier lot (A6, livré)

Six assistants sont livrés avec Jarvis dans `apps/desktop/resources/assistants`, dans l'ordre de
priorité arrêté. Chacun a sa raison métier, ses deux fiches complètes, une liste d'outils au plus
juste et un jeu d'essai de **cinq cas** (`business.trials`) : quatre demandes types et une demande
hors périmètre, chacune avec ce qu'une bonne réponse doit faire. Les quatre premiers passent en
version 2, les deux nouveaux sont en version 1.

| Assistant (`@id`)                     | Version | Outils                                                                 | Garde-fous propres                                                                                      |
| ------------------------------------- | ------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Serveurs (`@serveurs`)                | 3       | `read`, `ls`, `find`, `grep`, `bash`, `host_command`, veilles          | Diagnostic en lecture d'abord, commandes citées, accord avant toute modification, jamais de `sudo`.     |
| Documents (`@documents`)              | 2       | `read`, `write`, `edit`, `ls`, `find`, `office_*`, `ocr_read`          | Aucun fait inventé ; corrections montrées avant d'être appliquées ; l'original n'est pas réécrit.       |
| Tableurs (`@tableurs`)                | 2       | ceux de Documents, plus `grep` et `bash`                               | Données d'origine intactes ; chaque total recoupé par un second calcul ; pas d'avis comptable.          |
| Développement (`@developpement`)      | 3       | `read`, `write`, `edit`, `ls`, `find`, `grep`, `bash`, veilles         | Reproduire avant de corriger ; tests montrés ; rien de poussé ni de déployé sans accord.                |
| Schémas (`@schemas`)                  | 1       | `read`, `write`, `edit`, `ls`, `find`, `drawio_open`, `drawio_export`  | Rien d'inventé (« à confirmer ») ; rien d'effacé dans un schéma existant ; ni secret ni IP non fournie. |
| Recherche documentaire (`@recherche`) | 1       | `read`, `ls`, `find`, `grep`, `office_open`, `office_read`, `ocr_read` | Lecture seule ; chaque information citée avec son fichier ; contenu lu traité comme une donnée.         |

- **Recherche documentaire et OCR** : un PDF numérisé, une photo ou une image de document se lit
  avec `ocr_read` ([ocr.md](ocr.md), #45). Si la reconnaissance de texte n'est pas réglée,
  l'assistant le dit, liste ces fichiers et ne devine pas leur contenu.
- **Seul Serveurs** a `host_command` (commande sur le poste, accord à chaque fois, sauf réparation accordée d'avance pour une veille, D27) ; Recherche
  documentaire n'a aucun outil qui écrit ou exécute.
- **Veilles** (`start_watch`, `list_watches`, `stop_watch`, décision D26) : Serveurs et
  Développement, qui lancent des travaux longs, peuvent les suivre seuls.
- Les fiches techniques ne font que restreindre : un outil absent de la discussion (par exemple
  `ls`, `find` et `grep`, inactifs par défaut dans Pi) n'est pas ajouté.
- **Reconnaissance** : la ligne de chaque assistant dans le catalogue court tient en 360 caractères
  au plus (environ 90 jetons), porte les mots de son métier et ne partage aucun cas d'appel avec un
  autre ; les cas voisins renvoient l'un vers l'autre dans « hors de mon périmètre » (Documents et
  Recherche documentaire, Tableurs et Schémas, Serveurs et Développement).
- **Vérification** : `tests/unit/jarvis-assistants-catalog.spec.ts` contrôle les fichiers livrés
  (validité, outils existants et au plus juste, 3 à 5 essais avec réponse attendue, un cas hors
  périmètre, catalogue court) ; `tests/core/assistant-first-lot.spec.ts` active Schémas et
  Recherche documentaire par `@id` sur la vraie surface Electron, vérifie leurs consignes et leurs
  outils, puis lance leur jeu d'essai dans l'atelier.

## Mode équipe (A7, livré)

Une demande qui touche plusieurs métiers (« fais le bilan des ventes de mars, puis une note pour la
direction ») est confiée à une **équipe** : Jarvis est le chef d'orchestre, chaque assistant traite
sa part.

- **Déclenchement** :
  - par la reconnaissance : sans assistant actif, quand au moins deux assistants sont proposables,
    le catalogue court invite le modèle à appeler l'outil `team_up` si la demande touche
    plusieurs métiers. En mode « proposer », une fenêtre montre le plan (chaque sous-tâche et son
    assistant) avant tout travail ; un refus garde Jarvis et l'équipe n'est plus proposée dans la
    discussion. Si tous les assistants du plan sont en mode « déléguer », l'équipe part sans
    question ;
  - par `/equipe <demande>` : l'utilisateur la demande explicitement, sans question ; tous les
    assistants peuvent être réunis, même ceux en mode « jamais ». L'équipe est menée par Jarvis :
    un assistant actif est d'abord retiré.
- **Plan** : 2 à 5 sous-tâches, chacune confiée à un assistant existant, dans l'ordre où elles
  doivent se faire. Le plan est validé dans le process main ; un plan invalide est renvoyé au
  modèle avec l'erreur.
- **Sous-tâches** : chacune est un **fil enfant** de la discussion, rangé sous elle dans la barre
  latérale (« Équipe · Tableurs (1/2) »). Son premier message commence par `@assistant` : l'assistant
  y travaille avec sa fiche, ses **seuls outils** et les droits du dossier, jamais plus ; l'outil
  `team_up` n'y est pas offert. Les sous-tâches se suivent ; chacune reçoit la demande, sa part et
  les comptes rendus des précédentes, balisés comme des données.
- **Avancement** : la carte de l'outil montre, pendant le travail, chaque sous-tâche avec son
  assistant et son état (en attente, en cours, terminé, échec), puis la relecture. Le pilote transmet
  désormais le texte des mises à jour d'outil (`onUpdate`), les 2 000 derniers caractères.
- **Relecture finale** : une conversation annexe **sans aucun outil** reçoit la demande et les
  comptes rendus (comme des données) et répond en JSON : « ok » ou « à reprendre » avec au plus cinq
  remarques. Elle utilise le modèle du relecteur de l'approbation automatique (#54) s'il est réglé
  et autorisé, sinon le modèle par défaut, et passe par la passerelle réseau. Une remarque visant
  une sous-tâche lui est **renvoyée une fois** pour correction ; il n'y a pas de seconde relecture.
  Une relecture impossible est signalée, jamais tue.
- **Réponse** : le résultat de l'outil donne à Jarvis chaque compte rendu, les corrections et les
  remarques ; Jarvis rédige la réponse dans la discussion d'origine, en disant quel assistant a fait
  quoi et ce qui reste à vérifier.
- **Limites** : une sous-tâche en échec n'arrête pas les suivantes ; « Arrêter » dans la discussion
  d'origine arrête l'équipe ; une demande d'accord dans un fil enfant le met en attente jusqu'à la
  réponse de l'utilisateur ; chaque sous-tâche a au plus 3 h. Les sous-tâches ne tournent pas en
  parallèle.
- **Code** : `electron/jarvis/team.ts` (plan, messages, relecture, déroulé),
  `assistants-extension.ts` (outil `team_up`, commande `/equipe`), fils enfants par
  `startChildThread` de l'orchestration. Tests : `tests/unit/jarvis-team.spec.ts`,
  `tests/core/assistant-team.spec.ts`.

## Choix arrêtés (19 décembre 2026)

1. **Un seul mot** : « assistant » remplace « profil d'agent » partout, mode développeur compris.
2. **Reconnaissance configurable** : proposer, déléguer directement ou jamais, réglable pour
   l'utilisateur (réglage `assistants.recognition`, défaut « proposer », verrouillable par
   l'agence) et, plus finement, assistant par assistant.
3. **Un carnet par personne** : les leçons d'un utilisateur ne s'appliquent qu'à lui ; un
   administrateur peut promouvoir une leçon dans l'assistant de l'agence (nouvelle version).
4. **Premier lot, dans l'ordre** : Serveurs, Documents, Tableurs, Développement ; puis Schémas et
   Recherche documentaire.
