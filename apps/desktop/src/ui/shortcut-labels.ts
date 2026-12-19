import {
  chordAriaKeys,
  chordLabel,
  effectiveShortcuts,
  type CustomizableShortcutCommand,
  type ShortcutBindings,
} from "../../contracts/shortcuts";

/*
 * The user's shortcuts as menus and hints show them (issue #85). App sets them from each state
 * snapshot before rendering, so every hint follows a change made in Settings › Shortcuts.
 */
let current: ShortcutBindings = {};

export function setCurrentShortcuts(bindings: ShortcutBindings | undefined): void {
  current = bindings ?? {};
}

export function currentShortcuts(): ShortcutBindings {
  return current;
}

/** The label of a command's shortcut, or undefined when the user removed it. */
export function shortcutLabel(
  platform: NodeJS.Platform,
  command: CustomizableShortcutCommand,
): string | undefined {
  const chord = effectiveShortcuts(current)[command][0];
  return chord ? chordLabel(platform, chord) : undefined;
}

export function shortcutAriaKeys(
  platform: NodeJS.Platform,
  command: CustomizableShortcutCommand,
): string | undefined {
  const chord = effectiveShortcuts(current)[command][0];
  return chord ? chordAriaKeys(platform, chord) : undefined;
}
