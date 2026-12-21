import type { DictationProtocol } from "../../../contracts/dictation";

/**
 * Ajoute un morceau dicté au brouillon. En `transcriptions`, chaque tranche est une phrase : une
 * espace la sépare de la précédente. En `realtime`, les morceaux arrivent avec leurs espaces.
 * Le premier morceau d'une dictée se sépare du texte déjà écrit.
 */
export function appendDictation(
  draft: string,
  text: string,
  options: { readonly first: boolean; readonly protocol: DictationProtocol },
): string {
  const piece = options.first || options.protocol === "transcriptions" ? text.trimStart() : text;
  if (!piece) return draft;
  const separate =
    draft !== "" && !/\s$/.test(draft) && (options.first || options.protocol === "transcriptions");
  return `${draft}${separate ? " " : ""}${piece}`;
}

/** Float32 [-1, 1] → PCM16 petit-boutiste. */
export function toPcm16(samples: Float32Array): Uint8Array {
  const pcm = new Int16Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index] ?? 0));
    pcm[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return new Uint8Array(pcm.buffer);
}
