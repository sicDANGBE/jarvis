# Voix : dictée (issue #46) et lecture à voix haute (issue #47)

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

## Lecture à voix haute (issue #47)

Jarvis lit ses réponses à voix haute, à la demande, par un **service de synthèse vocale compatible
OpenAI** (`POST /v1/audio/speech`).

- Un bouton **« Lire »** apparaît sous chaque réponse dès qu'un modèle de lecture est réglé (et que
  « « Lire » sous les réponses » est actif). Pendant la lecture, il devient **« Arrêter »** et reste
  visible ; un clic coupe le son **et** la demande en cours. Lire une autre réponse arrête la
  première : une seule lecture à la fois.
- Le texte lu est celui de la réponse **sans sa mise en forme** : ni blocs de code, ni adresses, ni
  symboles Markdown ; les titres et les éléments de liste deviennent des phrases.
- La réponse est découpée en **phrases entières** (un premier morceau court, pour que la lecture
  commence vite, puis des morceaux de 600 caractères au plus) ; le morceau suivant est demandé
  pendant que le précédent se lit.
- Sans adresse propre, le service de la dictée est utilisé (avec sa clé) : un même serveur, par
  exemple Speaches, sert souvent les deux.

| Service                                     | Exemple de réglage                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------------ |
| Kokoro-FastAPI (GPU ou processeur)          | modèle `kokoro`, voix `ff_siwis` (française)                                   |
| Speaches (Piper ou Kokoro, un seul serveur) | le modèle Piper français installé (voix `fr_FR-siwis-medium`, par exemple)     |
| openedai-speech (Piper)                     | modèle `tts-1`, voix associée à une voix Piper française dans sa configuration |
| LocalAI                                     | le modèle de synthèse installé                                                 |

Piper tourne sans GPU, sur le poste lui-même (`http://127.0.0.1:…/v1`) : rien ne quitte alors
l'ordinateur. Le paquet de moteurs locaux (whisper.cpp, Piper) prévu plus tard évitera de les
installer à part.

| Réglage               | Défaut | Effet                                                                     |
| --------------------- | ------ | ------------------------------------------------------------------------- |
| `voice.speech`        | `true` | Bouton « Lire » sous les réponses (s'il y a un modèle).                   |
| `voice.speech.url`    | `""`   | Base de l'API de synthèse ; vide : celle de la dictée.                    |
| `voice.speech.model`  | `""`   | Modèle de synthèse tel que le service le nomme.                           |
| `voice.speech.voice`  | `""`   | Voix du modèle ; vide : celle du service.                                 |
| `voice.speech.speed`  | `"1"`  | Vitesse : `0.8`, `1`, `1.2` ou `1.5`.                                     |
| `voice.speech.secret` | `""`   | Nom du secret du coffre-fort ; vide avec l'adresse de la dictée : sa clé. |

Le texte lu part **du process main**, par la passerelle réseau, comme la dictée ; Réglages › Voix
avertit quand le service n'est pas sur le poste. Le son n'est jamais écrit sur le disque : il est
joué depuis la mémoire puis libéré.

Code : [`electron/jarvis/dictation.ts`](../apps/desktop/electron/jarvis/dictation.ts) (protocoles),
[`speech.ts`](../apps/desktop/electron/jarvis/speech.ts) (synthèse),
[`src/features/speech`](../apps/desktop/src/features/speech) (texte lu, lecteur, bouton « Lire »),
[`dictation-service.ts`](../apps/desktop/electron/jarvis/dictation-service.ts) (sessions par fenêtre),
[`src/features/dictation`](../apps/desktop/src/features/dictation) (micro). Tests :
`tests/unit/jarvis-dictation.spec.ts`, `tests/core/dictation.spec.ts` (faux micro et faux serveurs
des deux protocoles), `tests/unit/jarvis-speech.spec.ts`, `tests/core/read-aloud.spec.ts`.
