import { expect, test } from "@playwright/test";
import {
  accentChoices,
  builtinPresets,
  DEFAULT_APPEARANCE,
  matchesPreset,
  parsePreset,
  serializePreset,
  tintIds,
  toAppearanceSettings,
  toAppearanceState,
} from "../../contracts/appearance";
import { contrastRatio, themeTokensFor } from "../../contracts/theme";
import type { TimelineToolCall } from "../../contracts/timeline-types";
import { buildDisplayTimelineItems } from "../../src/features/conversation/timeline-turns";

test("chaque accent reste lisible sur chaque fond, en clair et en sombre", () => {
  const accents = [...accentChoices.map(({ hex }) => hex), "#ffff00", "#000000", "#ffffff"];
  for (const tint of tintIds) {
    for (const variant of ["light", "dark"] as const) {
      for (const accent of accents) {
        const tokens = themeTokensFor("jarvis", variant, { accent, tint });
        const label = `${tint} ${variant} ${accent}`;
        expect(contrastRatio(tokens["--accent"]!, tokens["--main"]!), label).toBeGreaterThan(4.5);
        expect(
          contrastRatio(tokens["--button-primary-ink"]!, tokens["--button-primary-bg"]!),
          label,
        ).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(tokens["--muted"]!, tokens["--sidebar"]!), label).toBeGreaterThan(4.4);
      }
    }
  }
});

test("un préréglage s'exporte et se relit à l'identique", () => {
  for (const preset of builtinPresets) {
    const read = parsePreset(serializePreset(preset), "x");
    expect(read && matchesPreset(read, preset), preset.id).toBe(true);
  }
  expect(parsePreset("{}", "x")).toBeUndefined();
  expect(parsePreset("pas du json", "x")).toBeUndefined();
});

test("une valeur inconnue ou hors bornes reprend un réglage sûr", () => {
  expect(toAppearanceSettings(undefined)).toEqual(DEFAULT_APPEARANCE);
  const read = toAppearanceSettings({ accent: "url(x)", uiSize: 400, chatSize: "9", tint: "x" });
  expect(read).toEqual({ ...DEFAULT_APPEARANCE, uiSize: 18 });
  expect(toAppearanceState({ saved: [{ name: "" }, 3, { name: "A" }] }).saved).toHaveLength(1);
});

test("les appels d'outils terminés qui se suivent tiennent sur une ligne, les échecs restent visibles", () => {
  const call = (id: string, status: TimelineToolCall["status"]): TimelineToolCall => ({
    kind: "tool",
    id,
    callId: id,
    toolName: "bash",
    status,
    label: id,
    createdAt: "2026-12-16T10:00:00.000Z",
  });
  const rows = (items: readonly TimelineToolCall[], groupTools = true) =>
    buildDisplayTimelineItems(items, { groupTools }).map((item) => item.id);
  const success = [call("a", "success"), call("b", "success")];
  expect(rows(success)).toEqual(["tool-group:a"]);
  expect(rows(success, false)).toEqual(["a", "b"]);
  expect(rows([...success, call("c", "error"), call("d", "running")])).toEqual([
    "tool-group:a",
    "c",
    "d",
  ]);
  expect(rows([call("a", "success")])).toEqual(["a"]);
});
