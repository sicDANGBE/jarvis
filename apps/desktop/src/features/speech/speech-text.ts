import { SPEECH_MAX_CHARS } from "../../../contracts/speech";

/**
 * Le texte d'une réponse tel qu'il se lit (issue #47) : sans la mise en forme Markdown, sans
 * blocs de code ni adresses, qui ne s'écoutent pas.
 */
export function speechText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, "\n")
    .replace(/<[^>\n]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+(.*)$/gm, "$1.")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*([-*+]|\d+[.)])\s+/gm, "")
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, "")
    .replace(/\|/g, ", ")
    .replace(/(\*\*|__|\*|_|~~)(?=\S)([^*_~\n]+?)\1/g, "$2")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/**
 * Des morceaux de phrases entières, pour que la lecture commence vite (le premier est court) et
 * que chaque demande reste petite. Une phrase trop longue se coupe sur une espace.
 */
export function speechChunks(text: string, first = 200, max = 600): string[] {
  const limit = Math.min(max, SPEECH_MAX_CHARS);
  const sentences = text.match(/[^.!?…;:\n]+(?:[.!?…;:]+|\n|$)/g) ?? [];
  const chunks: string[] = [];
  let current = "";
  const push = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };
  for (const raw of sentences) {
    let sentence = raw.replace(/\s+/g, " ");
    const room = () => (chunks.length === 0 ? first : limit);
    while (sentence.trim().length > room()) {
      push();
      const cut = sentence.lastIndexOf(" ", room());
      const at = cut > 0 ? cut : room();
      chunks.push(sentence.slice(0, at).trim());
      sentence = sentence.slice(at);
    }
    if ((current + sentence).trim().length > room()) push();
    current += sentence;
  }
  push();
  return chunks.filter((chunk) => /[\p{L}\p{N}]/u.test(chunk));
}
