# Décisions

Ce document consigne les décisions prises sur la direction de Jarvis. Il sert de base au plan de
développement et aux issues. Chaque décision indique ce qui a été décidé, ce que cela implique
dans le code et ce qui reste à préciser. L'état actuel du code est décrit dans
[fonctionnalites.md](fonctionnalites.md) et [securite.md](securite.md).

| N°                                                              | Sujet                                               | Date       |
| --------------------------------------------------------------- | --------------------------------------------------- | ---------- |
| [D1](#d1--source-de-la-configuration)                           | Source de la configuration                          | 2026-11-26 |
| [D2](#d2--langue)                                               | Langue                                              | 2026-11-26 |
| [D3](#d3--mode-développeur)                                     | Mode développeur                                    | 2026-11-26 |
| [D4](#d4--configuration-propre-à-jarvis-et-initialisation)      | Configuration propre à Jarvis et initialisation     | 2026-11-26 |
| [D5](#d5--coffre-fort-de-secrets)                               | Coffre-fort de secrets                              | 2026-11-26 |
| [D6](#d6--authentification)                                     | Authentification                                    | 2026-11-26 |
| [D7](#d7--plateformes-et-mises-à-jour)                          | Plateformes et mises à jour                         | 2026-11-26 |
| [D8](#d8--exécution-des-tâches-planifiées-hors-application)     | Exécution des tâches planifiées hors application    | 2026-11-26 |
| [D9](#d9--autonomie-de-lappimage)                               | Autonomie de l'AppImage                             | 2026-11-26 |
| [D10](#d10--projets-espaces-de-travail-et-discussions)          | Projets, espaces de travail et discussions          | 2026-11-26 |
| [D11](#d11--conversations-annexes)                              | Conversations annexes                               | 2026-11-26 |
| [D12](#d12--traçabilité-des-actions)                            | Traçabilité des actions                             | 2026-11-26 |
| [D13](#d13--administration-et-catalogue-doutils)                | Administration et catalogue d'outils                | 2026-11-26 |
| [D14](#d14--outils-bureautiques-et-navigateur)                  | Outils bureautiques et navigateur                   | 2026-11-26 |
| [D15](#d15--réglages-administrés-et-paramètres-de-lapplication) | Réglages administrés et paramètres de l'application | 2026-11-27 |
| [D16](#d16--accès-internet-et-traces-des-requêtes)              | Accès Internet et traces des requêtes               | 2026-11-27 |
| [D17](#d17--profils-dagent)                                     | Profils d'agent                                     | 2026-11-27 |
| [D18](#d18--voix-et-reconnaissance-de-texte)                    | Voix et reconnaissance de texte                     | 2026-11-27 |
| [D19](#d19--identité-visuelle-et-menu-utilisateur)              | Identité visuelle et menu utilisateur               | 2026-11-27 |
| [D20](#d20--messagerie-et-agenda)                               | Messagerie et agenda                                | 2026-11-27 |
| [D21](#d21--validation-des-actions-de-lagent)                   | Validation des actions de l'agent                   | 2026-11-29 |
| [D22](#d22--bac-à-sable-des-commandes)                          | Bac à sable des commandes                           | 2026-11-29 |

## D1 — Source de la configuration

**Décision.** La configuration de Jarvis (prompt système, sorties réseau autorisées, modèles,
paquets, savoirs, options) a deux sources :

- **en développement** : un fichier local, utilisé avec un **utilisateur simulé administrateur**
  (`isAdmin: true`) ;
- **en production** : un **serveur de configuration** hébergé sur le cloud de l'agence, à créer
  plus tard.

**Conséquences.**

- Le format signé existant ([`managed-config.ts`](../apps/desktop/electron/jarvis/managed-config.ts))
  reste la référence pour le serveur. Le mode local doit avoir le même schéma, pour qu'un bundle
  passe du développement à la production sans modification.
- La configuration locale n'est acceptée que par une **version de développement**. Une version de
  production l'ignore : un utilisateur ne peut pas contourner la politique de l'agence en déposant
  un fichier.
- L'utilisateur simulé `isAdmin: true` **préfigure les rôles** : le code s'appuie dès maintenant
  sur une identité porteuse de rôles, qui viendra plus tard de l'authentification
  ([D6](#d6--authentification)) et de la réponse d'initialisation.
- Le serveur n'existe pas encore : son API (voir [D4](#d4--configuration-propre-à-jarvis-et-initialisation))
  doit être spécifiée dans le dépôt pour que client et serveur puissent avancer séparément.

**Précisions (2026-11-26).** Une première version prévoyait un jeton admin UUID v4. Elle est
**remplacée** par l'utilisateur simulé `isAdmin: true`, qui préfigure les rôles.

**À préciser.** Le moyen de distinguer une version de développement d'une version de production
(variable de build, canal de publication). La protection contre le retour à un
bundle plus ancien (numéro de séquence ou comparaison d'`issuedAt`), signalée dans
[securite.md](securite.md#configuration-centrale-signée-ed25519--).

## D2 — Langue

**Décision.** Le **français remplace intégralement l'anglais** : dans l'interface, dans les
messages de l'application et dans le prompt système. Par défaut, l'agent est invité à répondre en
français.

**Conséquences.**

- Un catalogue `fr` est ajouté dans [`src/i18n/messages`](../apps/desktop/src/i18n/messages) et
  devient la langue par défaut. Le sort des catalogues `en` et `zh-CN` est à décider : les retirer
  simplifie la maintenance ; les garder ne coûte que leur mise à jour.
- Les textes encore codés en dur hors catalogue (process main, dialogues natifs, notifications,
  descriptions des outils donnés à l'agent, messages d'erreur) passent en français. Le test
  `renderer-copy` sert de garde pour le renderer ; un équivalent est à prévoir pour le process
  main.
- La consigne « réponds en français » fait partie du prompt système de l'agence
  ([D1](#d1--source-de-la-configuration)), avec une valeur par défaut intégrée à Jarvis quand aucune
  configuration n'est chargée.

**Précisions (2026-11-26).** On **garde le catalogue anglais** pour le moment, à côté du
français par défaut. Le catalogue `zh-CN` n'a plus d'usage.

**À préciser.** Le maintien ou non d'un sélecteur de langue dans les réglages.

## D3 — Mode développeur

**Décision.** Le **mode développeur est conservé** (terminal, revue des modifications, worktrees,
outils de développement). Il est activé ou non selon le besoin exprimé par l'utilisateur, sans
être imposé.

**Conséquences.**

- L'interface par défaut est pensée pour un non-technicien : les outils de développement sont
  disponibles mais non mis en avant.
- Le champ `features.developerMode` du bundle de configuration reste la façon dont l'agence peut
  autoriser ou non ce mode.

**À préciser.** Le déclencheur exact : un réglage manuel, ou une activation proposée quand la
demande de l'utilisateur le justifie (par exemple quand l'agent veut ouvrir un terminal). La
liste des outils concernés (terminal, revue, worktrees, outil `bash` de Pi, SSH).

## D4 — Configuration propre à Jarvis et initialisation

**Décision.** Jarvis est **isolé dans sa propre configuration** : il ne partage plus
`~/.pi/agent` avec Pi lancé en terminal. Cette configuration doit pouvoir être fournie par le
serveur.

Scénario cible :

1. le client s'installe ;
2. l'adresse du serveur figure dans la **configuration initiale** de Jarvis ;
3. au premier démarrage, un **appel d'initialisation** récupère la configuration, les modèles et
   les autres informations nécessaires.

**Conséquences.**

- Le dossier de l'agent Pi utilisé par Jarvis devient un dossier propre à Jarvis (par exemple sous
  `~/.config/Jarvis`), au lieu de `~/.pi/agent`. Le pilote passe déjà par un point central
  (`PI_CODING_AGENT_DIR`, [`compat/`](../packages/pi-sdk-driver/src/compat)) qu'il faudra
  généraliser.
- Les fournisseurs, modèles, serveurs MCP et paquets ne sont plus réglés seulement à la main : ils
  peuvent venir de la réponse d'initialisation.
- La découverte des sessions Pi existantes d'un dossier (créées en terminal) n'a plus d'objet par
  défaut et devra être revue.
- Il faut définir comment la configuration initiale est livrée avec le client (fichier à côté de
  l'AppImage, paramètre de premier lancement, valeur intégrée au build de l'agence).

**Précisions (2026-11-26).** Le contrat de l'appel d'initialisation sera **défini ensemble, à
partir des besoins**. Il porte au moins la configuration, les modèles (servis par LiteLLM, voir
[D6](#d6--authentification)), la liste des outils validés ([D13](#d13--administration-et-catalogue-doutils))
et les métadonnées de mise à jour ([D7](#d7--plateformes-et-mises-à-jour)).

**À préciser.** Authentification de l'appel, fréquence de rafraîchissement, comportement hors
ligne.

## D5 — Coffre-fort de secrets

**Décision.** Jarvis dispose d'un **coffre-fort visible dans l'interface**, sur le modèle de
KeePass. L'agent peut **utiliser** un secret **sans jamais accéder à son contenu**. Toute
utilisation d'un secret exige :

- soit une **autorisation explicite** de l'utilisateur au moment de l'usage ;
- soit une **autorisation préalable** que l'utilisateur a enregistrée dans l'environnement de la
  **discussion** ou du **projet**, pour tel ou tel secret.

**Conséquences.**

- Le socle existant ([`secret-vault.ts`](../apps/desktop/electron/jarvis/secret-vault.ts)) apporte
  déjà le chiffrement `safeStorage`, les références `{{secret:nom}}`, la résolution limitée aux
  noms autorisés et le masquage des sorties. Il faut y ajouter :
  - un écran de gestion (créer, modifier, supprimer, rechercher, voir les usages) ;
  - un dialogue d'autorisation au moment de l'usage ;
  - un registre des autorisations par discussion et par projet, consultable et révocable.
- Les identifiants des fournisseurs et des serveurs MCP, aujourd'hui dans `auth.json` et
  `mcp.json`, ont vocation à passer dans le coffre.
- Les limites du masquage relevées dans [securite.md](securite.md#coffre-de-secrets--) restent à
  traiter.

**Précisions (2026-11-26).** La session de l'utilisateur est **déjà déverrouillée** par le SSO,
l'OIDC ou la carte PKCS#11 : pas de mot de passe maître supplémentaire. Les secrets d'un
**projet** sont portés par ce projet ([D10](#d10--projets-espaces-de-travail-et-discussions)).

**À préciser.** L'organisation du coffre (groupes, champs par entrée, pièces jointes), la durée
de validité d'une autorisation ponctuelle.

## D6 — Authentification

**Décision.** L'authentification de l'utilisateur est **entièrement configurable** et peut
combiner :

- **plusieurs fournisseurs Keycloak** (OIDC) ;
- la **carte à puce PKCS#11** ;
- des **en-têtes HTTP** imposés sur certaines requêtes.

Jarvis **encapsule** l'authentification : il authentifie l'utilisateur lui-même, à la place du
proxy d'authentification utilisé aujourd'hui avec opencode.

**Conséquences.**

- La configuration ([D1](#d1--source-de-la-configuration), [D4](#d4--configuration-propre-à-jarvis-et-initialisation))
  décrit les fournisseurs d'identité, les règles de choix entre eux et les en-têtes à injecter, par
  hôte de destination.
- Les jetons (refresh tokens notamment) sont rangés dans le coffre ([D5](#d5--coffre-fort-de-secrets)).
- Les appels de l'agent vers les modèles et les outils doivent passer par un point où Jarvis peut
  ajouter l'authentification. Aujourd'hui, Pi appelle les fournisseurs directement ; ce point
  d'injection est à concevoir dans le pilote, sans réécrire Pi.
- Le schéma OIDC et PKCS#11 de la [spécification](specification.md#7-bis-authentification--oidc-et-pkcs11)
  reste la base ; il passe d'un seul fournisseur à plusieurs.

**Précisions (2026-11-26).** Les modèles sont servis par une passerelle **LiteLLM** : c'est la
destination principale à authentifier, avec le serveur de configuration. La session est ouverte
par SSO, OIDC ou PKCS#11 avant l'usage de Jarvis.

**À préciser.** Les autres destinations (outils internes), le nom et le contenu des en-têtes, le
comportement à l'expiration de la session.

## D7 — Plateformes et mises à jour

**Décision.** Les cibles **macOS et Windows sont conservées** à côté de Linux. La cible finale est
une **mise à jour automatique** :

- quand une nouvelle version est disponible, Jarvis regarde si elle porte le marqueur **`forced`** ;
- si oui, il la récupère et l'installe dès que possible ;
- sinon, il demande à l'utilisateur.

Si la mise à jour automatique de l'AppImage l'exige, l'**AppImage est signée**.

**Conséquences.**

- La vérification actuelle ([`update-checker.ts`](../apps/desktop/electron/platform/update-checker.ts))
  se contente d'ouvrir la page de la release sous Linux ; il faut un vrai mécanisme de
  téléchargement, de vérification et de remplacement de l'AppImage, et l'étendre à macOS.
- Le marqueur `forced` doit être porté par la release (manifeste ou métadonnée), et le canal suivi
  doit être choisi : aujourd'hui seules les releases stables sont vues, jamais les nightly.
- L'authenticité des mises à jour ne peut pas reposer sur `SHA256SUMS.txt` publié dans la même
  release : une signature (de l'AppImage ou du manifeste) est nécessaire.
- La CI doit construire et vérifier les cibles macOS et Windows ; la signature macOS demande un
  compte développeur Apple, la signature Windows un certificat.

**Précisions (2026-11-26).** Le marqueur `forced` est porté par les **métadonnées du serveur
distant**, pour les mises à jour de l'application **et** pour celles de la configuration. Il
servira surtout aux correctifs de bugs et de vulnérabilités.

**À préciser.** Le moment d'installation d'une version `forced` (au prochain démarrage, ou
immédiatement avec redémarrage), et la clé ou le certificat de signature.

## D8 — Exécution des tâches planifiées hors application

**Décision.** Choix délégué, avec trois critères : sécurité, praticité, efficacité. Retenu :

- un **mode sans fenêtre dans le même binaire** (`jarvis --daemon --run-due`), lancé par un timer
  `systemd --user` ;
- le daemon **refuse root** et ne demande jamais d'élévation ;
- un **verrou de fichier** garantit qu'un seul exécuteur traite les tâches à la fois, qu'il
  s'agisse de l'application ouverte ou du daemon ;
- sans `systemd --user`, **repli sur le mode « application ouverte »**, comme aujourd'hui.

**Raisons.**

- Sécurité : aucun droit root, aucun service système, une seule surface de code à auditer.
- Praticité : rien de plus à installer que l'AppImage ; les fichiers sont écrits sous `$HOME`.
- Efficacité : le daemon ne fait que traiter les tâches arrivées à échéance puis s'arrête ; le
  timer `Persistent=true` rattrape les passages manqués.

**Conséquences.** `main.ts` doit traiter `--daemon --run-due` (et `--background` pour
l'autostart) avant de créer une fenêtre. Le socle
[`user-daemon.ts`](../apps/desktop/electron/jarvis/user-daemon.ts) fournit déjà les unités et
l'autostart.

**À préciser.** Le mode d'exécution d'une tâche par le daemon : session Pi sans interface, avec
les outils et les autorisations de secrets de la tâche, et compte rendu déposé dans l'historique.

## D9 — Autonomie de l'AppImage

**Décision.** L'AppImage doit être **autonome** : aucune installation de Pi ni de Node n'est
requise sur le poste.

**Conséquences.**

- L'étape « Installer Pi » disparaît du [README](../README.md) et de
  [exploitation.md](exploitation.md).
- Le lanceur de sous-agents
  ([`pi-subagent-launcher.cjs`](../apps/desktop/resources/pi-subagent-launcher.cjs)) cherche
  aujourd'hui `pi` et `node` dans le `PATH` : il doit utiliser le runtime embarqué.
- Les espaces de travail SSH demandent aujourd'hui Node et Pi sur la machine distante ; leur cas
  est à trancher séparément, la décision portant sur le poste local.

**Précisions (2026-11-26).** Pour le moment, seul le **fonctionnement local** est concerné ; les
espaces de travail SSH sont hors périmètre.

**À préciser.** Le comportement des fonctions qui s'appuient sur des outils du poste (Git pour la
revue et les worktrees, éditeurs, suite bureautique) : dépendance assumée, ou fonction masquée si
l'outil manque.

## D10 — Projets, espaces de travail et discussions

**Décision.** Trois niveaux d'organisation :

| Niveau                | Rôle                                                                                   | Contient                       |
| --------------------- | -------------------------------------------------------------------------------------- | ------------------------------ |
| **Projet**            | Unité de gestion la plus haute. Porte les **secrets**, les **droits** et les réglages. | Une liste d'espaces de travail |
| **Espace de travail** | Le **dossier de contexte de l'IA**. Peut être un **dépôt Git**.                        | 1 à n discussions              |
| **Discussion**        | Une conversation, avec ses conversations annexes ([D11](#d11--conversations-annexes)). | Des conversations annexes      |

- Une discussion appartient **toujours** à un espace de travail.
- Un projet regroupe des dossiers, **de même niveau ou non** dans l'arborescence du disque.
- Un espace de travail peut être créé seul, puis **rattaché à un projet** plus tard ; il hérite
  alors des secrets et des droits du projet.
- La barre latérale trie les discussions **par projet**, **par espace de travail** ou **par date**,
  au choix de l'utilisateur.

**Conséquences.** L'espace de travail correspond à l'actuel « workspace » (un dossier et ses fils),
déjà pris en charge, y compris pour les dépôts Git (revue, worktrees). Il faut ajouter le projet au
catalogue ([`@jarvis/catalogs`](../packages/catalogs)), définir l'héritage des secrets
([D5](#d5--coffre-fort-de-secrets)) et des droits, et revoir la barre latérale.

**Précisions (2026-11-26).** Ces points remplacent la première version de cette décision, qui
permettait des discussions rattachées directement à un projet.

**À préciser.** Ce que recouvrent les « droits » d'un projet (outils autorisés, secrets, modèles,
partage entre utilisateurs ?). Un même dossier peut-il appartenir à plusieurs projets ?

## D11 — Conversations annexes

**Décision.** Une discussion **principale** peut porter des **conversations annexes** (filles) :

- l'utilisateur sélectionne une partie de la conversation (une notion qu'il ne maîtrise pas, un
  passage d'un compte rendu) et ouvre une conversation annexe dessus ;
- la conversation annexe est traitée **en parallèle**, **sans polluer** le fil ni perturber le
  travail de la conversation principale ;
- elle ne dépend **pas d'un espace de travail** : son contexte est **limité**, pris dans la
  discussion (la sélection et ce qui l'entoure), sans accès aux fichiers du dossier ;
- un **bouton** (ou une demande explicite) **réintègre** le contenu de la conversation annexe dans
  la conversation principale ;
- **un seul niveau** : une conversation annexe n'a pas elle-même de conversation annexe.

**Conséquences.** Le code a déjà deux briques proches : les fils enfants créés par l'agent
(orchestration, `parentSessionId`) et la sélection « ajouter au chat » (`Ctrl+L`,
[`annotations/`](../apps/desktop/src/features/conversation/annotations)). Une conversation annexe
est une session Pi sans dossier ni outils de fichiers, amorcée avec la sélection ; la
réintégration ajoute un message explicite dans la conversation principale.

**À préciser.** La forme de la réintégration (résumé généré ou texte choisi), l'affichage
(panneau latéral, onglet), les outils éventuellement autorisés (recherche web ?).

## D12 — Traçabilité des actions

**Décision.** Les actions du harness peuvent être **tracées** : commandes exécutées, appels
d'outils, accès aux secrets.

- **Désactivée par défaut.** Elle s'active **par la configuration centrale**
  ([D1](#d1--source-de-la-configuration)), jamais par l'utilisateur.
- Durée de conservation **configurable**, **14 jours** par défaut.
- Possibilité de **journaliser les commandes sans leur contenu** : le contenu reste privé, au moins
  dans un premier temps.
- La conservation des traces doit **respecter la législation** applicable.

**Cadre légal relevé (France).** Ces éléments sont une première lecture, à valider avec le
délégué à la protection des données (DPO) et un juriste :

- **Information préalable des salariés** : aucune information personnelle sur un salarié ne peut
  être collectée par un dispositif qui n'a pas été porté préalablement à sa connaissance
  (Code du travail, art. L1222-4). L'activation de la traçabilité doit donc être annoncée, et
  Jarvis devrait l'indiquer à l'utilisateur quand elle est active.
- **Consultation du CSE** : dans une entreprise d'au moins 50 salariés, le comité social et
  économique est informé et consulté **avant** la mise en place d'un moyen de contrôle de
  l'activité des salariés (art. L2312-38). Un dispositif mis en place sans cette procédure ne
  peut pas servir de preuve devant le conseil de prud'hommes.
- **Durée de conservation** : la CNIL recommande de conserver les journaux de traçabilité des
  accès et des actions **entre six mois et un an**, au-delà sur justification documentée
  (délibération n° 2021-122 du 14 octobre 2021). La valeur par défaut de **14 jours est bien plus
  courte** : elle convient à un usage de diagnostic, mais pas à la traçabilité de sécurité visée
  par la CNIL. La configuration doit permettre de monter à un an.
- **RGPD** : minimisation (journaliser sans le contenu par défaut va dans ce sens), finalité
  déclarée au registre des traitements, sécurité des journaux eux-mêmes (accès restreint,
  intégrité).

**Conséquences.** Il faut un journal d'audit local, en ajout seul, protégé contre la
modification, avec rotation selon la durée configurée ; un écran pour le consulter ; une mention
visible quand la traçabilité est active. La remontée vers le serveur reste à décider.

**Précisions (2026-11-29).** Le journal est un fichier JSONL quotidien en ajout seul
(`~/.config/Jarvis/audit/`, droits `0600`), dont chaque ligne porte l'empreinte SHA-256 de la
précédente. Une modification ou une suppression est ainsi détectée au démarrage et à la
consultation. Il consigne les décisions d'approbation ([D21](#d21--validation-des-actions-de-lagent)),
les verdicts du relecteur, les refus du bac à sable ([D22](#d22--bac-à-sable-des-commandes)) et les
accès aux secrets (nom seulement). Un échec d'écriture est soit signalé (`best-effort`), soit
bloquant pour les actions conséquentes (`fail-closed`), selon la configuration. L'écran « Activité »
le rend consultable et exportable. Issue [#31](https://github.com/sicDANGBE/jarvis/issues/31).

**À préciser.** La remontée des traces vers le serveur, qui peut les consulter (l'utilisateur,
un administrateur), la valeur par défaut quand la traçabilité est activée.

## D13 — Administration et catalogue d'outils

**Décision.**

- Le serveur **valide la liste des outils** disponibles et peut en **proposer** d'autres.
- Des **sessions administrateur** donnent bien plus d'options que les sessions ordinaires.
- On doit pouvoir **proposer facilement des serveurs MCP** et une **bibliothèque de plugins**.

**Conséquences.** La liste des outils autorisés fait partie de la réponse d'initialisation
([D4](#d4--configuration-propre-à-jarvis-et-initialisation)). Le rôle administrateur vient de
l'identité ([D6](#d6--authentification)), par exemple un groupe Keycloak. L'écran **MCP servers**
et la page **Skills and extensions** existants servent de base au catalogue.

**À préciser.** La liste des options réservées aux administrateurs, le format d'un plugin du
catalogue (paquet Pi, serveur MCP, compétence), la procédure de validation.

## D14 — Outils bureautiques et navigateur

**Décision.**

- Jarvis intègre un **navigateur**.
- Il propose des outils **draw.io** et une **suite bureautique** (traitement de texte, tableur
  type Excel/Calc, présentation) basée sur **LibreOffice/OpenOffice**.
- L'utilisateur peut **fournir sa propre suite bureautique**.

**Conséquences.** Une suite bureautique embarquée alourdirait fortement l'AppImage
([D9](#d9--autonomie-de-lappimage)) : à arbitrer entre une suite fournie par le poste (détectée,
ou choisie par l'utilisateur) et une suite embarquée. Le navigateur intégré s'appuierait sur
Electron (`WebContentsView`), avec les règles de sorties réseau ([`egress-guard.ts`](../apps/desktop/electron/jarvis/egress-guard.ts)).

**Précisions (2026-11-26).** Le navigateur est d'abord **un outil de l'agent**. Il sert aussi à
l'utilisateur pour **automatiser des actions sur des sites qui n'ont pas de serveur MCP**.

**À préciser.** L'outil draw.io (éditeur embarqué ou rendu de fichiers), le mode d'intégration de la
suite bureautique (ouverture externe, conversion en tâche de fond, édition dans Jarvis).

## D15 — Réglages administrés et paramètres de l'application

**Décision.**

- Chaque réglage de Jarvis peut être **administré depuis le serveur de paramètres**, pour tous les
  utilisateurs ou une partie d'entre eux. Pour un réglage, le serveur peut :
  - l'**activer** ou fixer sa valeur ;
  - en faire la **valeur par défaut** ;
  - **autoriser ou interdire** sa modification par l'utilisateur.
- Ces réglages sont visibles dans **Application › Paramètres**. Cet onglet permet de **contrôler
  complètement le fonctionnement du harness** (accès réseau, traces, outils, compétences, serveurs
  MCP, profils d'agent, voix…) et montre les **outils disponibles** : navigateur, draw.io, trousseau
  de clés, suite bureautique, etc.

**Conséquences.** Chaque réglage devient un triplet _valeur / valeur par défaut / verrouillé_,
résolu dans l'ordre : réglage verrouillé par le serveur, choix de l'utilisateur, défaut du serveur,
défaut de Jarvis. L'interface affiche un réglage verrouillé comme tel (non modifiable, avec sa
provenance). Le schéma de la configuration ([D1](#d1--source-de-la-configuration),
[D4](#d4--configuration-propre-à-jarvis-et-initialisation)) porte ces triplets ; la configuration
locale de développement aussi.

**Précisions (2026-11-27).** Le ciblage se fait par **rôles fournis par Keycloak** et, au besoin,
**par utilisateur nommément**.

**À préciser.** La liste des réglages de la première version.

## D16 — Accès Internet et traces des requêtes

**Décision.**

- L'**accès à Internet est un réglage** ([D15](#d15--réglages-administrés-et-paramètres-de-lapplication)),
  administrable par le serveur pour tout ou partie des utilisateurs. L'intranet reste joignable dans
  tous les cas.
- Pendant la phase de développement, Internet peut être activé (développement depuis le domicile).
- **Quand Internet est activé, toutes les requêtes vers Internet sont tracées** sur le poste, avec
  une **rétention de 48 heures**, et peuvent être **envoyées à un serveur de traces**.
- Si l'envoi vers le serveur de traces est activé et que les traces n'ont **pas pu être envoyées
  depuis plus de 48 heures**, le harness **se met en défaut** : il cesse de joindre Internet et
  l'indique à l'utilisateur.

**Conséquences.** La passerelle réseau ([#40](https://github.com/sicDANGBE/jarvis/issues/40)) enregistre
déjà chaque tentative en mémoire ; il faut un journal sur disque (en ajout seul, rotation à 48 h),
l'envoi vers le serveur de traces (par la passerelle elle-même, donc lui aussi tracé et soumis à la
politique) et l'état « en défaut ». Le contenu des requêtes n'est pas tracé, seulement leurs
métadonnées (date, hôte, adresse, port, décision, origine), conformément à
[D12](#d12--traçabilité-des-actions). Le cadre légal de D12 s'applique (information des salariés,
CSE).

**Précisions (2026-11-27).** Faute d'envoi des traces depuis plus de 48 heures, **le harness entier
est coupé**, **sauf s'il fonctionne avec un point d'accès local** (modèle servi sur le poste).

« Local » désigne **le poste ou l'intranet** : un modèle servi sur une adresse de la boucle locale
ou de l'intranet (au sens de la passerelle réseau) maintient le harness en service.

**À préciser.** Le protocole du serveur de traces.

## D17 — Profils d'agent

**Décision.** En plus des serveurs MCP et des **compétences** (nom français des _skills_), on crée
des **profils d'agent** : « Expert Excel », « Expert développement », etc. Selon le profil, le harness
charge plus ou moins de capacités.

**Avis.** L'idée est bonne : c'est le mécanisme des agents spécialisés (sous-agents, GPTs
personnalisés). Trois précautions :

- un profil est un **paquet de configuration**, pas un programme : prompt système, modèle et niveau
  de raisonnement, outils, compétences et serveurs MCP autorisés, mode développeur. Le mode
  développeur ([D3](#d3--mode-développeur)) devient naturellement le profil « Expert
  développement » ;
- il faut un **profil généraliste par défaut** et ne pas obliger l'utilisateur à choisir avant chaque
  question ; Jarvis peut **proposer** un profil adapté à la demande, l'utilisateur garde la main ;
- les profils sont **définis et validés par l'agence** (serveur de paramètres,
  [D13](#d13--administration-et-catalogue-doutils)) ; un utilisateur ne peut qu'**en restreindre** un,
  jamais lui donner plus de droits que ceux de son projet.

**Conséquences.** Le profil se choisit par discussion (comme le modèle aujourd'hui) et se mémorise
par projet ou espace de travail ; il fixe la liste d'outils transmise à Pi pour la session.

**À préciser.** Les profils de la première version, la possibilité pour un utilisateur d'en créer.

## D18 — Voix et reconnaissance de texte

**Décision.** En plus du texte, Jarvis accepte :

- les **images**, avec reconnaissance de texte (**OCR**) ;
- la **voix** de l'utilisateur (**reconnaissance vocale**, _speech to text_) ;
- et peut **répondre à voix haute** (**synthèse vocale**, _text to speech_) si l'utilisateur le
  souhaite.

**Conséquences.** Pour respecter « aucune donnée ne sort du poste » et l'intranet par défaut, ces
traitements doivent tourner **sur le poste** (moteurs locaux embarqués) ou sur un **service de
l'intranet** déclaré dans la configuration, jamais sur un service Internet par défaut. Les images
sont déjà acceptées en pièce jointe et transmises aux modèles qui les lisent ; l'OCR sert aux modèles
sans vision et aux documents numérisés. Chaque fonction est un réglage
([D15](#d15--réglages-administrés-et-paramètres-de-lapplication)). Les moteurs locaux alourdissent
l'AppImage ([D9](#d9--autonomie-de-lappimage)) : modèles téléchargés à la demande depuis l'intranet,
ou embarqués.

**Précisions (2026-11-27).** L'OCR et la voix passent par des **points d'accès configurés**
(serveurs de l'agence). Le rôle du harness est de **capter la voix et de l'envoyer tranche par
tranche** au point d'accès, puis d'afficher le texte reconnu ; même principe pour l'OCR et la
synthèse. Pour la phase de test, un **modèle Whisper** est disponible. Aucun moteur n'est donc
embarqué dans l'AppImage.

Le point d'accès de reconnaissance vocale est **compatible OpenAI** (`/v1/audio/transcriptions`).
Pour la phase de test, c'est celui de l'**API Albert** (Whisper). Ce service étant sur Internet, son
hôte doit être autorisé dans la configuration de développement (`egress.hosts`), et chaque envoi est
signalé par la passerelle réseau.

**Précisions (2026-11-29).** En production, la reconnaissance vocale passe par les **serveurs
Whisper du bureau** (intranet). Un moteur embarqué (whisper.cpp) a été étudié puis **écarté**
(issue [#56](https://github.com/sicDANGBE/jarvis/issues/56)). Mesuré sur CPU, il atteint le temps
réel avec le modèle `small` (environ 2 s pour 10 s de parole). Ces mesures servent à
dimensionner les serveurs : tranches de moins de 30 s découpées sur les silences, fenêtre audio
ajustée à la tranche, recherche en faisceau, `large-v3-turbo` si les serveurs ont un GPU.

**À préciser.** La taille des tranches, le point d'accès de synthèse vocale et celui de l'OCR.

## D19 — Identité visuelle et menu utilisateur

**Décision.**

- Visuel **plus rond, plus chaleureux, moins austère**, sur le modèle de Gemini : angles arrondis,
  surfaces douces, champ de saisie en pilule, couleurs moins grises.
- Le **mode transparent** est à retravailler : sous Linux, la fenêtre devient entièrement
  transparente et illisible.
- Le **menu en bas à gauche** (bloc utilisateur) s'inspire de Claude : statistiques d'utilisation,
  aide, « En savoir plus », **journal des modifications** (rappel des nouveautés entre deux
  versions), tutoriel si nécessaire, paramètres.

**Conséquences.** La refonte passe par les jetons de style (`src/styles/tokens.css`) plutôt que
par des retouches écran par écran. Le journal des modifications suppose des notes de version
rédigées à chaque release (workflow de publication) et un affichage des nouveautés au premier
lancement d'une nouvelle version.

## D20 — Messagerie et agenda

**Décision.** Un serveur de messagerie est connecté à Jarvis. On veut faciliter l'accès de
l'utilisateur à ses **mails** et à son **agenda**, avec une interface **proche de Thunderbird**, voire
Thunderbird incrusté.

**Avis.** Incruster Thunderbird lui-même dans Jarvis n'est pas réaliste : c'est une application
séparée, qu'Electron ne peut pas afficher dans sa fenêtre (surtout sous Wayland). Deux voies
réalistes, cumulables :

- une **vue Messagerie et Agenda dans Jarvis**, à l'ergonomie proche de Thunderbird (dossiers,
  liste, lecture, rédaction ; vue agenda), branchée sur le serveur de l'agence ;
- des **outils pour l'agent** (chercher, lire, préparer un brouillon, proposer un rendez-vous), l'envoi
  restant soumis à la validation de l'utilisateur, comme prévu dans la spécification ;
- et, si Thunderbird est installé sur le poste, un bouton pour **ouvrir le message dans
  Thunderbird**.

**Conséquences.** Les mots de passe ou jetons vont dans le coffre ([D5](#d5--coffre-fort-de-secrets)) ;
les serveurs sont déclarés dans la configuration ; les connexions passent par la passerelle
réseau.

**Précisions (2026-11-27).** Le serveur de l'agence est en **IMAP/SMTP** pour la messagerie et
**CalDAV** pour l'agenda. Jarvis doit prendre en charge **le plus de formats possible** :

| Domaine    | Protocoles et formats visés                                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Messagerie | IMAP (IDLE pour la réception en direct), SMTP, POP3 en option ; plus tard JMAP, Exchange (EWS) et Microsoft Graph via des connecteurs             |
| Messages   | MIME complet : texte, HTML (affiché en bac à sable, images distantes bloquées par défaut), pièces jointes, encodages, S/MIME et OpenPGP à prévoir |
| Fichiers   | Import et export `.eml` et `.mbox` ; ouverture des `.msg` d'Outlook                                                                               |
| Agenda     | CalDAV, fichiers iCalendar (`.ics`), invitations iMIP (accepter, refuser) ; abonnements `.ics` en lecture                                         |
| Contacts   | CardDAV et vCard (`.vcf`)                                                                                                                         |
| Authentif. | Mot de passe (dans le coffre), OAuth2 / SSO Keycloak (XOAUTH2) quand le serveur le permet                                                         |

L'architecture sépare les **connecteurs** (un par protocole) d'un **modèle commun** (comptes,
dossiers, messages, événements, contacts) : l'interface et les outils de l'agent ne dépendent
que du modèle commun.

**À préciser.** L'ordre de prise en charge au-delà d'IMAP/SMTP/CalDAV.

## D21 — Validation des actions de l'agent

**Décision.** Les actions conséquentes de l'agent (exécution, écriture, réseau, outils MCP, secrets)
sont soumises à une **validation configurable** :

- cinq modes, choisis par discussion : **lecture seule**, **demander** (par défaut),
  **personnalisé** (outils et préfixes de commande autorisés), **approbation automatique** et
  **accès complet** ;
- les modes et listes sont des réglages administrés ([D15](#d15--réglages-administrés-et-paramètres-de-lapplication)) ;
  l'utilisateur ne peut que **restreindre** ce que l'agence autorise ;
- des **règles plancher** s'appliquent dans tous les modes, accès complet compris. Sont toujours
  refusés : l'accès aux fichiers de Jarvis (coffre, `auth.json`, traces, audit), `sudo` et l'écriture
  hors de `$HOME`. Demandent toujours un humain : les fichiers qui s'exécutent plus tard (hooks Git,
  CI, `.envrc`, `.npmrc`…), les tâches planifiées, compétences et extensions, l'envoi d'un secret,
  l'exécution d'un fichier téléchargé par l'agent ;
- en **approbation automatique**, un **second modèle relecteur** juge chaque action. Il ne peut que
  transformer une demande d'accord en autorisation. Il ne voit jamais le contenu lu par l'agent. Une
  erreur ou un doute ramène à l'humain. Après 5 refus consécutifs, le mode est suspendu pour le tour.
  Un mode observation permet de l'évaluer avant activation.

**Conséquences.** Une extension intégrée de Pi intercepte chaque appel d'outil (événement
`tool_call`) ; la décision est prise dans le process main ; chaque décision va au journal d'audit
([D12](#d12--traçabilité-des-actions)). Issues [#53](https://github.com/sicDANGBE/jarvis/issues/53) et
[#54](https://github.com/sicDANGBE/jarvis/issues/54).

**À préciser.** Le mode par défaut de chaque profil d'agent ([D17](#d17--profils-dagent)), le modèle
relecteur de la première version.

## D22 — Bac à sable des commandes

**Décision.** L'outil `bash` de Pi, les serveurs MCP lancés en stdio et les commandes proposées
s'exécutent dans un **bac à sable sans root**, porté par un lanceur Rust embarqué
(`jarvis-sandbox`), en deux couches :

1. **toujours** : Landlock (fichiers ; réseau TCP limité au port du proxy, noyau ≥ 6.7) et
   seccomp (pas d'UDP ni de socket raw ; pas de réseau du tout sur un noyau plus ancien) ;
2. **quand les user namespaces sont permis** (profil AppArmor installé par l'administrateur) :
   bubblewrap embarqué, avec un réseau isolé dont la seule sortie est le proxy, et un `/tmp` et un
   `$HOME` privés.

Le réseau du bac à sable passe par un proxy du process main qui applique la politique de la
passerelle et avertit l'utilisateur. Le coffre, `~/.config/Jarvis`, `~/.ssh` et `~/.gnupg` sont
inaccessibles.

**Conséquences.** La limite « processus enfants » de la passerelle réseau est levée pour ces
commandes. Les conteneurs (Docker, Podman, OpenShell) et firejail sont écartés, car ils demandent
root ou une installation. Le risque résiduel de la couche 1 seule (connexion TCP vers une adresse IP
littérale sur le port du proxy) est documenté dans [securite.md](securite.md) une fois le bac à
sable livré. Issue [#55](https://github.com/sicDANGBE/jarvis/issues/55).

**À préciser.** Le périmètre du terminal intégré en mode développeur ; le bac à sable sous macOS et
Windows.
