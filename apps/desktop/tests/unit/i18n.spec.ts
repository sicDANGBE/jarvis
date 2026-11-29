import { expect, test } from "@playwright/test";
import {
  LOCALES,
  appLocaleIds,
  defaultLocale,
  languageTagParts,
  localeDefinition,
  matchSystemLocale,
  textDirectionFor,
  type AppLocale,
  type MessageKey,
  type Messages,
} from "../../src/i18n/catalog";
import { localePreferences, resolveLocale, type LocalePreference } from "../../src/i18n/preference";
import { catalogs, interpolate, resolveMessage, translatorFor } from "../../src/i18n/translate";
import { en } from "../../src/i18n/messages/en";
import { fr } from "../../src/i18n/messages/fr";

const englishKeys = new Set(Object.keys(en));
const pluralCategory = /_(zero|one|two|few|many|other)$/;
/** Keys English gives plural forms to; other locales may add any CLDR category for them. */
const pluralBaseKeys = new Set(
  [...englishKeys]
    .filter((key) => pluralCategory.test(key))
    .map((key) => key.replace(pluralCategory, "")),
);

function isEnglishKeyOrPluralForm(key: string): boolean {
  return englishKeys.has(key) || pluralBaseKeys.has(key.replace(pluralCategory, ""));
}
const localeIds = LOCALES.map((locale) => locale.id);

function placeholders(template: string): readonly string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!).sort();
}

/** fr with `keys` removed, as a catalog looks before a translator catches up. */
function frWithout(...keys: readonly MessageKey[]): Partial<Messages> {
  const catalog: Partial<Record<MessageKey, string>> = { ...fr };
  for (const key of keys) delete catalog[key];
  return catalog;
}

test("the locale registry is well formed and covers its own preferences", () => {
  // The first entry is the locale everything falls back to.
  expect(LOCALES[0].id).toBe(defaultLocale);
  expect(new Set(localeIds).size, "locale ids are unique").toBe(LOCALES.length);
  // "system" is the only preference that is not a locale.
  expect([...localePreferences]).toEqual(["system", ...appLocaleIds]);

  for (const locale of LOCALES) {
    const reason = `locale ${locale.id}`;
    expect(locale.label.trim(), `${reason} label`).not.toBe("");
    expect(locale.id, `${reason} looks like a language tag`).toMatch(
      /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/,
    );
    expect(localeDefinition(locale.id).id, reason).toBe(locale.id);
    expect(textDirectionFor(locale.id), reason).toBe("ltr");
  }
});

test("other locales define only English keys, with non-empty copy and the same placeholders", () => {
  for (const locale of LOCALES) {
    for (const [key, copy] of Object.entries(catalogs[locale.id])) {
      const reason = `locale ${locale.id} ${key}`;
      expect(isEnglishKeyOrPluralForm(key), `${reason} is not an English key`).toBe(true);
      expect(copy?.trim(), reason).not.toBe("");
      const source = en[key as MessageKey] ?? en[key.replace(pluralCategory, "") as MessageKey];
      expect(placeholders(copy ?? ""), reason).toEqual(placeholders(source));
    }
  }
});

test("a French key that is not translated yet renders the English copy", () => {
  const french = translatorFor("fr");
  expect(french("settings.nav.general")).toBe("Général");
  expect(french("settings.nav.general")).not.toBe(en["settings.nav.general"]);

  const behind = translatorFor("fr", frWithout("settings.nav.general"));
  expect(behind("settings.nav.general")).toBe("General");
  // Keys the catalog still has keep their translation.
  expect(behind("settings.nav.appearance")).toBe(french("settings.nav.appearance"));
  // Placeholders still fill in on the English fallback.
  expect(translatorFor("fr", {})("secondarySurface.sectionsLabel", { title: "Réglages" })).toBe(
    "Réglages sections",
  );
  // An unknown key falls back to the key itself, never to `undefined`.
  expect(resolveMessage({}, "totally.unknown" as MessageKey)).toBe("totally.unknown");
});

test("interpolate substitutes known names and leaves unknown ones alone", () => {
  expect(interpolate("Search {title}", { title: "settings" })).toBe("Search settings");
  expect(interpolate("{a} {b}", { a: 1 })).toBe("1 {b}");
  expect(interpolate("no placeholders")).toBe("no placeholders");
});

test("a counted message picks the CLDR plural form of the active locale", () => {
  const english = translatorFor("en");
  expect(english("models.count", { count: 1 })).toBe("1 model");
  expect(english("models.count", { count: 0 })).toBe("0 models");
  expect(english("models.count", { count: 4 })).toBe("4 models");
  // French treats 0 as singular, unlike English.
  const french = translatorFor("fr");
  expect(french("models.count", { count: 0 })).toBe("0 modèle");
  expect(french("models.count", { count: 1 })).toBe("1 modèle");
  expect(french("models.count", { count: 4 })).toBe("4 modèles");
  // With no French copy, the English plural forms apply.
  const behind = translatorFor(
    "fr",
    frWithout("models.count", "models.count_one", "models.count_other"),
  );
  expect(behind("models.count", { count: 1 })).toBe("1 model");
  expect(behind("models.count", { count: 2 })).toBe("2 models");
  // A language with more plural forms than English can add them, e.g. Polish "2 modele"
  // but "5 modeli": `Partial<Messages>` accepts the forms and the copy check allows them.
  const polish: Partial<Messages> = {
    "models.count_one": "{count} model",
    "models.count_few": "{count} modele",
    "models.count_many": "{count} modeli",
  };
  expect(new Intl.PluralRules("pl").select(2)).toBe("few");
  expect(isEnglishKeyOrPluralForm("models.count_few")).toBe(true);
  expect(isEnglishKeyOrPluralForm("settings.nav.models_few")).toBe(false);
  expect(Object.keys(polish).every(isEnglishKeyOrPluralForm)).toBe(true);
  // A count on a string without plural forms still resolves the plain message.
  expect(english("settings.nav.models", { count: 3 })).toBe("Models");
});

test("the language follows the OS until the user picks one", () => {
  const cases: readonly (readonly [LocalePreference, readonly string[], AppLocale])[] = [
    // "system" (the default) follows the OS language list, most preferred first.
    ["system", ["en-US", "fr-FR"], "en"],
    ["system", ["fr-CA"], "fr"],
    ["system", ["de-DE", "en-GB"], "en"],
    ["system", [], "fr"],
    ["system", ["fr-FR", "en-US"], "fr"],
    // A language we do not ship reads Jarvis's language, French (decision D2). "xx" is
    // reserved for no linguistic content, so registering a real language never invalidates this.
    ["system", ["xx-XX"], "fr"],
    // An explicit choice wins over the OS.
    ["en", ["fr-FR"], "en"],
    ["fr", ["en-US"], "fr"],
  ];
  for (const [preference, systemLanguages, expected] of cases) {
    const reason = `${preference} ${systemLanguages}`;
    expect(resolveLocale(preference, systemLanguages), reason).toBe(expected);
  }
});

test("language tags split into primary, script and region subtags", () => {
  expect(languageTagParts("zh-Hant-TW")).toEqual({ primary: "zh", script: "hant", region: "tw" });
  expect(languageTagParts("zh-CN")).toEqual({ primary: "zh", script: undefined, region: "cn" });
  expect(languageTagParts("EN-us")).toEqual({ primary: "en", script: undefined, region: "us" });
  expect(matchSystemLocale("FR-be")).toBe("fr");
  expect(matchSystemLocale("  en-GB  ")).toBe("en");
  expect(matchSystemLocale("de-DE")).toBeUndefined();
  expect(matchSystemLocale("")).toBeUndefined();
});
