# Appel d'initialisation — contrat (validé, issue #6 ; implémenté, issue #100)

> **Statut : contrat validé le 2026-12-27, implémenté par l'issue #100.**
>
> - [D4](decisions.md#d4--configuration-propre-à-jarvis-et-initialisation) prévoit un appel
>   d'initialisation vers le serveur de l'agence. [D21](decisions.md#d21--mode-local-par-défaut)
>   en a reporté l'activation : Jarvis fonctionne sans serveur.
> - Ce document fixe le contrat pour le jour où une agence en fournit un.
> - Le contenu de la réponse existe déjà côté client : c'est le bundle signé de
>   [`managed-config.ts`](../apps/desktop/electron/jarvis/managed-config.ts), décrit par
>   [`jarvis-config.schema.json`](../apps/desktop/resources/jarvis-config.schema.json). Le client
>   est [`init-server.ts`](../apps/desktop/electron/jarvis/init-server.ts) ; la mise en service
>   est décrite dans [exploitation.md](exploitation.md#configuration-centrale-signée).
> - Les choix tranchés sont résumés dans « [Décisions](#décisions-validées-le-2026-12-27) ».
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
  (`server.url`). HTTPS obligatoire, déjà vérifié par `loadManagedConfig`. L'agence choisit
  l'URL ; `/v1/jarvis/init` est le chemin recommandé.
- **Rien d'autre n'est envoyé** :
  - pas d'identifiant de poste, de nom d'utilisateur, de version ni de plateforme ;
  - aucune métrique (règle de sécurité : aucune donnée d'usage ne sort du poste) ;
  - le choix d'une version de l'application passe par le canal de mise à jour (#35), pas par cet
    appel.
- **`If-None-Match`** : l'`issuedAt` du bundle en cache. Le serveur répond `304` s'il n'a rien de
  plus récent.
- **Passerelle réseau** : l'appel passe par
  [`network-gateway.ts`](../apps/desktop/electron/jarvis/network-gateway.ts) comme toute connexion.
  L'hôte du serveur est autorisé par la configuration initiale, et l'utilisateur voit l'accès dans
  l'activité réseau.

## Authentification

Deux niveaux :

1. **Anonyme** (par défaut). Le bundle est le même pour tout le monde, et il est public dans
   l'intranet. Son authenticité ne vient pas du transport mais de la **signature**, vérifiée avec
   la clé publique de la configuration initiale.
2. **Par utilisateur** (facultatif). Une fois l'utilisateur connecté (OIDC, D6), Jarvis refait
   l'appel avec `Authorization: Bearer <access_token>`. Le serveur peut alors répondre un bundle
   propre au rôle ou au groupe : outils, modèles, réglages verrouillés. Le premier appel reste
   anonyme, puisque c'est lui qui fournit `auth.providers`.

Dans les deux cas, le bundle ne contient **aucun secret** : pas de clé d'API en clair. Les jetons
des modèles viennent de la session OIDC ou du coffre (`{{secret:nom}}`, D5). Le champ historique
`llm.apiKey` est refusé dans un bundle servi par le serveur ; il reste toléré dans le
`jarvis-config.json` local, pour le développement seulement.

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

| Code                 | Sens                                                   | Comportement du client                                                     |
| -------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------- |
| `200`                | Enveloppe signée                                       | Vérifie, remplace le cache, applique (certains réglages au redémarrage).   |
| `304`                | Rien de plus récent que `If-None-Match`                | Garde le cache.                                                            |
| `401`                | Jeton absent, expiré ou refusé (appel par utilisateur) | Rafraîchit le jeton une fois, sinon retombe sur l'appel anonyme.           |
| `403`                | Utilisateur non autorisé à utiliser Jarvis             | Verrouille Jarvis avec le message du serveur (texte brut, 300 caractères). |
| `404`, `410`         | Pas de configuration pour ce poste ou ce rôle          | Comme une panne : cache, sinon mode restreint.                             |
| `429`, `5xx`, réseau | Serveur indisponible                                   | Garde le cache valide ; nouvel essai avec attente croissante.              |

## Rafraîchissement

- Au démarrage, Jarvis applique aussitôt la dernière configuration valide en cache, puis
  interroge le serveur dès que sa fenêtre est chargée (10 secondes au plus par appel), pour que
  l'utilisateur voie l'accès réseau. La réponse s'applique sans redémarrage pour ce qui le permet.
- Puis toutes les **6 heures** tant que Jarvis est ouvert, et à chaque connexion d'un utilisateur.
  La fréquence est fixe dans la première version : pas de champ `refreshHours`.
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
- La durée de validité (`expiresAt - issuedAt`) est le choix de l'agence : 14 jours dans
  l'exemple.

## Configuration initiale livrée avec le client

L'appel a besoin de deux valeurs avant tout échange : l'adresse du serveur et sa clé publique.
Elles vont dans un bloc `server` de `jarvis-config.json` :

```json
{
  "server": {
    "url": "https://jarvis.agence.lan/v1/jarvis/init",
    "publicKeys": [{ "keyId": "2026", "pem": "-----BEGIN PUBLIC KEY-----…" }]
  }
}
```

- L'agence dépose ce fichier dans `~/.config/Jarvis/` au déploiement, ou
  `scripts/install.sh --config <fichier>` l'y place.
- La configuration locale reste lue en complément.
- Écartés : une valeur intégrée à une build propre à l'agence, et un fichier à côté de l'AppImage
  (il supposerait un dossier d'installation partagé).

## Sécurité

- Authenticité et intégrité par la signature, pas par le transport. Le HTTPS protège en plus la
  confidentialité.
- Clés publiques fixées par la configuration initiale (`server.publicKeys`). Pendant une rotation,
  la liste en porte deux ; l'enveloppe désigne la sienne par `keyId`. Sans `keyId`, le client
  essaie chaque clé de la liste.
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
| `refreshAfterSeconds`                                                    | Rafraîchissement fixe à 6 h.                                                                                                                                                                               |
| `profiles`                                                               | `assistants`, au format D25 livré avec #44.                                                                                                                                                                |
| `endpoints` (voix, OCR, messagerie, traces)                              | Réglages administrés existants (`ocr.url`, `mail.imap`, `mail.caldav`, `voice.*` pour la dictée et la synthèse vocale), dans `settings`, avec valeur, défaut et verrou ; `traces` pour l'envoi des traces. |
| `tools.allowed`, `tools.suggested`, `mcpServers`                         | Champ `tools` dédié, défini avec #33 ; catalogue MCP avec #34.                                                                                                                                             |
| `llm.quota`                                                              | Absent : le quota relève de la passerelle LiteLLM, qui refuse au-delà.                                                                                                                                     |
| `updates.latest`, `url`, `sha256`                                        | Le manifeste signé du canal de mise à jour (#35) ; la réponse ne cite que le serveur et le canal.                                                                                                          |

## Décisions (validées le 2026-12-27)

| #   | Question                           | Décision                                                                                                  |
| --- | ---------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | Chemin de l'appel                  | URL complète dans `server.url`, choisie par l'agence ; `/v1/jarvis/init` recommandé.                      |
| 2   | Appel par utilisateur (jeton OIDC) | Oui, en option : premier appel anonyme, puis appel avec le jeton si le serveur sert des bundles par rôle. |
| 3   | `If-None-Match` et `304`           | Oui.                                                                                                      |
| 4   | Cache expiré ou absent             | Mode restreint (intranet seul, modèles locaux), pas de blocage.                                           |
| 5   | Rafraîchissement                   | Fixe : au démarrage, toutes les 6 h et à chaque connexion.                                                |
| 6   | Configuration initiale             | Bloc `server: { url, publicKeys }` dans `jarvis-config.json`.                                             |
| 7   | `llm.apiKey`                       | Refusé dans un bundle servi ; toléré dans la configuration locale de développement.                       |
| 8   | Rotation des clés                  | `keyId` dans l'enveloppe et liste `server.publicKeys`.                                                    |
| 9   | Outils validés                     | Champ `tools` dédié, défini avec #33.                                                                     |
| 10  | Une route ou plusieurs             | Une seule ; les mises à jour gardent leur manifeste signé (#35).                                          |
| 11  | Réglages que l'agence peut fixer   | Tout le catalogue des réglages administrés (`managed-settings.ts`) ; une clé inconnue est refusée.        |
| —   | `403`                              | Jarvis se verrouille et affiche le message du serveur (texte brut, 300 caractères).                       |

Implémenté par [#100](https://github.com/sicDANGBE/jarvis/issues/100). Seul écart : l'appel au démarrage attend
la fenêtre au lieu de précéder l'application des réglages, et Jarvis démarre sur le cache.
