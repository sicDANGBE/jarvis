/** Reconnaissance de texte (issue #45) : les protocoles du service réglé. */
export const OCR_PROTOCOLS = ["chat", "mistral"] as const;
export type OcrProtocol = (typeof OCR_PROTOCOLS)[number];
