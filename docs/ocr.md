# Reconnaissance de texte (OCR)

Issue #45, décision [D18](decisions.md#d18--voix-et-reconnaissance-de-texte). Jarvis lit le texte
des images et des documents numérisés (factures, courriers, photos de tableaux, captures) par un
**service d'OCR réglé** : un serveur de l'agence, ou un service sur le poste. Aucun moteur n'est
embarqué dans l'AppImage.

## Ce que fait Jarvis

- **Outil `ocr_read`** (extension intégrée « Text recognition (OCR) ») : l'agent lit le texte d'une
  image (`png`, `jpg`, `webp`, `gif`, `bmp`, `tiff`) ou d'un PDF numérisé du dossier de la
  discussion ou d'un dossier accordé ; le texte revient en Markdown (tableaux compris). Un lien qui
  sort de ces dossiers est refusé. 20 Mo au plus par fichier ; le texte est coupé au-delà de 100 000
  caractères.
- **Modèles sans vision** (réglage `ocr.automatic`, activé par défaut) : quand le modèle de la
  discussion ne lit pas les images, chaque image du contexte — jointe par l'utilisateur ou rendue
  par un outil — lui parvient sous la forme de son texte reconnu, précédé de « Texte reconnu dans
  l'image (OCR) ». La transcription garde l'image : un changement de modèle en cours de discussion
  retrouve l'image d'origine. Une image n'est envoyée qu'une fois au service (cache en mémoire, par
  empreinte) ; une panne devient une note pour le modèle, pas un échec du tour.
- Les assistants **Recherche documentaire** et **Documents** reçoivent `ocr_read`.

## Protocoles

| Protocole (`ocr.protocol`) | Appel                       | Modèles                                                                                                                 | PDF                                                                        |
| -------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `chat` (par défaut)        | `POST /v1/chat/completions` | Un modèle de vision servi en compatible OpenAI : olmOCR 2, Nanonets-OCR, dots.ocr, PaddleOCR-VL, Qwen2.5-VL (vLLM)      | Page par page, rendues par `pdftoppm` (Poppler) du poste, 30 pages au plus |
| `mistral`                  | `POST /v1/ocr`              | Mistral OCR ou un service qui suit son format (`document` en `image_url` ou `document_url`, réponse `pages[].markdown`) | Envoyé tel quel                                                            |

Le protocole `chat` envoie l'image en data URL avec une consigne (`ocr.prompt` ; vide : transcrire
tout le texte en Markdown), à température 0. `pdftoppm` tourne dans le bac à sable, sur une copie du
document dans un dossier temporaire supprimé ensuite ; sans lui, un PDF demande le protocole
`mistral`.

**Configuration recommandée** : **olmOCR 2** (`allenai/olmOCR-2-7B-1025-FP8`) sur vLLM, par exemple
`vllm serve allenai/olmOCR-2-7B-1025-FP8 --max-model-len 16384`, puis `ocr.url` =
`http://serveur:8000/v1`. Le même vLLM peut servir un modèle plus léger (Nanonets-OCR-s, 3B) sur un
GPU modeste.

## Réglages

Réglages › Reconnaissance de texte, administrables (D15) : `ocr.url`, `ocr.protocol`, `ocr.model`,
`ocr.prompt`, `ocr.secret` (nom de la clé dans le coffre-fort), `ocr.automatic`. Tableau complet :
[exploitation.md](exploitation.md).

## Confidentialité

L'image ou le document part du process main vers le service réglé, et seulement lui : la passerelle
réseau juge et signale chaque connexion. Réglages avertit quand le service n'est pas sur le poste.
La clé reste dans le coffre-fort ; ni l'image ni le texte ne sont écrits sur le disque par l'OCR
(le texte rendu par `ocr_read` est un résultat d'outil, gardé dans la transcription comme les
autres).
