/**
 * The title a thread carries until it gets its own. It is a stored marker (automatic titling
 * replaces it), not a text to show: `displayThreadTitle` gives the words in the user's language.
 */
export const NEW_THREAD_PLACEHOLDER_TITLE = "New thread";

export function displayThreadTitle(title: string, untitled: string): string {
  return title === NEW_THREAD_PLACEHOLDER_TITLE ? untitled : title;
}
