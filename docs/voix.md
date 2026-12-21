# Voix : dictée (issue #46)

Jarvis capte la voix de l'utilisateur et l'envoie à un **service de reconnaissance vocale compatible
OpenAI** choisi dans Réglages › Voix ; le texte reconnu arrive dans le champ de saisie, **sans être
envoyé** : l'utilisateur le relit, le corrige, puis l'envoie. Aucun moteur n'est embarqué dans
l'AppImage (décision [D18](decisions.md#d18--voix-et-reconnaissance-de-texte)).

## Utilisation

- Le **micro** apparaît dans le champ de saisie (nouvelle discussion et discussion ouverte) dès qu'une
  adresse de service et un modèle sont réglés, et que « Micro dans le champ de saisie » est actif.
- Un clic lance la dictée (le bouton passe en rouge), un second l'arrête ; Jarvis transcrit alors la
  fin de l'enregistrement puis rend la main. Quitter la discussion annule la dictée.
- Une erreur (service injoignable, accès refusé par la passerelle, clé absente) s'affiche à côté du
  micro ; le brouillon déjà écrit n'est jamais effacé.

## Deux protocoles

| Protocole        | Point d'accès              | Fonctionnement                                                                                                                                                      | Pour                                                         |
| ---------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `transcriptions` | `/v1/audio/transcriptions` | L'audio est découpé en tranches (coupure sur un silence d'au moins 0,6 s après 4 s, au plus 25 s ; les tranches muettes ne partent pas), envoyées une à une en WAV. | Whisper (vLLM, whisper.cpp, faster-whisper, Albert, OpenAI…) |
| `realtime`       | `/v1/realtime` (WebSocket) | Flux continu en PCM 16 bits 16 kHz ; le texte s'affiche pendant que l'utilisateur parle.                                                                            | vLLM avec Voxtral Realtime                                   |

L'adresse réglée est la base de l'API (`http://serveur:8000/v1`) ; Jarvis ajoute le chemin du
protocole (et passe en `ws://` ou `wss://` pour le temps réel). Le texte d'une tranche est ajouté au
brouillon avec une espace ; celui du temps réel est collé tel que le modèle l'envoie.

## Configuration recommandée

**Whisper large-v3-turbo sur vLLM** (protocole `transcriptions`) : bonne qualité en français, rapide,
servi par la même pile que les modèles de langage de l'agence.

```bash
vllm serve openai/whisper-large-v3-turbo --port 8000
```

**Voxtral Mini 4B Realtime sur vLLM** (protocole `realtime`) : le texte arrive en continu (options
de lancement selon la fiche du modèle et la version de vLLM).

```bash
vllm serve mistralai/Voxtral-Mini-4B-Realtime-2602 --port 8001
```

**Poste sans GPU** : un serveur compatible sur la boucle locale, par exemple `whisper.cpp`
(`whisper-server --port 8080 --inference-path /v1/audio/transcriptions`), avec le protocole
`transcriptions` et l'adresse `http://127.0.0.1:8080/v1`. Un paquet de moteurs locaux (whisper.cpp,
Piper) est prévu plus tard.

## Réglages (administrés, décision D15)

| Réglage                        | Défaut             | Effet                                                                                          |
| ------------------------------ | ------------------ | ---------------------------------------------------------------------------------------------- |
| `voice.dictation`              | `true`             | Micro dans le champ de saisie (s'il y a une adresse et un modèle).                             |
| `voice.transcription.url`      | `""`               | Base de l'API (`http` ou `https`, sans identifiants dans l'adresse).                           |
| `voice.transcription.protocol` | `"transcriptions"` | `transcriptions` ou `realtime`.                                                                |
| `voice.transcription.model`    | `""`               | Modèle tel que le service le nomme.                                                            |
| `voice.transcription.language` | `"fr"`             | Code de langue à deux ou trois lettres ; vide : détectée par le modèle.                        |
| `voice.transcription.secret`   | `""`               | Nom d'un secret du coffre-fort envoyé en `Authorization: Bearer`, si le service en demande un. |

L'agence peut imposer le service à tous les postes :

```json
{
  "settings": {
    "voice.transcription.url": { "value": "http://gpu.agence.lan:8000/v1", "locked": true },
    "voice.transcription.model": { "value": "openai/whisper-large-v3-turbo", "locked": true }
  }
}
```

## Confidentialité et réseau

- L'audio est capté par le renderer, transmis au process main par IPC (au plus 64 Ko par envoi,
  une seule dictée par fenêtre) et envoyé **par le process main** : la connexion passe par la
  [passerelle réseau](securite.md#passerelle-réseau--) et chaque accès est signalé. Un service de
  l'intranet est joignable par défaut ; un service sur Internet doit être autorisé comme tout site.
- Réglages › Voix avertit quand l'adresse n'est pas sur ce poste : la voix en sort alors.
- La clé du service reste dans le coffre-fort : le réglage ne contient que son nom, et la valeur n'est
  lue qu'au début de la dictée, dans le process main.
- Rien n'est enregistré sur le disque : ni l'audio, ni le texte en dehors du brouillon.

Code : [`electron/jarvis/dictation.ts`](../apps/desktop/electron/jarvis/dictation.ts) (protocoles),
[`dictation-service.ts`](../apps/desktop/electron/jarvis/dictation-service.ts) (sessions par fenêtre),
[`src/features/dictation`](../apps/desktop/src/features/dictation) (micro). Tests :
`tests/unit/jarvis-dictation.spec.ts`, `tests/core/dictation.spec.ts` (faux micro et faux serveurs
des deux protocoles).
