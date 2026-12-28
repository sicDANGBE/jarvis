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
| [D21](#d21--mode-local-par-défaut)                              | Mode local par défaut                               | 2026-12-16 |
| [D22](#d22--paquets)                                            | Paquets                                             | 2026-12-16 |
| [D23](#d23--identité-sobre-et-réglable)                         | Identité sobre et réglable                          | 2026-12-16 |
| [D24](#d24--suite-bureautique-onlyoffice-hors-ligne)            | Suite bureautique ONLYOFFICE hors ligne             | 2026-12-18 |
| [D26](#d26--veilles)                                            | Veilles : l'agent suit seul un travail              | 2026-12-26 |
| [D27](#d27--réparation-accordée-davance)                        | Réparation accordée d'avance pendant une veille     | 2026-12-26 |
| [D28](#d28--automatisations-approuvées-à-la-création)           | Automatisations approuvées à la création            | 2026-12-27 |

## D1 — Source de la configuration

> **Reporté en partie le 2026-12-16** par [D21](#d21--mode-local-par-défaut) : le serveur de configuration viendra plus tard ; en attendant, Jarvis fonctionne sans lui.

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

**Mise en œuvre (2026-11-29).** Le catalogue `zh-CN` est retiré. Tous les écrans du renderer
passent par les catalogues (garde `renderer-copy` étendue à tout `src/app` et `src/features`). Le
process main a son propre petit catalogue
([`electron/i18n/main-messages.ts`](../apps/desktop/electron/i18n/main-messages.ts)) pour les
dialogues natifs, notifications et menus ; il suit la langue que le renderer lui transmet, et la
garde `main-copy` y refuse un texte en dur. Depuis l'issue #9, ce catalogue couvre aussi les
lignes d'activité de la conversation (« Travail de 12 s », « bash exécuté : … »), les retours des
commandes `/`, les erreurs affichées à l'utilisateur et les libellés des outils intégrés ; la garde
vérifie ces appels (`makeActivityItem`, `withError`, `withSessionError`…) et les libellés d'outils.
Les descriptions d'outils lues par le modèle restent en anglais : elles ne s'affichent pas et les
modèles les suivent mieux ainsi.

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

> **Reporté en partie le 2026-12-16** par [D21](#d21--mode-local-par-défaut) : le dossier propre à Jarvis reste ; l'initialisation depuis un serveur est reportée.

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

**Contrat validé le 2026-12-27 (issue #6) :** [api-initialisation.md](api-initialisation.md).
**Livré (issue #100) :** un bloc `server` dans `jarvis-config.json` met le poste sous la
configuration signée de l'agence ; sans lui, Jarvis reste en mode local (D21).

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

**Précisions (2026-12-20, issue #35).** Jarvis cherche ses mises à jour **sur Internet (GitHub)
quand la passerelle réseau l'autorise, sinon sur le serveur de mise à jour de l'agence** s'il est
configuré. L'authenticité repose sur un **manifeste signé en Ed25519** (`jarvis-update.json`, clé
privée en secret de la CI, clé publique embarquée), qui porte l'empreinte de l'AppImage : l'AppImage
elle-même n'a pas besoin d'être signée. Une version `forced` se télécharge sans question et
s'installe au **prochain moment calme** (aucune réponse en cours), après un avertissement d'une
minute. Le serveur de l'agence peut imposer une version signée par une liste non signée.

**À préciser.** Signature des cibles macOS et Windows (#36).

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

**Livré (issue #37).**

- Réglage « Exécuter les tâches planifiées application fermée » (`tasks.runWhenClosed`, désactivé
  par défaut).
- `--daemon --run-due` lance le même process main sans fenêtre : les tâches et missions dues
  tournent dans des discussions ordinaires, avec la passerelle et les accords habituels, et leur
  compte rendu reste dans l'historique ; le process quitte ensuite.
- Le verrou d'instance unique d'Electron sert de verrou partagé.
- Voir [securite.md](securite.md#tâches-planifiées-application-fermée-sans-root---issue-37-décision-d8).

## D9 — Autonomie de l'AppImage

**Décision.** L'AppImage doit être **autonome** : aucune installation de Pi ni de Node n'est
requise sur le poste.

**Conséquences.**

- L'étape « Installer Pi » disparaît du [README](../README.md) et de
  [exploitation.md](exploitation.md).
- Le lanceur de sous-agents
  ([`pi-subagent-launcher.cjs`](../apps/desktop/resources/pi-subagent-launcher.cjs)) utilise
  le Pi et le Node embarqués (issue #38) ; rien n'est cherché dans le `PATH`.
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

**Mise en œuvre (2026-11-29, issues #19 et #20).** Un dossier appartient **au plus à un projet**
(le rattacher à un autre l'y déplace) : l'héritage reste ainsi sans ambiguïté. Les projets sont
gardés dans l'état de l'application, avec la liste de leurs dossiers ; supprimer un projet garde
ses dossiers et leurs discussions. Héritage des secrets : une autorisation « pour ce projet »
vaut pour tous les dossiers du projet (clé `projet:<id>`), et pour le seul dossier quand il n'est
dans aucun projet. La barre latérale trie par date, par dossier ou par projet.

**À préciser.** Ce que recouvrent les autres « droits » d'un projet (outils autorisés, modèles,
partage entre utilisateurs ?).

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

**Mise en œuvre (2026-11-29, issue #21).** « Demander à côté » sur une sélection ouvre un panneau
à droite ; la session annexe est une session Pi en mémoire, sans outils ni extensions, avec un
répertoire de travail privé et vide. La réintégration met l'échange (questions et réponses) dans
le champ de saisie de la discussion principale, sous un en-tête qui cite le passage ; c'est
l'utilisateur qui l'envoie. Limite : sans extensions, la session annexe ne reçoit pas le jeton de
l'utilisateur ([#18](https://github.com/sicDANGBE/jarvis/issues/18)) ; si la passerelle l'exige,
elle échoue avec un message.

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

**À préciser.** La remontée des traces vers le serveur, qui peut les consulter (l'utilisateur,
un administrateur), la valeur par défaut quand la traçabilité est activée.

## D13 — Administration et catalogue d'outils

> **Complété le 2026-12-16** par [D21](#d21--mode-local-par-défaut) (sans serveur, l'utilisateur du poste administre son Jarvis) et [D22](#d22--paquets) (paquets).

**Décision.**

- Le serveur **valide la liste des outils** disponibles et peut en **proposer** d'autres.
- Des **sessions administrateur** donnent bien plus d'options que les sessions ordinaires.
- On doit pouvoir **proposer facilement des serveurs MCP** et une **bibliothèque de plugins**.

**Livré (issue #33).** Champ `tools` de la configuration : `allowed` (noms ou préfixes `*`),
`suggested` (paquets installés et retirés en un clic par tout utilisateur). Catalogue de serveurs
MCP `mcpServers` (issue #34), identifiants demandés à l'installation et gardés au coffre. Voir
[securite.md](securite.md#outils-validés-par-lagence--issue-33-décision-d13).

**Conséquences.** La liste des outils autorisés fait partie de la réponse d'initialisation
([D4](#d4--configuration-propre-à-jarvis-et-initialisation)). Le rôle administrateur vient de
l'identité ([D6](#d6--authentification)), par exemple un groupe Keycloak. L'écran **MCP servers**
et la page **Skills and extensions** existants servent de base au catalogue.

**Options réservées aux administrateurs (précisé le 2026-11-30, issue #32).** Les fournisseurs
(points d'accès personnalisés, clés d'API, connexion OAuth, limites et tarifs des modèles), les
serveurs MCP, l'activation des extensions et des compétences, le mode de validation « Accès
complet » et le journal d'audit (Paramètres › Activité ; l'indicateur reste visible pour tous).
Le mode développeur (terminal, revue, commandes proposées) reste un réglage de l'agence, distinct
du rôle. Un utilisateur ordinaire ne voit pas ces options et le process main les refuse.

**À préciser.** Le format d'un plugin du catalogue (paquet Pi, serveur MCP, compétence), la
procédure de validation.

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

**Précisé (2026-12-18).** draw.io est un éditeur embarqué (#29). La suite bureautique est embarquée
et s'édite dans Jarvis : voir [D24](#d24--suite-bureautique-onlyoffice-hors-ligne). LibreOffice
installé sur le poste reste utilisé pour les conversions (`office_convert`, #30).

**Précisé (2026-12-19).** Le navigateur intégré garde ses connexions d'un lancement à l'autre
(session persistante). L'utilisateur peut y **importer ses connexions** depuis son propre
navigateur (Chrome, Chromium, Edge, Brave, Vivaldi, Firefox), à son initiative et site par site,
puis les révoquer dans Réglages › Réseau (#80). Le pilotage du navigateur installé de l'utilisateur
par le protocole DevTools n'est pas retenu : il exposerait toute sa session (tous ses sites) à
l'agent et sortirait du périmètre de la passerelle réseau de Jarvis.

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

> **Complété le 2026-12-16** par [D21](#d21--mode-local-par-défaut) : sans agence, l'utilisateur autorise lui-même Internet, en entier ou site par site.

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

**Précisions (2026-12-21, issue #46).** La dictée accepte **deux protocoles** compatibles OpenAI,
au choix dans Réglages › Voix : `/v1/audio/transcriptions` (tranches coupées sur les silences, de 4 à
25 s) et `/v1/realtime` (flux continu par WebSocket, texte affiché pendant que l'on parle). Configuration
recommandée : **Whisper large-v3-turbo sur vLLM** ; Voxtral Mini 4B Realtime sur vLLM pour le temps
réel ; whisper.cpp sur la boucle locale pour un poste sans GPU. Le texte reconnu va dans le champ de
saisie, jamais envoyé sans relecture. Détails : [voix.md](voix.md).

**Précisions (2026-12-23, issue #47).** La synthèse vocale passe par un service compatible OpenAI
(`/v1/audio/speech` : Piper ou Kokoro derrière Speaches, Kokoro-FastAPI, openedai-speech, LocalAI),
par défaut celui de la dictée. Lecture **à la demande** (bouton « Lire » sous chaque réponse),
interruptible à tout moment ; la lecture automatique en conversation vocale reste à faire.

**Précisions (2026-12-23, issue #45).** L'OCR passe par un service réglé dans Réglages › Reconnaissance
de texte : un modèle de vision compatible OpenAI (`/v1/chat/completions`, recommandé : olmOCR 2 sur
vLLM) ou un service au format Mistral OCR (`/v1/ocr`, qui lit aussi les PDF). L'agent a l'outil
`ocr_read` ; pour un modèle sans vision, les images du contexte lui parviennent sous la forme de leur
texte. Détails : [ocr.md](ocr.md).

**À préciser.** La lecture automatique des réponses.

## D19 — Identité visuelle et menu utilisateur

> **Remplacé en partie le 2026-12-16** par [D23](#d23--identité-sobre-et-réglable) pour les couleurs, la typographie et la mise en page ; le menu utilisateur reste.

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

**Mise en œuvre.**

- Identité (#50) : palette **Jarvis** (blanc cassé chaud et anthracite doux, accent indigo),
  palette par défaut des nouvelles installations, les autres restant au choix dans Apparence ;
  rayons agrandis dans `tokens.css` (champ de saisie en pilule, boutons en pilule, cartes et
  fenêtres plus rondes) ; bulles des messages de l'utilisateur teintées de l'accent ; bouton
  d'envoi rond à l'accent. Le contraste du texte est vérifié pour chaque palette, en clair et en
  sombre, par `tests/unit/theme.spec.ts`.
- Transparence (#48) : hors macOS, panneaux opaques à 90 % et cartes opaques.
- Menu du compte (#49) : voir [fonctionnalites.md](fonctionnalites.md#barre-latérale-et-fils-de-conversation).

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

**Livré (issue #51).** IMAP, SMTP et CalDAV, un compte, réglé dans Réglages › Messagerie ;
panneau Messagerie (dossiers, liste, lecture, rédaction, agenda par semaine) et outils de l'agent
(envoi et rendez-vous après accord) ; « Ouvrir dans Thunderbird ». Les messages HTML sont affichés
en texte ; pièces jointes, IDLE, invitations iMIP, CardDAV, `.eml`/`.mbox` et OAuth2 restent à
faire.

## D21 — Mode local par défaut

**Décision.** Jarvis fonctionne **sans aucun serveur de l'agence**. Le mode se déduit de la
configuration : sans fournisseur d'identité (`auth`), Jarvis est en **mode local** ; avec, il est en
**mode administré**. Le code du mode administré est conservé pour plus tard, inactif.

**Conséquences**

- En mode local, l'utilisateur est celui de la session du poste. Il **administre son Jarvis** :
  toutes les pages de réglages lui sont ouvertes, et aucun rôle n'est affiché.
- **Réseau** : l'intranet reste le défaut. Au premier lancement, Jarvis le dit et propose d'autoriser
  Internet ; l'utilisateur peut aussi autoriser un site à la fois, depuis l'avertissement ou depuis
  Réglages > Réseau. Chaque accès reste signalé. Une agence peut toujours imposer ses choix.
- **Fournisseurs** : seuls ceux qui sont configurés apparaissent, avec les modèles que l'utilisateur
  a choisi d'afficher.
- L'AppImage est **autonome** : elle s'installe et démarre sans Internet, sans Node.js ni Pi sur le
  poste. Les polices, l'éditeur de diagrammes et l'agent y sont embarqués.
- Sont **reportés** : l'initialisation depuis un serveur (#6), les profils distribués par l'agence
  (#33) et la partie serveur de #34 et #35.

## D22 — Paquets

**Décision.** Le socle reste minimal ; le reste s'ajoute **à la carte, par paquets**, dans l'esprit
de Node-RED. Pi ne charge que ce que l'utilisateur a installé et activé.

**Conséquences**

- Le format est celui de **Pi** (clé `pi` de `package.json` : extensions, compétences, prompts,
  thèmes), complété par une clé `jarvis` facultative pour ce que l'écran affiche : nom, description,
  catégorie, accès demandés. Un paquet Pi ordinaire reste installable.
- Un paquet vient d'un **dossier ou d'une archive du poste** (sans réseau), d'un dépôt Git ou de npm.
  Les accès réseau passent par la passerelle et sont signalés.
- Avant l'installation, l'écran montre ce que le paquet contient et ce qu'il demande. Un paquet
  exécute du code avec les droits de l'utilisateur : Jarvis le dit, il ne promet pas d'isolation.
- Une **bibliothèque de paquets** sera fournie plus tard ; c'est un fichier d'index, local ou
  servi par l'intranet.

## D23 — Identité sobre et réglable

**Décision.** L'interface est sobre, avec un soin visible dans la typographie et les détails. Les
réglages d'apparence appartiennent à l'utilisateur.

**Conséquences**

- Identité par défaut **Sapin** : neutres très légèrement teintés, un seul accent vert, police Geist
  embarquée, une seule barre de titre, sessions sur une ligne, conversation en colonne.
- Sont réglables : couleur d'accent, teinte du fond, thème clair ou sombre, tailles de l'interface,
  des discussions et du code, polices, densité, largeur, niveau de détail, animations.
- Des **préréglages** appliquent un ensemble cohérent ; un préréglage s'exporte et s'importe.
- Le contraste du texte et de l'accent est corrigé automatiquement pour rester lisible.

## D24 — Suite bureautique ONLYOFFICE hors ligne

**Décision.** La suite bureautique intégrée (#81) repose sur les **éditeurs ONLYOFFICE** (texte,
classeur, présentation) et le convertisseur **x2t** compilé en WebAssembly, dans les constructions
que CryptPad publie pour fonctionner **sans serveur de documents**. Ils sont embarqués dans
l'AppImage et tournent hors ligne, dans un onglet « Document » du panneau latéral.

**Pourquoi.** Fidélité aux formats Office (DOCX, XLSX, PPTX) et OpenDocument, interface complète
pour l'utilisateur, et une API de construction (`Api`) documentée que l'agent sait écrire.
Univer a été écarté (import et export Office payants), Collabora/LibreOffice en WebAssembly
(expérimental, très lourd) aussi ; les composants séparés n'offraient pas l'édition.

**Conséquences**

- **Licence.** Ces composants sont sous **AGPL-3.0**. Ils sont livrés **tels quels**, dans leur
  propre dossier (`onlyoffice/` des ressources), avec la licence et l'adresse de leurs sources
  (`NOTICE.txt`) ; Jarvis (MIT) les charge par leur API, sans les modifier ni les lier à son code.
- **Poids.** Environ 245 Mo avant compression après élagage (aide, langues autres que français et
  anglais, éditeurs mobiles, PDF et Visio retirés) ; l'AppImage reste autonome (D9).
- **Sécurité.** Schéma local `jarvis-office://`, session à part, sans Node ni permission ; leurs
  éventuelles requêtes réseau passent par la passerelle et sont signalées. Les scripts de l'agent
  s'exécutent dans cette vue isolée et sont des écritures pour la validation des actions.
- La fonction « Documents bureautiques » se désactive dans **Paquets** comme les autres (D22).

## D25 — Assistants

**Décision (validée le 19 décembre 2026).** Les profils d'agent de [D17](#d17--profils-dagent) deviennent
des **assistants** : des capacités métier qui ne s'activent qu'au besoin (appel de l'utilisateur ou
demande reconnue), chacune avec une **raison métier**. Un assistant a une **double configuration**
— une fiche métier (mission, quand l'appeler, instructions, livrables) et une fiche technique
(modèle, outils, dossiers, réseau, autonomie, budget) — et un **carnet** de leçons tirées des
réactions de l'utilisateur, relues avant d'être appliquées. Des **missions** régulières ou
déclenchées par un événement sont confiées à un ou plusieurs assistants.

**Livré (issue #44).** Les critères des profils sont tenus :

- généraliste par défaut ;
- les outils transmis à Pi sont ceux de l'assistant, et l'e2e le vérifie ;
- jamais plus de droits que la discussion (#99) ;
- assistants fournis par la configuration de l'agence, verrouillés ;
- dernier choix retenu par dossier.

Voir [assistants.md](assistants.md#assistants-de-lagence-et-mémoire-par-projet-44-livrés).

**Pourquoi.** C'est l'état de l'art des systèmes d'agents fiables : spécialisation, divulgation
progressive (seul un catalogue court entre dans le contexte), délégation dans un contexte séparé,
moindre privilège, mémoire explicite plutôt qu'un apprentissage opaque, jeux d'essai.

**Conséquences.** Un assistant est un paquet ([D22](#d22--paquets)) ; il ne peut que restreindre
les droits du projet ; rien n'est appris en silence ; une leçon ne naît que d'une réaction de
l'utilisateur, jamais d'un contenu lu. Le mot « assistant » remplace « profil d'agent » partout ;
la reconnaissance (proposer, déléguer, jamais) se règle par utilisateur et par assistant ; chaque
personne a son carnet. Détail, catalogue et découpage : [assistants.md](assistants.md).

## D26 — Veilles

**Décision.** L'agent peut **suivre seul un travail long** : il crée, sans demander d'accord, une
**veille** temporaire qui le réveille dans sa discussion quand un événement survient.

**Pourquoi.** Un envoi, une compilation ou un script durent plus longtemps qu'une réponse. Sans
veille, l'agent ne reprend la main que lorsque l'utilisateur écrit ; une tâche planifiée (« humain
obligatoire », sans fin) ne convient pas à un suivi de quelques heures.

**Conséquences**

- Une veille **ne donne aucun droit** : le réveil est un message dans la même discussion, soumis au
  même mode de validation, aux mêmes règles plancher et aux limites de l'assistant en charge. Sans
  personne devant l'écran, une action qui demande un accord est donc refusée, sauf la réparation
  accordée d'avance ([D27](#d27--réparation-accordée-davance)).
- Elle est **bornée** : 24 heures et 100 réveils au plus après le dernier message de l'utilisateur
  qui a lancé une veille, renouvellements par l'agent compris.
- Elle est **visible** au-dessus du champ de saisie et s'arrête d'un clic ; après cet arrêt, l'agent
  ne peut pas en recréer tant que l'utilisateur n'a pas écrit.
- Les tâches planifiées restent la voie des habitudes durables, avec l'accord de l'utilisateur.

## D27 — Réparation accordée d'avance

**Décision.** Au lancement d'une veille, l'utilisateur peut accorder **une commande exacte**, que
l'agent lancera ensuite sans lui, y compris hors du bac à sable (`host_command`). C'est la seule
exception à la règle « un accord à chaque fois » de l'issue #79.

**Pourquoi.** Une veille qui constate une coupure sans pouvoir relancer l'envoi laisse le travail
arrêté jusqu'au retour de l'utilisateur, ce que la veille devait éviter.

**Conséquences**

- L'accord est demandé à un humain dans **tous les modes**, avec la commande entière, son dossier, sa
  durée et le nombre de lancements ; jamais en lecture seule. Il n'y a pas de choix « toujours ».
- Il vaut pour la même commande, le même outil, le même dossier et la même discussion, 10 fois au
  plus, jusqu'à la fin de la veille. **Arrêter** le retire.
- Il n'est gardé qu'en mémoire : fermer Jarvis le retire, la veille continue sans lui.
- Les refus plancher (`sudo`, fichiers de Jarvis, commandes sur le poste interdites par l'agence)
  l'emportent toujours, à l'accord puis à chaque lancement.

## D28 — Automatisations approuvées à la création

**Décision.** Une automatisation (mission, issue #84) que l'utilisateur crée lui-même est
approuvée **une fois, à l'enregistrement**, sur son déclencheur et son action affichés en entier
(script, commande ou texte des étapes). Ses traitements tournent ensuite sans nouvel accord, y
compris une commande hors du bac à sable.

**Pourquoi.** L'issue #84 le demande : une automatisation qui attend un accord à chaque
déclenchement ne sert à rien, et c'est l'utilisateur qui en écrit le contenu, pas l'agent. La
règle « un accord à chaque fois » de l'issue #79 vise les commandes **proposées par l'agent**.

**Conséquences**

- L'accord est redemandé dès que le déclencheur, l'action ou les étapes changent ; le nom et les
  règles se modifient sans accord. Un refus n'enregistre rien.
- Une commande sur le poste exige que l'agence l'autorise (`sandbox.hostCommands`) ; les refus
  plancher (`sudo`, fichiers de Jarvis) l'emportent, à l'enregistrement puis à chaque traitement.
- Les scripts et programmes que la commande nomme sont **figés** (empreinte SHA-256) à l'accord :
  modifiés depuis, ils font refuser le traitement et redemander l'accord. Sinon l'agent, confiné au
  bac à sable, pourrait réécrire un tel script et le faire lancer sur le poste.
- Un traitement qui confie les étapes à l'agent garde la validation ordinaire de ses actions ; un
  script tourne dans le bac à sable, limité au dossier de la mission.
- Accords, refus et traitements vont au journal d'activité (`mission-approved`, `mission-run`).
