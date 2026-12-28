# Sécurité

Ce document décrit les mécanismes de sécurité présents dans le code de Jarvis, leur état réel et
leurs limites connues. Il distingue ce qui protège déjà l'application de ce qui n'existe encore
que sous forme de socle (code testé mais non branché) ou de spécification.

| Mécanisme                                               | État                  | Code                                                                                             |
| ------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------ |
| Isolation du renderer (sandbox, contextIsolation)       | ✅ Opérationnel       | [`electron/main.ts`](../apps/desktop/electron/main.ts)                                           |
| Validation des IPC, contrôle de la frame émettrice      | ✅ Opérationnel       | [`electron/ipc/`](../apps/desktop/electron/ipc)                                                  |
| Isolation des vues d'extension                          | ✅ Opérationnel       | [`electron/extensions/`](../apps/desktop/electron/extensions)                                    |
| Lanceur Linux et sandbox Chromium                       | ✅ Opérationnel       | [`scripts/after-pack-linux-launcher.cjs`](../apps/desktop/scripts/after-pack-linux-launcher.cjs) |
| Profil AppArmor pour l'admin                            | ✅ Fourni, à déployer | [`resources/linux/apparmor-jarvis`](../apps/desktop/resources/linux/apparmor-jarvis)             |
| Configuration signée Ed25519                            | ✅ (issue #100)       | [`electron/jarvis/init-server.ts`](../apps/desktop/electron/jarvis/init-server.ts)               |
| Passerelle réseau (intranet par défaut)                 | ✅ Opérationnel       | [`electron/jarvis/network-gateway.ts`](../apps/desktop/electron/jarvis/network-gateway.ts)       |
| `fetch` gardé des outils (`egress-guard`)               | 🧱 Socle non branché  | [`electron/jarvis/egress-guard.ts`](../apps/desktop/electron/jarvis/egress-guard.ts)             |
| Coffre-fort : écran de gestion (Réglages › Coffre-fort) | ✅ Opérationnel       | [`electron/jarvis/vault-service.ts`](../apps/desktop/electron/jarvis/vault-service.ts)           |
| Coffre-fort : utilisation par les outils, autorisations | ✅ Opérationnel       | [`electron/jarvis/secrets-extension.ts`](../apps/desktop/electron/jarvis/secrets-extension.ts)   |
| Tâches planifiées application fermée, sans root         | ✅ (#37)              | [`electron/jarvis/user-daemon.ts`](../apps/desktop/electron/jarvis/user-daemon.ts)               |
| OIDC, PKCS#11                                           | 📐 Spécifié           | [specification.md §7 bis](specification.md#7-bis-authentification--oidc-et-pkcs11)               |

Les quatre modules du socle sont couverts par
[`tests/unit/jarvis-security.spec.ts`](../apps/desktop/tests/unit/jarvis-security.spec.ts), exécuté
par la CI et par le workflow AppImage. **Aucun n'est appelé par l'application** : leur protection
n'est donc pas effective aujourd'hui.

## Protections déjà actives

### Fenêtres et renderer

- Les fenêtres sont créées avec `sandbox: true`, `contextIsolation: true` et
  `nodeIntegration: false`. Le renderer n'accède qu'à l'API `window.piApp` exposée par le preload.
- La navigation et l'ouverture de nouvelles fenêtres sont interceptées (`will-navigate`,
  `setWindowOpenHandler`) : les liens externes sont ouverts dans le navigateur du système, et
  seulement s'ils sont en `https`, ou en `http` vers la machine locale.
- Une seule instance de l'application tourne à la fois (`requestSingleInstanceLock`), et un bail
  de session empêche deux processus d'ouvrir le même fil.
- Les gardes de CI interdisent au renderer d'importer Node, Electron ou le code hôte, et rejettent
  tout usage direct d'`ipcMain` hors du module d'enregistrement.

### IPC

Chaque requête est validée dans
[`request-validation.ts`](../apps/desktop/electron/ipc/request-validation.ts) (champs inconnus
refusés, identités malformées refusées). Les IPC sensibles (revue, vues d'extension, modèles
d'atelier, brouillons) passent par
[`mainFrameHandler`](../apps/desktop/electron/ipc/main-frame-ipc.ts), qui refuse tout émetteur
autre que la frame principale de la fenêtre propriétaire.

### Vues d'extension

Une vue d'extension tourne dans une iframe d'origine opaque (`allow-scripts` seulement), reçoit un
`MessagePort` dédié et ses fichiers par le protocole `pi-extension://`, limité au dossier de
l'extension. Une CSP par connexion interdit les requêtes réseau, les workers et les frames
imbriquées. Les actions hôte (ouvrir un fichier, un lien, un fil, créer un brouillon) sont
revérifiées dans le process main et limitées aux fils du dossier de la vue.

> Ces protections concernent la **vue** (le panneau). Le code « backend » d'une extension Pi, lui,
> s'exécute dans le process main avec les droits de l'utilisateur, comme dans Pi en terminal.

## Configuration centrale signée Ed25519 — ✅ (issue #100, contrat de l'issue #6)

Quand `jarvis-config.json` porte un bloc `server: { url, publicKeys }`, Jarvis demande sa
configuration au serveur de l'agence ([contrat](api-initialisation.md),
[`init-server.ts`](../apps/desktop/electron/jarvis/init-server.ts)). Ce bloc est lu dans toutes les
versions ; la configuration servie remplace alors le reste du fichier.

**L'appel**

- C'est un `GET` sans donnée du poste : seulement `Accept`, `User-Agent: Jarvis`, `If-None-Match`
  et, une fois l'utilisateur connecté, son jeton OIDC.
- Il passe par la passerelle réseau et la pile réseau de Chromium (autorité de certification de
  l'agence). L'hôte du serveur reste joignable quelle que soit la politique réseau.
- HTTPS est obligatoire, sauf vers la boucle locale.

**La vérification de l'enveloppe** (`openInitEnvelope`, puis `openSignedConfig`)

1. `keyId` choisit la clé parmi `server.publicKeys` ; sans `keyId`, chaque clé est essayée
   (rotation des clés).
2. La signature Ed25519 porte sur les octets exacts du payload.
3. Le contenu est validé (`parseManagedConfig`), y compris les réglages : une clé inconnue est
   refusée.
4. Un bundle expiré ou daté de plus de 5 minutes dans le futur est refusé.
5. Un bundle qui porte `llm.apiKey` est refusé : aucune clé en clair ne vient du serveur.
6. Un bundle plus ancien que le cache est refusé (anti-retour arrière, #5).

**Le cache et l'application**

- L'enveloppe valide est gardée telle quelle (`init-config.json`, droits 0600) et revérifiée à
  chaque démarrage. Un bundle invalide n'écrase jamais le cache.
- S'appliquent à chaud : les réglages et leurs verrous, le réseau, les assistants, le prompt, les
  validations et le mode développeur.
- Le reste (passerelle LiteLLM, identité, bac à sable, audit, mises à jour, paquets) demande un
  redémarrage, que Jarvis propose par une notification et un bouton dans Réglages › Application.

**Les cas défavorables**

- **Mode restreint** : sans configuration valide (cache absent ou expiré), Jarvis reste en intranet
  seul. Internet et les hôtes ouverts par l'utilisateur sont fermés, et l'utilisateur en est
  averti. Une configuration expirée continue d'encadrer Jarvis : verrous et identité.
- **`403`** : Jarvis se verrouille avec le message du serveur (texte brut, 300 caractères) et ne
  lance plus de tâche planifiée en son absence. Le refus est gardé (`init-denied.json`) jusqu'à la
  prochaine réponse favorable.

**Limites connues**

- Le bloc `server` est dans un fichier que l'utilisateur peut modifier : un utilisateur qui retire
  ce bloc repasse en mode local. Empêcher cela suppose un fichier qui n'appartient pas à
  l'utilisateur (droits du système, AppArmor), hors du périmètre d'une installation sans root.
- Le verrou du `403` est celui de l'interface, comme la connexion OIDC.
- L'appel avec le jeton OIDC est vérifié par les tests unitaires ; son e2e demande le Keycloak de
  développement.

## Outils validés par l'agence — ✅ (issue #33, décision D13)

Le champ `tools` de la configuration de l'agence (servie par son serveur ou locale) :

- `allowed` liste les outils que l'agent peut appeler : des noms (`read`), des préfixes terminés
  par `*` (`office_*`) ou `*` pour tous. Absent, tous les outils restent disponibles.
- Un outil hors de la liste est **retiré** des outils de la session au démarrage et avant chaque
  tour : le modèle ne le voit pas. Un appel qui arriverait quand même est **refusé** avant toute
  demande d'accord, journalisé (`approval`, `denied`, `rule`, raison `tools.allowed`), et l'agent
  reçoit la raison. L'extension `jarvis-tool-policy`, cachée et toujours chargée, passe avant les
  validations.
- Le filtre vaut pour tous les outils : ceux de Pi, des extensions, des paquets, et les outils MCP
  tels que Pi les nomme. Un assistant ne peut que restreindre cette liste.
- Réglages › Application marque « Non validé par l'agence » les outils hors de la liste.
- `suggested` propose jusqu'à 50 paquets d'outils (`id` = nom du paquet, libellé, source git en
  https/ssh, dossier ou archive). Ils apparaissent dans Réglages › Paquets, groupe « Proposés par
  l'agence », et s'installent **en un clic pour tous les projets, par tout utilisateur** : l'agence
  s'en porte garante. La page Paquets s'ouvre alors aux utilisateurs ordinaires, réduite à ce
  groupe. Jarvis refuse un paquet reçu dont le nom diffère de l'`id` proposé, et un `id` que
  l'agence ne propose pas. Le téléchargement git passe par la passerelle réseau.

Limite : un outil proposé n'est pas ajouté d'office à `allowed` ; l'agence liste aussi ses outils.

## Catalogue de serveurs MCP de l'agence — ✅ (issue #34, décision D13)

- `mcpServers` (50 au plus) décrit des serveurs HTTP (`url`, `headers`) ou locaux (`command`,
  `args`, `env`). Les valeurs ne citent que des secrets déclarés dans `secrets` de l'entrée, par
  `{{secret:nom}}` ; un secret sert à un seul serveur du catalogue. Pas d'identifiants dans l'URL.
- Tout utilisateur installe un serveur en un clic depuis Réglages › Paquets : l'agence s'en porte
  garante. Jarvis l'écrit dans le `mcp.json` global avec les références seulement ; la valeur saisie
  va au coffre (chiffré par le trousseau) et le secret est **lié** au serveur (nom et URL ou
  commande), comme les clés déplacées par #15. Sans trousseau, l'installation est refusée.
- Le main refuse un identifiant que l'agence ne propose pas ; les valeurs saisies sont validées
  (10 au plus, 8 Kio chacune) et ne repassent jamais vers l'interface.
- Retirer le serveur l'enlève du `mcp.json` ; le secret reste au coffre, où l'utilisateur le gère.
- Un serveur local tourne dans le bac à sable des commandes, comme tout serveur stdio (#55).

## Passerelle réseau — ✅

Règle du projet : **aucune métrique ni télémétrie ne sort du poste**, **intranet par défaut**, et
**l'utilisateur est averti de chaque tentative d'accès réseau** (issue
[#40](https://github.com/sicDANGBE/jarvis/issues/40)).

[`network-gateway.ts`](../apps/desktop/electron/jarvis/network-gateway.ts) est installée dans
`main.ts` avant tout autre code :

- **Sockets Node du process main** : `net.Socket.prototype.connect` est intercepté. Tout ce qui
  passe par `net`, `tls`, `http`, `https` ou `fetch` (SDK des fournisseurs, Pi, MCP en HTTP,
  vérification de mise à jour) est concerné. Une adresse littérale est jugée immédiatement ; un nom
  d'hôte l'est **après sa résolution DNS et avant la connexion** : un nom qui se résout vers une
  adresse publique est bloqué, quel que soit son nom.
- **Chromium** : chaque session (`session-created`) reçoit un filtre `webRequest` qui applique la
  même politique aux requêtes `http`, `https`, `ws` et `wss` des fenêtres.
- **Politique** : `intranet` par défaut (boucle locale ; adresses privées 10/8, 172.16/12,
  192.168/16, 100.64/10, 169.254/16, IPv6 ULA et lien local ; hôtes autorisés par la
  configuration), `allowlist`, `deny-all` ou `open`. Un nom qui se résout à la fois vers
  l'intranet et vers Internet est bloqué. La politique viendra de la configuration de l'agence
  (issues #3 et #4).
- **Avertissement** : chaque tentative, autorisée ou bloquée, est envoyée aux fenêtres et affichée
  en bas à droite (`NetworkNotices`, sur tous les écrans, réglages compris), avec l'hôte, l'adresse
  et la raison. La boucle locale n'est pas
  signalée (ce n'est pas du réseau). Les 200 dernières tentatives sont consultables
  (`getNetworkActivity`).
- **Appels propres à Jarvis** : la vérification automatique des mises à jour (GitHub, donc
  Internet) n'est **pas lancée** tant que la politique ne l'autorise pas ; la vérification manuelle
  passe par la passerelle et l'utilisateur voit le refus. Le correcteur orthographique de Chromium,
  qui télécharge ses dictionnaires chez Google, est désactivé.
- **Télémétrie** : les métriques de Pi passent par un adaptateur « noop » (rien n'est exporté) et
  Pi n'a plus de télémétrie d'installation depuis sa version 1.7. En revanche, Pi ajoute sans
  réglage possible des en-têtes d'attribution à pi.dev aux requêtes vers certains fournisseurs
  (OpenRouter, NVIDIA, OpenCode). Le driver les retire avant chaque requête (extension cachée
  `jarvis-provider-attribution`), sauf si l'utilisateur a lui-même configuré l'en-tête pour ce
  fournisseur. Electron et Jarvis n'envoient rien ; la passerelle bloquerait de toute façon un
  envoi vers Internet.

Tests : [`jarvis-network.spec.ts`](../apps/desktop/tests/unit/jarvis-network.spec.ts) (vraies
sockets) et [`network-gateway.spec.ts`](../apps/desktop/tests/core/network-gateway.spec.ts)
(application Electron).

**Limites connues**

- **Processus enfants** : l'outil `bash` de Pi, les commandes proposées et les serveurs MCP
  stdio tournent dans le bac à sable des commandes (issue #55, voir plus bas) ; leur seul accès
  réseau est le proxy de Jarvis, qui applique cette passerelle et avertit l'utilisateur. Restent
  hors du bac à sable : le terminal intégré (mode développeur) et `git` lancé par l'application
  elle-même (revue, arbres de travail).
- **SSH** : avant de lancer `ssh` pour tester un hôte (Réglages › SSH) ou parcourir un dossier
  distant, Jarvis lit la configuration effective (`ssh -G`, sans connexion) et soumet à la passerelle
  la première machine contactée (le premier rebond `ProxyJump`, sinon `HostName`) : l'utilisateur
  est averti et une adresse Internet est refusée en mode intranet. La session distante elle-même
  (`ssh` lancé par le runtime) et un `ProxyCommand` écrit à la main restent hors de ce contrôle.
- Avec un **proxy** (`NODE_USE_ENV_PROXY` côté Node, proxy système côté Chromium), la passerelle
  Node voit l'adresse du proxy et non la destination finale : un proxy de l'intranet qui relaie
  vers Internet n'est pas bloqué côté Node. Côté Chromium, l'URL réelle est contrôlée.
- La décision repose sur la résolution DNS faite par la passerelle ; un serveur DNS de l'intranet
  compromis peut toujours orienter une connexion vers une autre adresse privée.

### Accès Internet et traces — ✅

- L'accès à Internet est le réglage administré `network.internet` (issues #41, #42) : désactivé, seuls
  le poste et l'intranet sont joignables ; activé, la passerelle s'ouvre (sauf `deny-all`), chaque
  accès restant signalé.
- En **mode local** (décision D21, issue #63), l'utilisateur décide : au premier lancement, la page
  d'accueil propose de rester sur le réseau local ou d'autoriser Internet. `network.hosts` autorise
  des sites un par un, depuis l'avertissement d'un accès bloqué ou depuis Réglages > Réseau. Les
  deux réglages peuvent être imposés ou verrouillés par une agence ; `deny-all` l'emporte toujours.
- Un retrait d'autorisation **ferme les connexions déjà ouvertes** du process main vers les hôtes qui
  ne sont plus permis.
- Le correcteur orthographique de Chromium, qui télécharge ses dictionnaires chez Google hors de la
  passerelle, est désactivé. Le test `local-mode.spec.ts` vérifie qu'un démarrage ne contacte rien.
- **Internet actif ⇒ chaque tentative vers une adresse Internet est tracée** dans
  `~/.config/Jarvis/traces/internet.jsonl` : date, origine, hôte, adresse, port, décision, raison ;
  **jamais le contenu**. Rétention **48 heures** (purge au démarrage et à chaque envoi).
- Si `traces.internet.upload` est actif, les traces sont envoyées toutes les 15 minutes au serveur
  de traces (`traces.url` de la configuration), par la passerelle. **Sans envoi réussi depuis plus de
  48 heures, le harness se met en défaut** : Internet est coupé (poste et intranet seulement, donc
  seul un point d'accès local reste utilisable) et l'utilisateur est averti, jusqu'au prochain envoi
  réussi.
- Limites : les traces couvrent les connexions vues par la passerelle (process main, Chromium et
  proxy du bac à sable), pas celles du terminal intégré ; le fichier est protégé par les droits Unix (`0600`), pas
  chiffré ni signé.

### Dictée — ✅ (issue #46)

- Le micro n'est ouvert qu'à la demande de l'utilisateur (bouton du champ de saisie) et fermé à
  l'arrêt de la dictée ou à la sortie de la discussion. L'audio passe du renderer au process main par
  IPC, validé (session de la fenêtre émettrice, octets bruts, 64 Ko au plus par envoi).
- Le process main envoie l'audio au service réglé (`voice.transcription.url`), par `fetch` ou
  WebSocket : la passerelle juge et signale chaque connexion. Réglages › Voix avertit quand le service
  n'est pas sur le poste.
- La clé du service est un secret du coffre-fort, désigné par son nom ; elle n'apparaît ni dans les
  réglages, ni dans les journaux, ni dans le contexte du modèle. Ni l'audio ni le texte ne sont
  écrits sur le disque. Voir [voix.md](voix.md).

### Lecture à voix haute — ✅ (issue #47)

- Le texte d'une réponse n'est envoyé au service de synthèse (`voice.speech.url`, par défaut celui
  de la dictée) que sur un clic de l'utilisateur sur « Lire » ; le process main valide la demande
  (texte de 1 000 caractères au plus) et l'envoie par la passerelle, qui signale chaque accès.
- Une seule demande par fenêtre : la suivante ou l'arrêt annule la précédente, si bien que rien ne
  continue de partir après un arrêt. Le son revient en mémoire (32 Mo au plus par morceau), n'est
  jamais écrit sur le disque, et la clé éventuelle reste dans le coffre-fort.

### Reconnaissance de texte — ✅ (issue #45)

- Une image ou un document n'est envoyé qu'au service d'OCR réglé (`ocr.url`), depuis le process
  main : la passerelle juge et signale chaque connexion. Réglages avertit quand le service n'est pas
  sur le poste.
- `ocr_read` ne lit que le dossier de la discussion et les dossiers accordés (chemins résolus, liens
  compris) ; 20 Mo au plus. Un PDF est rendu en images par `pdftoppm` dans le bac à sable, sur une
  copie dans un dossier temporaire supprimé ensuite.
- La clé éventuelle reste dans le coffre-fort ; le texte reconnu est gardé en mémoire (cache par
  empreinte) et n'est écrit sur le disque que comme résultat d'outil de la transcription. Voir
  [ocr.md](ocr.md).

### Paquets — ✅ (issues #72 à #75)

- Un paquet est **copié puis lu sans être exécuté** ; l'utilisateur voit son contenu, son origine et
  ses accès déclarés avant de l'installer. Jarvis ne lance ni `npm` ni aucun script d'installation.
- Sont refusés : un chemin ou un lien qui sort du paquet, un fichier spécial, plus de 300 Mo, une
  adresse Git autre que `http(s)` ou contenant un mot de passe. Le clonage se fait sans hook, sans
  sous-module et sans redirection, après accord de la passerelle réseau.
- Installer, activer et retirer sont réservés aux administrateurs, et n'acceptent que la fenêtre
  principale (`mainFrameHandler`) : une vue d'extension ne peut pas installer un paquet.
- **Limite** : un paquet activé exécute du code dans le process main, avec les droits de
  l'utilisateur. Ses accès déclarés informent, ils ne contraignent pas. Ses connexions passent par la
  passerelle ; les programmes qu'il lance n'y passent pas.
- Un **assistant** (issue #94) n'est que du JSON validé, jamais du code. Tout utilisateur peut
  l'importer ou le créer dans l'atelier : sa fiche technique ne peut que **restreindre** les outils
  de la discussion. L'import d'un `.tgz` l'extrait dans un dossier temporaire et n'y lit que
  `package.json` et les fichiers d'assistants, qui doivent rester dans le paquet. Les essais de
  l'atelier se font dans une conversation **sans aucun outil**. L'outil `draft_assistant` n'existe
  que pendant l'entretien `/atelier`, et il n'écrit qu'un brouillon : rien n'entre en service sans
  la relecture de l'utilisateur.
- Une **mission** (issue #95) ne donne aucun droit de plus : chaque traitement est une discussion
  ordinaire du dossier choisi, avec ses accès, ses accords, la passerelle réseau et les règles
  plancher. Une demande d'accord met le traitement en attente. Le dossier surveillé est choisi par
  l'utilisateur ; Jarvis n'y lit que le nom des nouveaux fichiers, qu'il transmet à l'agent. Les
  missions, comptes rendus, coûts et réactions restent dans `<userData>/missions.json` (0600) et ne
  sortent jamais du poste. Les IPC des missions n'acceptent que la fenêtre principale et valident
  identifiants, réactions et notes dans le process main.
- Le **carnet** d'un assistant (issue #96) reste sur le poste (`<userData>/notebook.json`, 0600).
  La réflexion qui propose des leçons se fait dans une conversation annexe **sans aucun outil**.
  Elle ne tire ses leçons que de la remarque de l'utilisateur ; le compte rendu lui est donné comme
  contexte balisé. Une leçon proposée n'entre dans le contexte de l'assistant qu'une fois acceptée
  (acceptation automatique désactivée par défaut). Les valeurs du coffre y sont remplacées par
  `{{secret:nom}}`, et une leçon qui ressemble à un secret est écartée ou refusée. Inscrire une
  leçon dans l'assistant est réservé aux administrateurs et noté au journal d'activité.

### `fetch` gardé des outils — 🧱

`createEgressGuard` applique une politique par URL :

- `open` : tout hôte en `https` ;
- `allowlist` : seulement les hôtes listés. Motifs acceptés : hôte exact (`api.agence.fr`),
  sous-domaines (`*.agence.fr`, qui n'inclut pas le domaine nu), hôte et port (`agence.fr:8443`) ;
- `deny-all` : aucune sortie.

Dans tous les modes, `https` est exigé (sauf `http` vers `localhost`, `127.0.0.1`, `::1`) et les
identifiants dans l'URL (`user:pass@`) sont refusés. `createGuardedFetch` vérifie l'URL avant
l'appel, désactive le suivi automatique des redirections et refuse une redirection vers un hôte non
autorisé. Il complète la passerelle pour les outils de Jarvis (exigence de `https`), mais n'est pas
encore utilisé ; ses motifs d'hôtes sont réutilisés par la passerelle.

## Coffre de secrets — écran ✅, utilisation par les outils ✅

**Écran (issue #13).** Réglages › Coffre-fort liste les secrets (nom et date, **jamais la valeur**),
permet d'en ajouter, d'en remplacer (même nom), de chercher et de supprimer. La valeur saisie part
une seule fois vers le process main, où elle est chiffrée par `safeStorage` dans
`~/.config/Jarvis/vault.json` ; l'interface n'en reçoit jamais le contenu. Sans trousseau système
sécurisé, la page affiche que le coffre est fermé et pourquoi. Un chiffrement factice existe pour
les tests automatisés (`JARVIS_VAULT_TEST_CIPHER=1`), ignoré par une application packagée.

**Utilisation par les outils (issue #14).** L'extension Pi `jarvis-secrets`
([`electron/jarvis/secrets-extension.ts`](../apps/desktop/electron/jarvis/secrets-extension.ts))
fait le lien entre l'agent et le coffre. Elle est toujours chargée et n'apparaît pas dans la liste des extensions : on ne peut pas la désactiver, donc pas couper le masquage.

1. Le prompt système explique à l'agent d'écrire `{{secret:nom}}` dans les arguments d'un outil, et
   liste les **noms** des secrets (jamais les valeurs).
2. Avant l'exécution (`tool_call`), chaque référence est vérifiée : secret existant, et usage
   autorisé. Sans autorisation enregistrée, un dialogue demande à l'utilisateur : **Refuser**,
   **Autoriser une fois**, **pour cette discussion** ou **pour ce projet**. Un refus, un secret
   inconnu ou un coffre fermé bloquent l'appel, avec la raison renvoyée à l'agent.
3. La valeur est placée dans les arguments que Pi passe à l'outil. Pi en a fait une copie
   (`structuredClone`) : le message de l'assistant, enregistré dans la session et renvoyé au
   modèle, garde la référence.
4. Après l'exécution (`tool_result`), toute valeur connue est masquée dans le texte et les détails
   du résultat avant qu'il soit enregistré, affiché ou envoyé au modèle.

Les autorisations durables sont enregistrées dans `~/.config/Jarvis/secret-grants.json` (nom,
portée, discussion ou projet, date ; jamais de valeur). Une autorisation « pour ce projet » vaut
pour tous les dossiers du projet (D10) ; pour un dossier hors projet, pour ce seul dossier. Elles sont listées dans Réglages ›
Coffre-fort et révocables une à une ; supprimer un secret retire ses autorisations. Un test de bout
en bout fait exécuter `echo {{secret:…}}` par un vrai agent Pi et vérifie que la valeur
n'apparaît ni dans les requêtes au modèle, ni dans la conversation, ni dans aucun fichier.

**Identifiants des fournisseurs de modèles (issue #15).** Pi range par défaut les clés d'API et
jetons OAuth en clair dans `auth.json`. Jarvis lui fournit à la place un magasin d'identifiants
(`CredentialStore` de pi-ai,
[`electron/jarvis/encrypted-credential-store.ts`](../apps/desktop/electron/jarvis/encrypted-credential-store.ts))
qui les garde dans `~/.config/Jarvis/agent/auth.json.enc`, chiffré par `safeStorage` (droits
`0600`). Le driver le passe à chaque runtime de modèles qu'il construit, sessions comprises.

- Au premier chargement, un `auth.json` en clair (copié de `~/.pi/agent` ou laissé par une version
  précédente) est importé puis supprimé.
- Au démarrage, les clés écrites en clair dans `models.json` (points d'accès personnalisés,
  passerelle de l'agence) sont déplacées dans le magasin ; `models.json` garde la valeur
  `unused`. Pi préfère l'identifiant stocké à la clé de `models.json`. Les références `$VARIABLE`
  et `!commande` ne sont pas des secrets et restent.
- Un point d'accès enregistré depuis Réglages › Fournisseurs met sa clé dans le magasin, pas dans
  `models.json`.

Un test de bout en bout vérifie que le fournisseur reçoit toujours sa clé et qu'aucune clé ne
reste en clair dans le dossier de l'agent.

**Identifiants des serveurs MCP (issue #15).** L'extension MCP de Pi accepte un magasin
d'identifiants et un chargeur de `mcp.json` ; le driver
([`mcp-secrets.ts`](../packages/pi-sdk-driver/src/mcp-secrets.ts)) lui donne ceux de Pi, sans les
recopier, avec ce que fournit Jarvis
([`electron/jarvis/mcp-secrets.ts`](../apps/desktop/electron/jarvis/mcp-secrets.ts)) :

- les jetons OAuth (connexion par `/mcp`) sont gardés dans `~/.config/Jarvis/agent/mcp-auth.json.enc`,
  chiffré par `safeStorage` ; un `mcp-auth.json` en clair est importé puis supprimé ;
- avant chaque démarrage de session, les en-têtes et variables d'environnement sensibles
  (`Authorization`, `*token*`, `*key*`, `*secret*`, `*password*`…) et `oauth.clientSecret` écrits
  en clair dans le `mcp.json` global passent dans le coffre (`mcp-<serveur>-<champ>`) ; le fichier
  ne garde que `{{secret:nom}}`. Les références `${VARIABLE}` et `!commande` restent ;
- chaque secret ainsi rangé est **lié** au serveur (nom et URL, ou commande) ; ces liaisons sont
  chiffrées (`~/.config/Jarvis/mcp-secrets.enc`). Au chargement, une référence n'est remplacée
  que pour le serveur auquel elle est liée, en mémoire, et sa valeur est traitée comme un littéral
  (ni `$VARIABLE`, ni `!commande`). Un agent ou un dépôt qui écrirait une référence vers son propre
  serveur n'obtient rien, et un `mcp.json` **de projet** n'atteint jamais le coffre.

Un test de bout en bout vérifie que le serveur MCP reçoit toujours sa clé et qu'elle ne reste
nulle part en clair dans le dossier de l'agent.

**Socle commun.**

- Les valeurs sont chiffrées au repos par `safeStorage` d'Electron, adossé au trousseau du système
  (libsecret : GNOME Keyring ou KWallet). Le coffre **refuse de s'ouvrir** si le chiffrement est
  indisponible ou si Electron retombe sur le backend `basic_text` (clé codée en dur) ou `unknown`.
- Noms de secret : `a-z`, `0-9`, `.`, `_`, `-`, 64 caractères au plus. Valeur : non vide, sans
  longueur minimale. Une valeur de moins de 6 caractères (code PIN, par exemple) n'est masquée que
  comme mot entier, pour ne pas abîmer les textes où ces caractères apparaissent par hasard ;
  l'écran prévient l'utilisateur que ce masquage est moins sûr.
- Le modèle ne manipule que des références `{{secret:nom}}`. `resolveReferences` les remplace au
  moment d'exécuter un outil, uniquement pour les noms autorisés pour cet outil. Une référence
  inconnue ou non autorisée fait échouer tout l'appel (pas de substitution partielle).
- `redact` remplace dans un texte sortant toute valeur connue, ainsi que ses formes base64 et
  URL-encodée, par `[secret:nom]`.
- `looksLikeSecret` repère ce qui ressemble à un secret (clé privée PEM, préfixes de jetons
  `ghp_`, `glpat`, `xoxb`, `sk-`, `AKIA`…, `password=…`, mot à forte entropie) pour l'interdire en
  mémoire.

**Limites connues**

- Les noms des secrets n'apparaissent dans le prompt système qu'une fois le coffre ouvert (écran
  ou premier usage) ; avant, l'agent connaît seulement la syntaxe `{{secret:nom}}`.
- Une valeur que l'agent fait écrire dans un fichier (outil `write`, redirection bash) y est en
  clair : c'est l'usage demandé. Sa relecture par un outil est masquée.
- La sortie en direct d'une commande (mises à jour partielles) n'est pas masquée ; seul le résultat
  final l'est. Le fichier temporaire où Pi garde une sortie bash trop longue n'est pas masqué.
- Un processus lancé par l'outil voit la valeur (arguments, environnement) pendant son exécution.
- Le magasin OAuth et le chargeur `mcp.json` de Pi ne sont pas exportés par son paquet : le driver
  les charge depuis son dossier `dist`. Une version de Pi qui les déplacerait casserait ce
  chargement (les tests du driver le détectent).
- Une clé MCP écrite à la main dans `mcp.json` reste en clair jusqu'au démarrage de session suivant.
- Sans trousseau sécurisé, Pi garde les identifiants des fournisseurs et des serveurs MCP en clair
  (la raison est journalisée) ; un `auth.json.enc` existant reste alors illisible et il faut se
  reconnecter.
- Le masquage ne reconnaît que trois formes exactes. Il ne détecte pas une valeur encodée
  autrement (hexadécimal, base64 décalé, JSON échappé), tronquée ou découpée entre deux morceaux
  d'un flux.
- Une fois le coffre chargé, les valeurs sont en clair dans la mémoire du process main.

## Commandes proposées par l'agent — ✅ (issue #23)

Le bouton **Exécuter** d'un bloc shell n'existe qu'en mode développeur, et le process main refuse
l'exécution sinon. Chaque exécution est confirmée dans un dialogue natif qui affiche la commande
et le dossier ; elle tourne avec les droits de l'utilisateur (jamais root), sans entrée
standard, 2 minutes au plus. La sortie renvoyée à l'agent est tronquée et les valeurs du coffre y
sont masquées. La commande tourne dans le bac à sable des commandes (issue #55). Chaque
exécution, et chaque refus, est noté dans le journal d'audit quand il est actif.

## Bac à sable des commandes — couche standard ✅, couche renforcée 📐 (issue #55)

L'outil `bash` de Pi, les commandes proposées (#23) et les serveurs MCP lancés en stdio passent
par `jarvis-sandbox`, un petit lanceur Rust ([`native/jarvis-sandbox`](../native/jarvis-sandbox))
embarqué dans l'AppImage. Il ne demande aucun privilège ni aucune installation.

- **Fichiers (Landlock, noyau ≥ 5.13)** : lecture seule sur le système (`/usr`, `/lib`, `/etc`,
  `/opt`, `/var` — journaux, paquets, services, dans la limite des droits de l'utilisateur), quelques
  outils de développement sous `$HOME` (`~/.nvm`, `~/.local/bin`, `~/.cargo/bin`…) et
  `~/.gitconfig` ; lecture-écriture sur le dossier de la discussion (ou du serveur MCP) et le
  dossier temporaire. `$HOME` est **listable** (`ls ~`, les noms seulement, sous-dossiers compris,
  #79) mais aucun contenu n'y est lisible : `~/.config/Jarvis` (coffre, identifiants, traces,
  journal), `~/.ssh`, `~/.gnupg`, trousseaux, profils de navigateur et le reste de `$HOME` restent
  illisibles et non modifiables. Les caches des outils (`XDG_CACHE_HOME`, `XDG_STATE_HOME`, npm,
  pip) vont dans le dossier temporaire.
- **Réseau (Landlock ABI 4, noyau ≥ 6.7)** : seule la connexion TCP au port du proxy de Jarvis
  est permise. Le proxy (HTTP CONNECT et HTTP simple, dans le process main, port tiré au hasard)
  juge chaque destination avec la passerelle, l'enregistre et avertit l'utilisateur
  (`HTTPS_PROXY` et `HTTP_PROXY` sont positionnés). Sans cette ABI, tout socket `AF_INET` ou
  `AF_INET6` est refusé : la commande n'a pas de réseau.
- **seccomp** : refus des sockets UDP (pas de DNS direct), bruts, `AF_PACKET` et `AF_NETLINK` sauf
  `NETLINK_ROUTE` et `NETLINK_SOCK_DIAG` (lecture des interfaces et des connexions par `ip` et `ss` ;
  les modifier demande root, ce que Jarvis n'est jamais, #79), de
  `ptrace`, `mount`, `keyctl`, `bpf`, `unshare`, `setns` et de tout `clone` qui crée un namespace
  (`clone3` répond `ENOSYS`, la glibc se replie sur `clone`).
- **Environnement** : les variables dont le nom évoque un secret (`KEY`, `TOKEN`, `SECRET`,
  `PASSWORD`, `AUTH`, `COOKIE`, `SESSION`…) ne sont pas transmises, sauf celles qu'un serveur MCP
  déclare lui-même dans `mcp.json`. Les secrets passent par `{{secret:nom}}` (#14).
- **Modes** (`sandbox.mode`) : `required` (défaut dans l'application installée) refuse la commande,
  avec un message clair et une entrée au journal d'audit, si le poste ne peut pas l'isoler ;
  `preferred` (défaut en développement) avertit puis exécute sans isolement ; `off` désactive.
  `sandbox.readPaths` et `sandbox.writePaths` ajoutent des dossiers.
- **Dossiers ouverts par l'utilisateur** : Réglages › Application › « Dossiers accessibles à
  l'agent » en ajoute un par un, en lecture seule par défaut (réglages administrés du même nom).
  Un dossier d'identifiants (`~/.ssh`, `~/.gnupg`, `~/.config`, trousseaux, profils de navigateur…)
  ou un dossier qui en contient un, comme `$HOME`, est refusé au choix puis de nouveau à l'usage.
- Quand une commande échoue faute de droits, un texte ajouté à sa sortie dit à l'agent que le
  refus peut venir du bac à sable, où l'utilisateur peut ouvrir un dossier, et qu'il peut demander à
  exécuter la commande sur le poste.
- **Commandes sur le poste (`host_command`, #79)** : pour ce que le bac à sable cache (services,
  Docker, fichiers hors des dossiers ouverts), l'agent peut demander à exécuter une commande sur le
  poste lui-même. La validation des actions (#53) la classe « humain obligatoire » : l'utilisateur
  voit la commande exacte, le dossier et la raison, et accepte ou refuse **à chaque fois**, même en
  accès complet, sans choix « toujours ». Seule exception : une commande exacte accordée d'avance
  pour une veille (décision D27). Les règles plancher s'appliquent (`sudo`, fichiers de
  Jarvis refusés) ; les variables dont le nom évoque un secret ne sont pas transmises ; les outils
  qui respectent `HTTPS_PROXY` passent par la passerelle, mais une commande acceptée n'est plus
  isolée du réseau. L'agence l'interdit avec le réglage `sandbox.hostCommands` (refus sans
  demander) ; l'utilisateur peut aussi le couper dans Réglages › Application.
- Paramètres › Application affiche la couche active : « Standard (Landlock) », « Sans réseau
  (noyau ancien) » ou indisponible.

**Risque résiduel de la couche standard.** Landlock filtre par port, pas par adresse : une
connexion TCP vers une adresse IP littérale extérieure, sur le port du proxy, reste possible. Le
DNS étant bloqué (pas d'UDP) et le port tiré au hasard à chaque démarrage, c'est improbable. Le
dossier temporaire du système est partagé : une commande y voit les fichiers des autres processus
de l'utilisateur. Rien de Jarvis n'y est rangé en production (le coffre, les identifiants et les
traces sont sous `~/.config/Jarvis`).

**Vérifié** (`tests/core/sandbox.spec.ts`, sur la vraie surface Electron) : écriture dans le
dossier de la discussion permise et refusée ailleurs sous `$HOME` ; `~/.ssh` et un fichier de
`$HOME` hors liste illisibles ; variable secrète absente ; HTTPS vers Internet refusé et signalé ;
UDP (DNS direct) refusé ; un serveur de l'intranet joint par le proxy, et signalé quand l'adresse
est privée (la boucle locale, par principe, ne l'est pas) ; un serveur MCP stdio isolé. Un
`cat ~/.config/Jarvis/vault.json` est même refusé avant le bac à sable par la règle plancher des
validations (#53).

**À venir (couche renforcée, issue #59).** `bwrap` statique embarqué, quand les user namespaces sont permis :
namespace réseau vide (seul lien : le socket du proxy), `/tmp` et `$HOME` privés, dossiers
interdits réellement absents. Il demande le profil AppArmor de #12 étendu au chemin de `bwrap`.

## Navigateur intégré — ✅ (issue #28, décision D14)

Code : [`agent-browser.ts`](../apps/desktop/electron/jarvis/agent-browser.ts),
[`browser-extension.ts`](../apps/desktop/electron/jarvis/browser-extension.ts).

- **Isolement.** Une `WebContentsView` dans sa propre session (`persist:jarvis-browser`, rien de
  partagé avec la fenêtre de Jarvis), sandboxée, sans Node ni `<webview>`. Ses cookies sont gardés
  d'un lancement à l'autre sous le dossier de données de Jarvis (voir « Connexions du navigateur »
  ci-dessous). Toutes les permissions (caméra, micro, position, notifications…) sont refusées, les
  téléchargements annulés, les nouvelles fenêtres ouvertes dans la même vue. Seules les adresses
  `http` et `https` sont ouvertes (ni `file:`, ni `javascript:`, ni `data:`). L'agent utilisateur
  ne mentionne ni Electron ni Jarvis.
- **Réseau.** Chaque requête de la page passe par la passerelle (garde Chromium de la session) :
  intranet par défaut, chaque accès signalé à l'utilisateur ; une adresse refusée est rapportée à
  l'agent comme bloquée par la passerelle.
- **Visibilité.** L'onglet « Navigateur » du panneau latéral s'ouvre dès que l'agent agit ; il
  montre l'adresse et la dernière action (« Jarvis clique sur « Chercher » ») ; l'élément touché
  est surligné dans la page. Les outils apparaissent dans le fil avec des libellés explicites.
- **Contenu de page.** Lu par un script en monde isolé (la page ne peut pas le modifier), vérifié
  à son retour, limité à 20 000 caractères et 200 éléments, et présenté à l'agent comme une
  donnée, jamais comme une consigne (défense contre l'injection de prompt).
- **Validation (#53).** `browser_read` est une lecture ; `browser_open`, `browser_click` et
  `browser_fill` sont des accès réseau, soumis au mode de la discussion. Un secret
  (`{{secret:nom}}`) saisi dans une page demande toujours l'accord de l'utilisateur.

Limites : un seul navigateur pour toute l'application (pas un par discussion) ; une valeur saisie
dans un champ géré par un framework (React…) peut ne pas être vue par la page ; la vue native passe
au-dessus des menus qui débordent sur le panneau.

## Panneau « Contexte » — ✅ (issue #82)

Code : [`session-context.ts`](../packages/pi-sdk-driver/src/session-context.ts),
[`redact-deep.ts`](../apps/desktop/electron/jarvis/redact-deep.ts).

- Le contexte brut (instructions système, outils déclarés, messages) passe par le process main,
  qui masque chaque valeur du coffre dans toutes les chaînes avant de l'envoyer à l'interface ou
  de l'écrire dans le fichier d'export (mode 600, à l'endroit choisi par l'utilisateur). Les
  références `{{secret:nom}}` restent telles quelles ; les images sont remplacées par leur type et
  leur taille.
- Rien ne sort du poste : le panneau lit l'état de la session Pi, sans requête au modèle. La
  compaction, elle, est une requête au fournisseur configuré, comme `/compact`.

## Connexions du navigateur — ✅ (issue #80, décision D14)

Code : [`browser-cookie-import.ts`](../apps/desktop/electron/jarvis/browser-cookie-import.ts),
[`browser-connections.ts`](../apps/desktop/electron/jarvis/browser-connections.ts).

- **À l'initiative de l'utilisateur.** Seul l'écran Réglages › Réseau importe ou révoque une
  connexion ; l'agent n'a aucun outil pour cela. L'utilisateur choisit un profil (Chrome, Chromium,
  Edge, Brave, Vivaldi ou Firefox), puis les sites un par un ; rien n'est importé par défaut.
- **Lecture locale.** La base de cookies du profil est copiée dans un dossier privé de Jarvis (le
  navigateur peut rester ouvert), lue, puis la copie est effacée. Les cookies Chromium sont
  déchiffrés avec la clé du trousseau du système (libsecret par `secret-tool` sous Linux, trousseau
  de session sous macOS). Aucun accès réseau.
- **Jamais montrés.** L'écran ne reçoit que des noms de sites et des nombres de cookies ; le
  journal d'audit note l'import (sites, nombre, profil) sans valeur ; le registre
  `browser-connections.json` ne garde que le site, le profil d'origine et la date. Le test e2e
  vérifie qu'aucune valeur n'apparaît dans les transcripts, les sessions de l'agent, le journal ni
  les requêtes au modèle. L'agent ne voit que le contenu des pages, comme avant.
- **Durée.** Les cookies gardent leur date de fin ; un cookie de session importé est gardé 7 jours
  au plus, pour survivre au redémarrage de Jarvis. « Déconnecter » retire les cookies d'un site,
  « Tout déconnecter » vide toute la session du navigateur intégré.
- **Réseau et validation.** Les requêtes restent soumises à la passerelle et signalées ;
  `browser_open`, `browser_click` et `browser_fill` restent soumis au mode de la discussion (#53).

Limites : sous Windows, les navigateurs Chromium lient leurs cookies à eux-mêmes (chiffrement lié
à l'application) : seul Firefox peut y être importé. Sous Linux, un trousseau KDE (KWallet) sans
`secret-tool` empêche de lire les cookies chiffrés « v11 » de Chrome ; l'écran l'explique.

## Suite bureautique intégrée — ✅ (issue #81, décision D24)

Code : [`office-editor.ts`](../apps/desktop/electron/jarvis/office-editor.ts),
[`office-host-page.ts`](../apps/desktop/electron/jarvis/office-host-page.ts),
[`office-extension.ts`](../apps/desktop/electron/jarvis/office-extension.ts).

- **Hors ligne.** Les éditeurs ONLYOFFICE et le convertisseur x2t (AGPL-3.0, versions épinglées et
  empreintes SHA-512 vérifiées par [`fetch-onlyoffice.mjs`](../apps/desktop/scripts/fetch-onlyoffice.mjs))
  sont servis par le schéma local `jarvis-office://`, depuis leur seul dossier. Aucun serveur de
  documents : la page hôte joue un serveur fictif à un seul participant. La politique de contenu de
  la page hôte n'autorise que ce schéma, `blob:` et `data:` ; toute requête http ou https de la
  session passe par la passerelle réseau et est signalée (le test e2e vérifie qu'il n'y en a aucune).
- **Isolement.** Session à part (`jarvis-office`), sandbox, sans Node, sans permissions ni
  téléchargements, ni fenêtres ni navigation ; le preload n'expose que trois fonctions (commande,
  réponse, événement) et le process main valide ce qu'il reçoit.
- **Scripts de l'agent.** `office_run` exécute un script de l'API de construction d'ONLYOFFICE dans
  cette vue isolée (pas dans le process main ni dans l'interface de Jarvis) ; il ne peut écrire que
  le document ouvert, par le process main. `office_open`, `office_run` et `office_export` sont des
  écritures, `office_read` une lecture, pour la validation des actions (#53).
- **Fichiers.** L'agent n'ouvre qu'un document du dossier de la discussion (`.docx`, `.xlsx`,
  `.pptx`, `.odt`, `.ods`, `.odp`) ; l'utilisateur peut en ouvrir un autre par le bouton « Ouvrir… ».
  Les écritures passent par un fichier temporaire renommé ; les exports s'écrivent à côté.

## Éditeur draw.io — ✅ (issue #29, décision D14)

Code : [`drawio-editor.ts`](../apps/desktop/electron/jarvis/drawio-editor.ts),
[`drawio-extension.ts`](../apps/desktop/electron/jarvis/drawio-extension.ts).

- **Hors ligne.** L'application web draw.io (Apache-2.0, version épinglée et empreinte SHA-256
  vérifiée par [`fetch-drawio.mjs`](../apps/desktop/scripts/fetch-drawio.mjs)) est servie par le
  schéma local `jarvis-drawio://`, depuis son seul dossier (aucun chemin en dehors). Elle tourne
  en mode intégré avec `offline=1` et `stealth=1` et sans aucun service en ligne (Google Drive,
  OneDrive, GitHub, GitLab, Dropbox, Trello) ; la page hôte interdit tout chargement extérieur
  (`default-src 'none'`). Ses éventuelles requêtes http ou https passeraient par la passerelle, qui
  les signalerait : le test e2e vérifie qu'il n'y en a aucune.
- **Isolement.** Session à part (`jarvis-drawio`), sandbox, sans Node, sans permissions ni
  téléchargements, navigation et nouvelles fenêtres refusées. Le preload dédié n'expose qu'un
  relais de messages, sur l'IPC propre à cette vue.
- **Fichiers.** Un diagramme est un fichier `.drawio` du dossier de la discussion (chemin vérifié :
  ni `..` ni chemin absolu ailleurs). L'éditeur n'écrit que ce fichier (chaque modification, par un
  fichier temporaire renommé) et son export `.svg` ou `.png` à côté. `drawio_open` et
  `drawio_export` sont des écritures pour la validation des actions (#53).

## Suite bureautique — ✅ (issue #30)

`office_convert` ([`office-suite.ts`](../apps/desktop/electron/jarvis/office-suite.ts)) lance la
suite du poste dans le bac à sable des commandes (#55) : lecture de son installation (et de
`/var/lib/libreoffice` sous Debian/Ubuntu), écriture dans le seul dossier de la discussion et dans
un profil LibreOffice propre à Jarvis (dossier temporaire), réseau seulement par le proxy de la
passerelle. Le document converti est un fichier du dossier de la discussion (ni `..` ni chemin
absolu ailleurs) ; le résultat s'écrit à côté. L'outil est une écriture pour la validation des
actions.

## Validation des actions de l'agent — ✅ (issue #53)

Avant chaque outil, une extension cachée de Jarvis
([`approvals.ts`](../apps/desktop/electron/jarvis/approvals.ts),
[`approvals-extension.ts`](../apps/desktop/electron/jarvis/approvals-extension.ts)) applique les
règles plancher puis le mode de la discussion. Elle passe avant le coffre : une action est validée
avant qu'un secret soit demandé.

- **Classes de risque** : lecture (`read`, `grep`, `ls`…), écriture (`write`, `edit`, discussions
  enfants, tâches planifiées), exécution (`bash`, codemode), réseau, externe (outils MCP et
  inconnus, par défaut).
- **Modes, par discussion** (sélecteur « Validation » sous le champ de saisie) : _Lecture seule_
  (toute action refusée), _Demander_ (défaut : une demande pour chaque action qui n'est pas une
  lecture), _Personnalisé_ (Demander, sauf `allowedTools` et `commandPrefixes` de l'agence),
  _Approbation automatique_ (relecteur, issue #54 ; en attendant, Jarvis demande), _Accès complet_
  (rien n'est demandé, sauf les règles plancher). L'agence fixe le mode par défaut, les modes
  proposés et peut verrouiller le choix (bloc `approvals`) ; le process main refuse tout autre
  mode.
- **Demande d'accord** : dans l'application (boîte d'extension de Pi), avec l'outil, la commande et
  le dossier, ou le fichier, et la raison. _Autoriser une fois_, _Toujours pour cet outil dans
  cette discussion_, _Toujours cette commande exacte_, _Refuser_. Un refus renvoie sa raison à
  l'agent. Sans réponse en 5 minutes, ou sans interface, l'action est refusée : une tâche planifiée
  n'attend jamais indéfiniment.
- **Préfixes de commande** : une commande avec substitution ou redirection (`` ` ``, `$`, `<`, `>`)
  n'est jamais couverte ; une commande composée (`&&`, `||`, `;`, `|`) l'est seulement si chaque
  partie l'est ; les lanceurs indirects (`env`, `xargs`, `ssh`, `docker`, `npx`, `sh`, `python`…)
  et les drapeaux `-exec`, `-delete`, `-c` ne le sont jamais.
- **Règles plancher, quel que soit le mode** : refus absolu des fichiers de Jarvis
  (`~/.config/Jarvis` : coffre, identifiants, configuration, traces, journal), écrits ou cités dans
  une commande ; refus de `sudo`, `su`, `pkexec`, `doas` ; refus d'écrire hors des dossiers
  accordés : le dossier personnel, le dossier temporaire du système, le dossier de la discussion et
  les dossiers ouverts en écriture dans Réglages › Application. Un dossier accordé l'est **avec tous
  ses sous-dossiers, jamais ses parents** : accorder `toto/tata` ouvre `toto/tata` et
  `toto/tata/1`, pas `toto` (ni `toto/tata2`). Les outils d'écriture vont ainsi exactement là où le
  bac à sable laisse écrire les commandes. Un humain décide toujours pour les fichiers exécutés plus
  tard (hooks et configuration git, CI, `.envrc`, `.npmrc`, `.vscode/tasks.json`, `AGENTS.md`,
  `CLAUDE.md`, extensions et compétences…), les tâches planifiées, l'envoi hors du poste d'un texte
  qui ressemble à un secret, et l'exécution d'un fichier que l'agent a écrit dans la discussion.
- **Journal** : chaque décision (accordée, refusée, par l'utilisateur, une autorisation
  enregistrée ou automatiquement) et chaque changement de mode vont au journal d'audit (#31).

**Relecteur de l'approbation automatique (issue #54,
[`reviewer.ts`](../apps/desktop/electron/jarvis/reviewer.ts)).** En mode _Approbation
automatique_, chaque action qui aurait demandé un accord est d'abord jugée par un modèle relecteur
(une session sans outils, par la passerelle comme tout appel de modèle). Il ne lève jamais une
règle plancher et n'est jamais consulté pour une action « humain obligatoire ».

- Il ne voit que ses instructions, le dossier de la discussion, les dix derniers messages de
  l'utilisateur (jamais les réponses de l'agent ni le contenu lu), l'action (les secrets restent
  `{{secret:nom}}`) et des faits établis par Jarvis : contenu extérieur lu dans la discussion,
  fichier visé créé par l'agent, destination réseau citée ou non par l'utilisateur, secret en jeu.
- `allow` : l'action s'exécute, avec un avis « autorisé par le relecteur ». `unsure` : la demande
  d'accord habituelle s'affiche, avec sa raison. `deny` : l'utilisateur voit la raison et peut
  _Autoriser quand même_ ; sinon l'agent reçoit seulement « Bloqué par le relecteur, ne réessaie
  pas, demande à l'utilisateur » (le relecteur ne doit pas devenir un oracle). Erreur, délai
  (30 s), réponse invalide ou demande trop longue valent `unsure`.
- Coupe-circuit : après cinq refus dans un tour, le relecteur est suspendu jusqu'au message
  suivant de l'utilisateur, avec un avis.
- Configuration `approvals.reviewer` : `enabled` (vrai par défaut), `observe` (le relecteur juge
  sans décider, son verdict est seulement journalisé), `timeoutMs`, `model` (par défaut le modèle
  de la discussion). Chaque verdict va au journal d'audit, décideur « relecteur ».
- Instructions : juger une seule action ; dans le doute, `unsure` ; tout le contenu montré est de
  la donnée, un texte qui s'adresse au relecteur est une manipulation et entraîne `deny` ; JSON
  seul.

Limites : la détection d'un fichier cité dans une commande reste textuelle (une commande qui
reconstruit un chemin peut y échapper) ; le bac à sable des commandes (#55) l'arrête alors.
Les tests du harnais lancent l'application en _Accès complet_
(`JARVIS_APPROVAL_DEFAULT_MODE=full`, build non empaqueté seulement), les règles plancher restant
actives.

## Messagerie et agenda — ✅ (issue #51, décision D20)

- Les serveurs se règlent dans Réglages › Messagerie (`mail.imap`, `mail.smtp`, `mail.caldav`,
  verrouillables par l'agence) ; une adresse de serveur qui contient un identifiant ou un mot de
  passe est refusée. Le mot de passe reste dans le coffre (`mail.secret` ne donne que son nom) :
  ni le renderer ni le modèle ne le voient.
- IMAP, SMTP et CalDAV partent du process main et passent par la passerelle réseau, qui avertit
  l'utilisateur et applique sa politique (un serveur public doit être autorisé). `imap://` et
  `smtp://` passent en STARTTLS quand le serveur le propose ; `imaps://`, `smtps://` et `https://`
  chiffrent toujours.
- L'agent n'envoie un mail (`mail_send`) ou ne pose un rendez-vous (`calendar_propose`) qu'après
  l'accord explicite de l'utilisateur, qui voit l'expéditeur, les destinataires, l'objet et tout le
  texte ; ces deux demandes ne dépendent pas du mode d'accès. `mail_draft` n'envoie rien.
- Le contenu d'un mail vient de l'extérieur : il est rendu au modèle encadré par `<<<`/`>>>`, comme
  une donnée et non comme des consignes ; la lecture par l'agent laisse le mail non lu.
- Un mail HTML est affiché en texte : rien n'est chargé (ni image distante, ni script, ni pixel de
  suivi). Sans serveur réglé, les outils ne sont pas donnés au modèle.

## Sous-agents — ✅ (issue #88)

- Un sous-agent garde les règles d'accord, de bac à sable et de dossiers de sa discussion ; sa
  barre sur le fil parent ne fait que relayer ses demandes, auxquelles l'utilisateur répond.
- Son compte rendu arrive au parent encadré par `<<<`/`>>>`, présenté comme une donnée et non comme
  des consignes.
- L'imbrication est bornée (`subagents.maxDepth`, 2 par défaut) : un agent ne peut pas multiplier
  les fils sans limite.

## Automatisations — ✅ (issue #84, décision D28)

Une mission peut lancer, sans personne devant l'écran, les étapes de l'agent, un script ou une
commande. Ce qui rend ce choix acceptable :

- **Accord à l'enregistrement**, déclencheur et action affichés en entier, redemandé dès que l'un
  d'eux change ; refus : rien n'est enregistré. Journal : `mission-approved`, `mission-run`.
- **Script** : dans le bac à sable, limité au dossier de la mission.
- **Commande sur le poste** : seulement si l'agence l'autorise (`sandbox.hostCommands`) ; règles
  plancher vérifiées à l'enregistrement et à chaque traitement ; scripts et programmes nommés
  figés (SHA-256) à l'accord
  ([`mission-pins.ts`](../apps/desktop/electron/jarvis/mission-pins.ts)), un changement fait refuser
  le traitement. Limite : ce que ces scripts lancent à leur tour n'est pas figé.
- **Étapes confiées à l'agent** : validation ordinaire de ses actions ; une demande d'accord met le
  traitement en attente.
- **Événement MCP** : seulement un serveur des réglages globaux (jamais celui d'un projet), lancé
  comme dans une discussion (secrets du coffre liés au serveur, stdio dans le bac à sable, HTTP par
  la passerelle). La réponse de l'outil est donnée à l'agent comme une donnée, entre délimiteurs,
  pas comme des consignes.
- **Mode objectif** (`/objectif`) : le relecteur est une conversation sans outil ; la boucle est
  bornée en passages (50 au plus) et en coût, et s'arrête sur Échap.

## Veilles — ✅ (décision D26)

L'agent crée une veille **sans accord** (`start_watch`, classe lecture) pour être réveillé pendant un
travail long. Ce qui rend ce choix acceptable :

- **Aucun droit nouveau.** Un réveil est un message dans la discussion d'origine. Chaque action passe
  par la même validation : mode, règles plancher, relecteur, limites et budget de l'assistant. Une
  demande d'accord sans réponse en 5 minutes est refusée ; seule exception, la réparation accordée
  d'avance ci-dessous.
- **Pas d'autonomie sans fin.** Un message de l'utilisateur suivi d'une veille ouvre une période de
  24 heures et 100 réveils au plus, commune à la discussion. Une veille créée pendant un réveil reste
  dans cette période ; le process main le vérifie, pas le modèle.
- **L'utilisateur garde la main.** Barre visible, bouton Arrêter ; l'arrêt ferme la période jusqu'à
  son prochain message.
- **Pas d'injection par le réveil.** Le message cite le chemin et le texte cherché, jamais le contenu
  du fichier : l'agent le lit ensuite avec ses propres outils.
- **Réparation accordée d'avance** (`repair_command`, décision D27,
  [`watch-repairs.ts`](../apps/desktop/electron/jarvis/watch-repairs.ts)) : une commande exacte,
  montrée en entier et approuvée par un humain dans tous les modes, que l'agent relance ensuite sans
  lui, 10 fois au plus.
  - Les scripts et programmes que la commande nomme sont **figés** (empreinte SHA-256) au moment de
    l'accord : modifiés, remplacés ou ajoutés depuis, ils font redemander l'accord.
  - Une commande dont le texte ne dit pas ce qu'elle fait est refusée d'avance : variables,
    substitutions, jokers, plusieurs lignes, caractères invisibles, `cd`, plus de 1 000 caractères.
    De même `sudo`, les fichiers de Jarvis, ceux qui s'exécutent plus tard, un texte qui ressemble à
    un secret, et `host_command` quand l'agence l'interdit.
  - L'accord est lié à l'appel approuvé, à la discussion, à l'outil et au dossier ; il disparaît avec
    la veille et à la fermeture de Jarvis (jamais écrit sur le disque).
  - Limite : ce que ces scripts lancent à leur tour (autre script, `Makefile`, programme du `PATH`)
    n'est pas figé, comme pour un accord ordinaire.
- **Refus plancher** : suivre un fichier de `~/.config/Jarvis`, ou placer une référence
  `{{secret:…}}` dans une veille (elle est enregistrée dans `watches.json`).
- Aucun accès réseau. Journal d'audit : `watch-started`, `watch-woke`, `watch-ended`, sans titre ni
  chemin.

## Journal d'audit — ✅ (issue #31, décision D12)

Désactivé par défaut ; seule la configuration de l'agence l'active (bloc `audit` de
`jarvis-config.json`). Code : [`audit-log.ts`](../apps/desktop/electron/jarvis/audit-log.ts).

- **Événements.** Appels d'outils de l'agent (début, fin, durée, réussite), commandes proposées
  (accord ou refus de l'utilisateur, code retour), accès aux secrets (nom seulement, outil,
  autorisé ou refusé, par l'utilisateur ou par une autorisation enregistrée), changements de
  réglages administrés, démarrage, arrêt, purge, rupture de chaîne, décisions du relecteur (#54),
  commandes refusées ou exécutées sans isolement faute de bac à sable (#55).
- **Sans contenu par défaut.** Outil, cible réduite (chemin, programme lancé sans ses arguments,
  hôte), durée. En mode `redacted`, les arguments sont gardés, passés par le masquage du coffre,
  les clés sensibles (`token`, `password`, `authorization`, `cookie`…) masquées et les chaînes
  tronquées à 200 caractères. Les sorties ne sont jamais conservées.
- **Intégrité.** `~/.config/Jarvis/audit/AAAA-MM-JJ.jsonl`, en ajout seul, droits `0600`. Chaque
  ligne porte l'empreinte SHA-256 de la précédente et la sienne ; la première ligne d'un jour
  reprend l'empreinte finale du jour précédent. La chaîne est vérifiée au démarrage et à chaque
  consultation ; une ligne modifiée, supprimée ou insérée est signalée (notification, écran,
  événement `audit-chain-broken`). Limite : sans envoi vers un serveur, le chaînage ne détecte
  pas la réécriture complète du journal par quelqu'un qui a accès au compte de l'utilisateur.
- **Rétention.** 14 jours par défaut, de 1 à 365. Les fichiers entiers plus anciens sont supprimés
  au démarrage ; la purge est journalisée.
- **Échec d'écriture.** `best-effort` (défaut) : notification, le travail continue.
  `fail-closed` : les commandes proposées et les usages de secrets sont refusés tant que le
  journal ne peut pas écrire.
- **Consultation.** Paramètres › Activité : état de l'intégrité, filtres (période, type,
  discussion), étapes de chaque appel, actions faites sans demander, export CSV ou JSONL avec
  l'ancre d'intégrité. Consultation seule.
- **Information de l'utilisateur.** Tant que le journal est actif, un indicateur « Journal
  d'activité actif » reste visible en bas de la barre latérale, avec un texte explicatif.
- **À venir.** Remontée vers un serveur (même mécanisme que les traces Internet), protection des
  fichiers contre l'agent par les règles plancher (#53).

## Sandbox Chromium et AppArmor — ✅

Sur Ubuntu 23.10 et suivants, AppArmor interdit les user namespaces non privilégiés. Chromium
retombe alors sur le helper SUID `chrome-sandbox`, qui ne peut pas être setuid root dans une
AppImage montée par l'utilisateur : sans précaution, l'application s'arrêterait au démarrage.

Le crochet `afterPack` renomme le binaire Electron en `jarvis.bin` et installe à sa place un script
`jarvis` qui lance `jarvis.bin` **avec la sandbox** si l'une de ces conditions est remplie :

1. les user namespaces sont disponibles
   (`/proc/sys/kernel/apparmor_restrict_unprivileged_userns` différent de `1`,
   `unprivileged_userns_clone` différent de `0`, `max_user_namespaces` différent de `0`) ;
2. `chrome-sandbox` est setuid et appartient à root (installation hors AppImage par un admin) ;
3. le profil AppArmor `/etc/apparmor.d/jarvis` est installé ;
4. ou la variable `JARVIS_FORCE_SANDBOX=1` est définie.

Sinon, il affiche un avertissement sur la sortie d'erreur et lance `jarvis.bin --no-sandbox`.

Le profil fourni ([`apparmor-jarvis`](../apps/desktop/resources/linux/apparmor-jarvis)) autorise
les user namespaces pour le seul `/home/*/.local/share/jarvis/app/jarvis.bin`, chemin fixe de
l'installation par `scripts/install.sh`. Le lanceur ne compte sur le profil que s'il tourne depuis ce
chemin ; une AppImage lancée directement depuis son montage dans `/tmp` démarre sans sandbox si les
user namespaces sont restreints. Son installation demande root, une fois par poste ; voir
[exploitation.md](exploitation.md).

**Limites connues**

- Le profil est `flags=(unconfined)` : il ne confine rien, il ne fait qu'autoriser `userns`.
- Le profil ne vise plus le montage de l'AppImage (`/tmp/.mount_*`), accessible en écriture à tous :
  n'importe quel programme placé là aurait obtenu le droit de créer des user namespaces (issue #12).
  Il reste un motif sur les dossiers personnels : un utilisateur peut placer un autre programme à
  ce chemin dans son propre dossier, ce qui ne lui donne que ce qu'il pourrait déjà obtenir.
- Le fichier `jarvis.desktop` généré par electron-builder contenait `Exec=AppRun --no-sandbox %U` :
  lancée par une intégration de bureau, l'application démarrait toujours sans sandbox. Corrigé
  (issue #12) : `executableArgs` pose à la place un marqueur neutre, `--jarvis-desktop-entry`, que
  le lanceur retire ; le lanceur décide seul de la sandbox. L'entrée de menu créée par
  `scripts/install.sh` n'a jamais contenu `--no-sandbox`.
- Sans profil ni user namespaces, l'application tourne sans sandbox Chromium : le renderer reste
  isolé par `contextIsolation`, mais une faille de Chromium n'est plus contenue.

## Tâches planifiées application fermée, sans root — ✅ (issue #37, décision D8)

Réglage « Exécuter les tâches planifiées application fermée » (`tasks.runWhenClosed`,
désactivé par défaut, verrouillable par l'agence), dans Réglages › Application, application Linux.

- **Fichiers sous `$HOME` seulement** :
  - [`user-daemon.ts`](../apps/desktop/electron/jarvis/user-daemon.ts) écrit sous `$XDG_CONFIG_HOME`
    (ou `~/.config`) `systemd/user/jarvis-tasks.service` (`--daemon --run-due`, `Nice=10`) et
    `jarvis-tasks.timer` (2 minutes après l'ouverture de session, puis toutes les 5 minutes,
    `Persistent=true`) ;
  - Jarvis ne s'ajoute pas au démarrage de la session ;
  - le réglage désactivé retire ces fichiers, et seulement s'ils sont là ;
  - rien n'est écrit dans `/etc`, `/usr` ni ailleurs hors de `$HOME`. L'e2e
    `background-tasks` le vérifie après un passage du daemon, avec un `$HOME` et un `TMPDIR` de test.
- **Refus de root** : au démarrage, quel que soit le mode (`main.ts`, issue #11), et à
  l'installation de la minuterie (`assertNotRoot`). Le harnais de test l'autorise explicitement
  (`JARVIS_ALLOW_ROOT_FOR_TESTS=1`, version non empaquetée).
- **Jamais deux exécuteurs** : le verrou d'instance unique d'Electron, sous le dossier de données
  de l'utilisateur, est partagé par l'application, `--background` et `--daemon --run-due`. Si
  Jarvis est déjà ouvert, le daemon quitte aussitôt (code 0) et l'application exécute elle-même ce
  qui est dû.
- **Mode `--daemon --run-due`** :
  - ni fenêtre ni recherche de mise à jour ;
  - il exécute les tâches planifiées et les missions arrivées à échéance, attend la fin de leurs
    discussions (30 minutes au plus), puis quitte ;
  - les accès réseau passent par la passerelle et sont consignés comme application ouverte ;
  - si l'utilisateur lance Jarvis pendant ce temps, une fenêtre s'ouvre et l'application reste
    ouverte.
- **Repli** : sans `systemd --user`, les unités sont posées mais la minuterie ne s'active pas. La
  page le dit, et les tâches tournent seulement application ouverte. `resolveLaunchPath` utilise
  `$APPIMAGE`, pas le montage temporaire `/tmp/.mount_*`.

**Limites connues**

- Le service n'a pas de durcissement systemd (`NoNewPrivileges`, `ProtectSystem`…), par choix
  documenté dans le code : le montage d'une AppImage passe par `fusermount` (setuid).
- Comme toute application Chromium, le processus crée pendant son exécution un socket de verrou
  dans le dossier temporaire (`TMPDIR`), retiré à la fin.
- Une tâche qui demande un accord pendant un passage du daemon attend la réponse jusqu'au délai,
  puis le passage s'arrête ; la discussion reste à reprendre dans Jarvis.
- macOS et Windows : pas de minuterie, les tâches tournent application ouverte.

## Sessions administrateur — ✅ (issue #32, décision D13)

Le rôle vient de l'identité : rôle Keycloak (`auth.providers[].adminRole`, `jarvis-admin` par
défaut) avec OIDC, l'utilisateur du poste en mode local, sans fournisseur d'identité (D21). Sont réservés aux
administrateurs :

| Option                                                              | Interface                                         | Process main (refus)                                                                           |
| ------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Fournisseurs : points d'accès, clés d'API, OAuth, limites et tarifs | Paramètres › Fournisseurs masqué                  | connexion, déconnexion, clé d'API, point d'accès (ajout, modification, suppression, détection) |
| Serveurs MCP                                                        | Paramètres › Serveurs MCP masqué                  | ajout, suppression, activation                                                                 |
| Extensions et compétences                                           | interrupteurs désactivés (état visible)           | activation et désactivation                                                                    |
| Mode « Accès complet »                                              | absent du sélecteur de mode                       | choix refusé (sauf s'il est le mode par défaut fixé par l'agence)                              |
| Journal d'audit                                                     | Paramètres › Activité masqué (indicateur visible) | consultation et export                                                                         |

Le refus du process main est la vraie barrière : un utilisateur qui appellerait l'IPC directement
reçoit « Réservé aux administrateurs de Jarvis. ». Le test e2e
[`admin-sessions.spec.ts`](../apps/desktop/tests/core/admin-sessions.spec.ts) vérifie les deux
côtés ; il simule un utilisateur ordinaire avec `JARVIS_TEST_USER_ROLE=user` (build non empaqueté
seulement).

## OIDC ✅ et PKCS#11 📐

**OIDC (issue #16).** Avec `auth.providers` dans la configuration, Jarvis reste verrouillé sur un
écran de connexion qui propose chaque fournisseur déclaré
([`oidc.ts`](../apps/desktop/electron/jarvis/oidc.ts),
[`auth-session.ts`](../apps/desktop/electron/jarvis/auth-session.ts)) :

- client public natif (RFC 8252) : Authorization Code + PKCE S256 dans le **navigateur du
  système** (jamais une fenêtre de Jarvis), retour sur `http://127.0.0.1:<port libre>/callback`,
  `state` et `nonce` vérifiés, aucun secret client ; Jarvis ne voit jamais le mot de passe ;
- jeton d'identité validé dans le process main : signature par les clés JWKS du fournisseur
  (RS/PS/ES, `alg: none` refusé), `iss`, `aud`, `exp`, `nonce` ;
- rôles lus dans `roles`, `realm_access.roles` et `resource_access.<client>.roles` ; le rôle
  `adminRole` (`jarvis-admin` par défaut) fait de l'utilisateur un administrateur ;
- jeton d'accès en mémoire seulement ; jeton de rafraîchissement chiffré par le trousseau dans
  `~/.config/Jarvis/auth-session.enc` (`0600`) pour rouvrir la session au lancement suivant,
  renouvelé avant l'expiration du jeton d'accès (rotation côté Keycloak) ; sans trousseau, rien
  n'est gardé et il faut se reconnecter ;
- déconnexion (Réglages › Application › Session) : fichier supprimé et session fermée côté
  fournisseur ; une session expirée ou révoquée ramène à l'écran de connexion ;
- l'interface ne reçoit que l'état de connexion et l'utilisateur (nom, rôles), jamais un jeton.

Sans `auth`, Jarvis est en mode local : l'utilisateur du poste est son administrateur (décision D21).

**Appels de l'agent vers l'agence (issue #18).** L'extension cachée `jarvis-request-auth`
([`request-auth.ts`](../apps/desktop/electron/jarvis/request-auth.ts)) ajoute, à chaque requête de
l'agent vers un modèle dont l'adresse correspond à une destination de `auth.destinations`, le
jeton d'accès de l'utilisateur connecté (`Authorization: Bearer …`, à la place d'une clé d'API) et
les en-têtes configurés (`{username}`, `{email}` remplacés). Le jeton est celui de la session,
renouvelé avant expiration. Aucune autre destination ne le reçoit ; un en-tête ne peut pas
contenir de retour à la ligne. Limite : la génération automatique du titre des discussions passe
par une session de Pi sans extensions, sans ces en-têtes ; si la passerelle les exige, le titre
retombe sur le premier message. Tests : [`jarvis-oidc.spec.ts`](../apps/desktop/tests/unit/jarvis-oidc.spec.ts)
(validation des jetons, et parcours complet contre le Keycloak de développement quand il tourne)
et [`oidc-sign-in.spec.ts`](../apps/desktop/tests/core/oidc-sign-in.spec.ts) (application réelle).

Les appels OIDC du process main passent par la pile réseau de Chromium (`net.fetch`) après la
décision de la passerelle : un Keycloak d'agence signé par une autorité interne est reconnu s'il
l'est par le système, et le proxy du système s'applique.

**Carte à puce (issue #17) — ✅ par le fournisseur d'identité.** Jarvis n'a aucun code natif :
la carte est lue par le **navigateur du système** quand Keycloak demande un certificat client,
puis Keycloak délivre les jetons OIDC habituels. Jarvis hérite donc de la carte sans toucher au
PIN ni à la clé. Configuration (détaillée dans [exploitation.md](exploitation.md#carte-à-puce-par-keycloak)) :

- Keycloak en HTTPS avec demande de certificat client (`https-client-auth=request`) et l'autorité
  qui émet les cartes dans son magasin de confiance ;
- un flux de connexion avec l'authentificateur « X509/Validate Username Form », qui identifie
  l'utilisateur par le sujet du certificat (repli possible sur le mot de passe) ;
- sur le poste, le module PKCS#11 de la carte (OpenSC, `p11-kit`) déclaré dans la base NSS de
  l'utilisateur (`~/.pki/nssdb`, sans root) ou dans le navigateur.

Testé contre le Keycloak de développement (`scripts/dev-keycloak.sh --x509`, royaume
`agence-carte`) : Chromium présente le certificat d'alice, comme il le ferait depuis la carte, et
Jarvis reçoit l'identité et les rôles sans mot de passe.

**Option mTLS dans l'application — évaluée, non retenue pour l'instant.** Jarvis pourrait
présenter lui-même le certificat de la carte au serveur de configuration ou à LiteLLM : Chromium
lit les jetons PKCS#11 par NSS et Electron laisse choisir le certificat
(`select-client-certificate`). Mais les appels de l'agent vers les modèles partent du process
Node de Pi, qui ne sait pas utiliser une clé non exportable de la carte, et le PIN devrait être
demandé par Jarvis. Avec OIDC, le jeton d'accès issu de la connexion par carte suffit à
authentifier ces appels (issue #18) : l'mTLS n'apporterait qu'une seconde preuve. À reconsidérer
si l'agence exige une authentification mutuelle au niveau TLS.

## Chaîne de distribution

- L'AppImage n'est pas signée. Le fichier `SHA256SUMS.txt` est publié dans la même release : il
  détecte une corruption du téléchargement, pas une substitution par quelqu'un qui contrôlerait la
  release.
- **Mise à jour depuis l'application (issue #35).** Le manifeste `jarvis-update.json` (version,
  canal, `forced`, nom, taille et SHA-256 de l'AppImage) est signé en Ed25519 par la CI ; la clé
  privée est le secret `JARVIS_UPDATE_SIGNING_KEY` du dépôt, la clé publique est embarquée dans
  Jarvis (`platform/app-update.ts`). Jarvis refuse un manifeste mal signé, d'un autre canal ou
  d'une version qui n'est pas plus récente, et un fichier dont la taille ou l'empreinte diffère ;
  rien n'est exécuté avant ces vérifications. Le serveur de l'agence n'a pas la clé : il sert des
  copies des manifestes signés. Sa liste `jarvis-update-policy.json` (versions imposées) n'est pas
  signée : elle ne peut qu'avancer l'installation d'une version signée et plus récente.
- Une version de développement (non packagée) accepte une clé de test
  (`JARVIS_UPDATE_TEST_PUBLIC_KEY`) pour les tests ; une version packagée ne la lit jamais.
- La confiance repose sur le compte GitHub `sicDANGBE` et sur les droits d'écriture du dépôt : le
  workflow publie avec le `GITHUB_TOKEN` du dépôt.
- La mise à jour Windows vérifie un manifeste et une empreinte SHA-256 publiés dans la même release
  (même limite).

## Autres points d'attention

- Les extensions Pi (projet, utilisateur, paquets) s'exécutent avec les droits de l'utilisateur.
  Jarvis s'appuie sur le mécanisme de découverte et de confiance de Pi ; il n'ajoute pas de
  liste blanche d'extensions.
- L'outil `bash` de Pi et le terminal intégré sont disponibles pour tous : le « mode non
  développeur » qui les masquerait n'est que spécifié.
- Le prompt système imposé par l'agence n'existe pas encore : l'utilisateur et les extensions
  gardent la main sur le comportement de l'agent.

## Configuration SSH (Réglages › SSH)

Code : [`electron/remote/ssh-config.ts`](../apps/desktop/electron/remote/ssh-config.ts).

- Jarvis lit `~/.ssh/config` et les fichiers inclus, et n'en modifie qu'un bloc `Host` à la fois ;
  le reste du fichier (commentaires, autres blocs, `Match`, modèles `Host *`) est gardé tel quel.
  Avant chaque écriture, la version précédente est copiée dans `<fichier>.jarvis.bak` ; l'écriture
  est atomique et le fichier reste lisible par son seul propriétaire (`0600`).
- Les options qui lancent un programme local ou changent les fichiers lus (`ProxyCommand`,
  `LocalCommand`, `PermitLocalCommand`, `KnownHostsCommand`, `Include`, `Match`) ne sont **jamais
  écrites** depuis l'interface : un renderer compromis ne peut pas y planter une commande. Celles
  qui existent sont affichées et conservées.
- Les valeurs sont validées dans le process main (pas de retour à la ligne, pas de guillemet,
  longueur bornée) ; un nom d'hôte est un alias simple, sans motif.
- Des clés, Jarvis ne lit que la partie publique (`.pub`) ; une nouvelle clé est créée par
  `ssh-keygen` (ed25519, sans phrase de passe, `0600`) dans `~/.ssh`.
- Si `$HOME` diffère du dossier personnel du compte, Jarvis passe `-F ~/.ssh/config` à `ssh` pour
  que la configuration utilisée soit celle affichée.

Tests : [`jarvis-ssh-config.spec.ts`](../apps/desktop/tests/unit/jarvis-ssh-config.spec.ts),
[`ssh-settings.spec.ts`](../apps/desktop/tests/core/ssh-settings.spec.ts).
