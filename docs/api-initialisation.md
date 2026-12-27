# Appel d'initialisation — contrat (proposition à valider, issue #6)

> **Statut : proposition, à valider avant d'être implémentée.**
>
> - [D4](decisions.md#d4--configuration-propre-à-jarvis-et-initialisation) prévoit un appel
>   d'initialisation vers le serveur de l'agence. [D21](decisions.md#d21--mode-local-par-défaut)
>   en a reporté l'activation : Jarvis fonctionne sans serveur.
> - Ce document fixe le contrat pour le jour où une agence en fournit un.
> - Le contenu de la réponse existe déjà côté client : c'est le bundle signé de
>   [`managed-config.ts`](../apps/desktop/electron/jarvis/managed-config.ts), décrit par
>   [`jarvis-config.schema.json`](../apps/desktop/resources/jarvis-config.schema.json). Le
>   chargement depuis le serveur (`loadManagedConfig`) existe mais n'est pas encore branché.
> - Les points marqués **« à valider »** sont ceux à trancher.
> - Cette version remplace la première proposition de novembre 2026. Ses écarts sont repris dans
>   « [Différences avec la première proposition](#différences-avec-la-première-proposition) ».

## En une phrase

Au démarrage, Jarvis fait un `GET` en HTTPS vers le serveur de l'agence. Il reçoit une
**enveloppe signée en Ed25519** qui porte toute sa configuration : modèles, réglages, réseau,
identité, mises à jour, assistants. Il garde la dernière enveloppe valide en cache pour
fonctionner hors ligne jusqu'à son expiration.

## Ce que l'appel transporte (besoins de l'issue)

| Besoin                          | Champ du bundle                                                                      | État côté client                       |
| ------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------- |
| Configuration générale          | `systemPrompt`, `settings` (valeur, défaut, verrou), `approvals`, `sandbox`, `audit` | ✅ lu et appliqué (config locale)      |
| Modèles                         | `llm` (passerelle LiteLLM), `models.allowed`, `models.default`                       | ✅                                     |
| Réseau autorisé                 | `egress` (`intranet`, `allowlist`, `deny-all`, `open`), `traces`                     | ✅                                     |
| Outils validés (D13)            | `packages`, `assistants` ; liste d'outils : **à définir avec #33**                   | 🧱 `packages` validé mais pas appliqué |
| Métadonnées de mise à jour (D7) | `updates.server`, `updates.channel`, `updates.autoCheck`                             | ✅ (#35)                               |
| Identité et rôles (D6, D13)     | `auth.providers[]` (OIDC, `adminRole`), `auth.destinations`                          | ✅ (#32)                               |
| Assistants de l'agence (D25)    | `assistants`                                                                         | ✅ (#44)                               |

## Requête

```http
GET /v1/jarvis/init HTTP/1.1
Host: jarvis.agence.lan
Accept: application/json
If-None-Match: "2026-12-27T08:00:00.000Z"
Authorization: Bearer <jeton d'accès OIDC>   (facultatif, voir ci-dessous)
```

- **Adresse** : l'URL complète vient de la configuration initiale livrée avec le client
  (`server.url`). HTTPS obligatoire, déjà vérifié par `loadManagedConfig`. **À valider** : le
  chemin `/v1/jarvis/init`, ou une URL libre choisie par l'agence.
- **Rien d'autre n'est envoyé** :
  - pas d'identifiant de poste, de nom d'utilisateur, de version ni de plateforme ;
  - aucune métrique (règle de sécurité : aucune donnée d'usage ne sort du poste) ;
  - le choix d'une version de l'application passe par le canal de mise à jour (#35), pas par cet
    appel.
- **`If-None-Match`** : l'`issuedAt` du bundle en cache. Le serveur répond `304` s'il n'a rien de
  plus récent. **À valider.**
- **Passerelle réseau** : l'appel passe par
  [`network-gateway.ts`](../apps/desktop/electron/jarvis/network-gateway.ts) comme toute connexion.
  L'hôte du serveur est autorisé par la configuration initiale, et l'utilisateur voit l'accès dans
  l'activité réseau.

## Authentification

Deux niveaux, **à valider** :

1. **Anonyme** (par défaut). Le bundle est le même pour tout le monde, et il est public dans
   l'intranet. Son authenticité ne vient pas du transport mais de la **signature**, vérifiée avec
   la clé publique de la configuration initiale.
2. **Par utilisateur** (facultatif). Une fois l'utilisateur connecté (OIDC, D6), Jarvis refait
   l'appel avec `Authorization: Bearer <access_token>`. Le serveur peut alors répondre un bundle
   propre au rôle ou au groupe : outils, modèles, réglages verrouillés. Le premier appel reste
   anonyme, puisque c'est lui qui fournit `auth.providers`.

Dans les deux cas, le bundle ne contient **aucun secret** : pas de clé d'API en clair. Les jetons
des modèles viennent de la session OIDC ou du coffre (`{{secret:nom}}`, D5). Le champ historique
`llm.apiKey` est à proscrire en production. **À valider** : le retirer du schéma.

## Réponse

`200 OK`, `Content-Type: application/json`, corps conforme à
[`api-initialisation/enveloppe.schema.json`](api-initialisation/enveloppe.schema.json) :

```json
{ "payload": "<bundle JSON en UTF-8, encodé en base64>", "signature": "<Ed25519, base64>" }
```

- `signature` signe **les octets exacts** du payload décodé.
- Le payload est conforme à `jarvis-config.schema.json`, avec trois champs obligatoires :
  - `version` vaut `1` ;
  - `issuedAt` et `expiresAt` sont des dates ISO 8601.
- Exemples, vérifiés par le test `jarvis-init-contract` avec le parseur du client :
  - [`exemple-bundle.json`](api-initialisation/exemple-bundle.json), le bundle en clair ;
  - [`exemple-reponse.json`](api-initialisation/exemple-reponse.json), l'enveloppe signée ;
  - [`exemple-cle-publique.pem`](api-initialisation/exemple-cle-publique.pem), la clé publique
    d'exemple. Sa clé privée a été jetée.

Le client refuse l'enveloppe, sans rien appliquer, dans chacun de ces cas :

- signature fausse, ou clé qui n'est pas Ed25519 ;
- JSON illisible, champ inconnu ou mal typé (schéma strict) ;
- `version` non supportée ;
- `expiresAt` dépassée, ou `issuedAt` à plus de 5 minutes dans le futur ;
- `issuedAt` plus ancien que celui du bundle en cache (anti-retour arrière, #5).

### Codes

| Code                 | Sens                                                   | Comportement du client                                                                    |
| -------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `200`                | Enveloppe signée                                       | Vérifie, remplace le cache, applique (certains réglages au redémarrage).                  |
| `304`                | Rien de plus récent que `If-None-Match`                | Garde le cache.                                                                           |
| `401`                | Jeton absent, expiré ou refusé (appel par utilisateur) | Rafraîchit le jeton une fois, sinon retombe sur l'appel anonyme.                          |
| `403`                | Utilisateur non autorisé à utiliser Jarvis             | Verrouille Jarvis avec le message du serveur (texte brut, 300 caractères). **À valider.** |
| `404`, `410`         | Pas de configuration pour ce poste ou ce rôle          | Comme une panne : cache, sinon mode restreint.                                            |
| `429`, `5xx`, réseau | Serveur indisponible                                   | Garde le cache valide ; nouvel essai avec attente croissante.                             |

## Rafraîchissement

- Au démarrage, avant l'application des réglages réseau, avec 10 secondes au plus. Au-delà,
  Jarvis démarre sur le cache.
- Puis toutes les **6 heures** tant que Jarvis est ouvert, et à chaque connexion d'un utilisateur.
  **À valider** : la fréquence, ou un champ `refreshHours` dans le bundle.
- Un bundle plus récent qui change le réseau, les modèles ou les assistants s'applique à la
  volée. Ce qui touche au démarrage (passerelle LiteLLM, fournisseurs OIDC) demande un
  redémarrage, que Jarvis propose sans l'imposer.

## Hors ligne

- **Cache** : la dernière enveloppe valide est gardée telle quelle sous `<userData>`, signature
  comprise, et revérifiée à chaque lecture.
- **Cache valide** (non expiré) : Jarvis fonctionne normalement, avec un avertissement discret.
- **Cache expiré ou absent** : mode restreint. Jarvis reste en intranet seul et refuse Internet
  même si l'utilisateur l'avait ouvert ; seuls les fournisseurs de modèles locaux restent
  disponibles. Le message dit pourquoi et quand le serveur a répondu pour la dernière fois.
  **À valider** : restreint, ou bloquant comme le défaut de traces (#42).
- La durée de validité (`expiresAt - issuedAt`) est le choix de l'agence : 14 jours dans
  l'exemple.

## Configuration initiale livrée avec le client

L'appel a besoin de deux valeurs avant tout échange : l'adresse du serveur et sa clé publique.
**À valider** : où les mettre.

- **Proposé** : un bloc `server: { url, publicKey }` dans `jarvis-config.json`. L'agence le
  dépose dans `~/.config/Jarvis/` au déploiement, ou `scripts/install.sh --config <fichier>`
  l'y place. La configuration locale reste lue en complément.
- **Autres options** :
  - une valeur intégrée à une build propre à l'agence ;
  - un fichier à côté de l'AppImage, ce qui suppose un dossier d'installation partagé.

## Sécurité

- Authenticité et intégrité par la signature, pas par le transport. Le HTTPS protège en plus la
  confidentialité.
- Clé publique fixée par la configuration initiale. La rotation de clé passe par le champ `keyId`
  de l'enveloppe et une liste de clés dans la configuration initiale. **À valider.**
- Aucune donnée d'usage dans la requête ; aucun secret dans la réponse.
- La réponse ne peut qu'**encadrer** : un bundle ne donne jamais à l'agent plus que les règles
  plancher ne permettent. Les accords, le refus de root et les dossiers accordés restent ceux du
  poste.

## Différences avec la première proposition

La première proposition (novembre 2026, avant D21 et avant que le bundle signé soit livré) partait
d'un format neuf, `version: 2`. Celle-ci repart du format que le client sait déjà lire et vérifier,
pour qu'un serveur puisse le servir sans changer le client.

| Première proposition                                                     | Ici                                                                                                                                                                                                        |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/init` avec `client.version`, `channel`, `platform`, `arch` | `GET` sans corps. La version et la plateforme sont des données sur le poste : elles ne sortent pas sans décision explicite. Le canal se lit dans la réponse (`updates.channel`).                           |
| `sequence` (entier) contre le retour arrière                             | `issuedAt`, déjà vérifié contre le cache (#5).                                                                                                                                                             |
| Bloc `user` (identifiant, nom, rôles, offre)                             | L'identité vient du jeton OIDC (#32) : ce sont les claims qui la portent, pas la configuration.                                                                                                            |
| `refreshAfterSeconds`                                                    | Rafraîchissement fixe à 6 h, ou `refreshHours` (question 5).                                                                                                                                               |
| `profiles`                                                               | `assistants`, au format D25 livré avec #44.                                                                                                                                                                |
| `endpoints` (voix, OCR, messagerie, traces)                              | Réglages administrés existants (`ocr.url`, `mail.imap`, `mail.caldav`, `voice.*` pour la dictée et la synthèse vocale), dans `settings`, avec valeur, défaut et verrou ; `traces` pour l'envoi des traces. |
| `tools.allowed`, `tools.suggested`, `mcpServers`                         | Pas encore dans le bundle : à définir avec #33 (outils) et #34 (catalogue MCP).                                                                                                                            |
| `llm.quota`                                                              | Absent : le quota relève de la passerelle LiteLLM, qui refuse au-delà.                                                                                                                                     |
| `updates.latest`, `url`, `sha256`                                        | Le manifeste signé du canal de mise à jour (#35) ; la réponse ne cite que le serveur et le canal.                                                                                                          |

## Questions à trancher

1. Chemin fixe `/v1/jarvis/init`, ou URL libre ?
2. Appel par utilisateur avec jeton OIDC (bundle par rôle) : oui ou non, dès la première version ?
3. `If-None-Match` et `304` : oui ?
4. Hors ligne avec cache expiré : mode restreint (proposé) ou blocage ?
5. Rafraîchissement : fixe à 6 h, ou `refreshHours` dans le bundle ?
6. Configuration initiale : bloc `server` dans `jarvis-config.json` (proposé) ?
7. Retirer `llm.apiKey` du schéma ?
8. Rotation des clés : `keyId` et liste de clés publiques ?
9. Liste des outils validés : un champ `tools` dédié (#33), ou seulement `packages` et
   `assistants` ?
10. Une seule route d'initialisation, ou des routes séparées (configuration, mises à jour,
    traces) ? Proposé : une seule ; les mises à jour gardent leur manifeste (#35).
11. Liste des clés de `settings` que l'agence peut fixer dès la première version.
