import { expect, test } from "@playwright/test";
import { desktopCommands, getDesktopCommandFromShortcut } from "../../contracts/ipc";
import {
  checkChord,
  chordAccelerator,
  chordLabel,
  effectiveShortcuts,
  toShortcutBindings,
} from "../../contracts/shortcuts";

const press = (key: string, code: string, modifiers: { shift?: boolean; alt?: boolean } = {}) => ({
  modifier: true,
  shift: Boolean(modifiers.shift),
  alt: Boolean(modifiers.alt),
  key,
  code,
});

// Issue #85: shortcuts the user may change.
test("default shortcuts keep their commands, aliases included", () => {
  expect(getDesktopCommandFromShortcut(press("k", "KeyK"))).toBe(
    desktopCommands.openCommandPalette,
  );
  expect(getDesktopCommandFromShortcut(press("b", "KeyB", { alt: true }))).toBe(
    desktopCommands.toggleSidePanel,
  );
  expect(getDesktopCommandFromShortcut(press("O", "KeyO", { shift: true }))).toBe(
    desktopCommands.openNewThread,
  );
  expect(getDesktopCommandFromShortcut(press(",", "Comma"))).toBe(desktopCommands.openSettings);
  expect(getDesktopCommandFromShortcut(press("3", "Digit3"))).toBe(
    desktopCommands.selectRecentThread3,
  );
  expect(getDesktopCommandFromShortcut({ ...press("k", "KeyK"), modifier: false })).toBe(undefined);
});

test("a changed shortcut moves its command, and the old keys do nothing", () => {
  const bindings = { "open-command-palette": "Mod+Shift+KeyK" } as const;
  expect(getDesktopCommandFromShortcut(press("K", "KeyK", { shift: true }), bindings)).toBe(
    desktopCommands.openCommandPalette,
  );
  expect(getDesktopCommandFromShortcut(press("k", "KeyK"), bindings)).toBe(undefined);
});

test("a removed shortcut does nothing; a chord taken from an alias leaves it", () => {
  expect(
    getDesktopCommandFromShortcut(press("j", "KeyJ"), { "toggle-terminal": null }),
  ).toBeUndefined();
  const bindings = { "toggle-review": "Mod+Shift+KeyO" } as const;
  expect(effectiveShortcuts(bindings)["open-new-thread"]).toEqual(["Mod+KeyN"]);
  expect(getDesktopCommandFromShortcut(press("O", "KeyO", { shift: true }), bindings)).toBe(
    desktopCommands.toggleReview,
  );
});

test("a chord without Ctrl/⌘, reserved, or shown for another command is refused", () => {
  expect(checkChord("open-command-palette", "Shift+KeyK", {})?.reason).toBe("needsModifier");
  expect(checkChord("open-command-palette", "Alt+KeyK", {})?.reason).toBe("needsModifier");
  expect(checkChord("open-command-palette", "Mod+KeyC", {})?.reason).toBe("reserved");
  expect(checkChord("open-command-palette", "Mod+Digit4", {})?.reason).toBe("reserved");
  expect(checkChord("open-command-palette", "Mod+KeyB", {})).toEqual({
    reason: "taken",
    other: "toggle-sidebar",
  });
  expect(checkChord("open-command-palette", "Mod+Unknown", {})?.reason).toBe("invalid");
  expect(checkChord("open-command-palette", "Mod+Shift+KeyK", {})).toBeUndefined();
  // The command's own chord is not "taken".
  expect(checkChord("open-command-palette", "Mod+KeyK", {})).toBeUndefined();
});

test("stored shortcuts are validated: unknown commands and bad chords are dropped", () => {
  expect(
    toShortcutBindings({
      "open-command-palette": "Shift+Mod+KeyK",
      "toggle-terminal": null,
      "rename-thread": "Mod+KeyC",
      "open-settings": "nonsense",
      "delete-everything": "Mod+KeyD",
    }),
  ).toEqual({ "open-command-palette": "Mod+Shift+KeyK", "toggle-terminal": null });
  expect(toShortcutBindings(["Mod+KeyK"])).toEqual({});
  expect(toShortcutBindings("x")).toEqual({});
});

test("chords are shown the platform's way and become menu accelerators", () => {
  expect(chordLabel("linux", "Mod+Shift+KeyK")).toBe("Ctrl+Shift+K");
  expect(chordLabel("darwin", "Mod+Alt+KeyB")).toBe("⌥⌘B");
  expect(chordLabel("win32", "Mod+Comma")).toBe("Ctrl+,");
  expect(chordAccelerator("Mod+Shift+KeyN")).toBe("CommandOrControl+Shift+N");
  expect(chordAccelerator("Mod+Comma")).toBe("CommandOrControl+,");
});
