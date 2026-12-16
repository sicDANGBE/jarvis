import { expect, test } from "@playwright/test";
import { displayThreadTitle } from "../../contracts/thread-title";
import { translatorFor } from "../../src/i18n/translate";
import { formatRelativeTime } from "../../src/lib/string-utils";

// Issue #71: what the renderer computes reads in French too.
const t = translatorFor("fr");
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

test("les durées courtes sont en français", () => {
  expect(formatRelativeTime(ago(0), t)).toBe("à l'instant");
  expect(formatRelativeTime(ago(5), t)).toBe("5 min");
  expect(formatRelativeTime(ago(3 * 60), t)).toBe("3 h");
  expect(formatRelativeTime(ago(3 * 24 * 60), t)).toBe("3 j");
  expect(formatRelativeTime(ago(15 * 24 * 60), t)).toBe("2 sem.");
});

test("une discussion sans titre s'affiche en français, les titres choisis restent tels quels", () => {
  expect(displayThreadTitle("New thread", t("nav.newThread"))).toBe("Nouvelle discussion");
  expect(displayThreadTitle("New thread 2", t("nav.newThread"))).toBe("New thread 2");
});
