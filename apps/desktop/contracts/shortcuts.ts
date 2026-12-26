/*
 * Keyboard shortcuts the user may change (issue #85). Pure data, shared by main and renderer.
 *
 * A chord is written "Mod+Alt+Shift+KeyK": "Mod" is Cmd on macOS and Ctrl elsewhere, the key is
 * a KeyboardEvent `code`, so a binding follows the physical key whatever the keyboard layout.
 * Only the user's changes are stored; every other command keeps its default.
 */

export const customizableShortcutCommands = [
  "open-command-palette",
  "open-file-palette",
  "open-thread-history",
  "open-settings",
  "toggle-sidebar",
  "toggle-side-panel",
  "open-new-thread",
  "rename-thread",
  "archive-thread",
  "toggle-terminal",
  "new-side-panel-tab",
  "toggle-review",
] as const;

export type CustomizableShortcutCommand = (typeof customizableShortcutCommands)[number];

/** The user's changes: a chord per command, or null when the user removed the shortcut. */
export type ShortcutBindings = Readonly<
  Partial<Record<CustomizableShortcutCommand, string | null>>
>;

export interface ShortcutChord {
  readonly mod: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly code: string;
}

/** The first chord is the one shown; the others are older aliases kept for muscle memory. */
export const DEFAULT_SHORTCUTS: Readonly<Record<CustomizableShortcutCommand, readonly string[]>> = {
  "open-command-palette": ["Mod+KeyK"],
  "open-file-palette": ["Mod+KeyP"],
  // Drafts and closed threads (issue #86). macOS keeps Cmd+H to hide the app.
  "open-thread-history": ["Mod+KeyH"],
  "open-settings": ["Mod+Comma"],
  "toggle-sidebar": ["Mod+KeyB"],
  "toggle-side-panel": ["Mod+Alt+KeyB"],
  "open-new-thread": ["Mod+KeyN", "Mod+Shift+KeyO"],
  "rename-thread": ["Mod+Shift+KeyR"],
  "archive-thread": ["Mod+Shift+KeyA"],
  "toggle-terminal": ["Mod+KeyJ"],
  "new-side-panel-tab": ["Mod+KeyT"],
  "toggle-review": ["Mod+KeyR"],
};

/**
 * Chords that stay with fixed actions (find, new window, close, recent threads, text editing):
 * a custom shortcut may not take them.
 */
const RESERVED_CHORDS: readonly string[] = [
  "Mod+KeyF",
  "Mod+KeyW",
  "Mod+Shift+KeyN",
  "Mod+KeyA",
  "Mod+KeyC",
  "Mod+KeyV",
  "Mod+KeyX",
  "Mod+KeyZ",
  "Mod+Shift+KeyZ",
  "Mod+KeyY",
  "Mod+KeyQ",
  ...Array.from({ length: 9 }, (_, index) => `Mod+Digit${index + 1}`),
];

const KEY_CODE =
  /^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-2])|Comma|Period|Slash|Semicolon|Quote|BracketLeft|BracketRight|Backslash|Minus|Equal|Backquote|Space|Enter|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right))$/;

export function isCustomizableShortcutCommand(
  value: unknown,
): value is CustomizableShortcutCommand {
  return (
    typeof value === "string" && (customizableShortcutCommands as readonly string[]).includes(value)
  );
}

export function parseChord(value: string): ShortcutChord | undefined {
  const parts = value.split("+");
  const code = parts.pop();
  if (!code || !KEY_CODE.test(code)) return undefined;
  const modifiers = new Set(parts);
  if (modifiers.size !== parts.length) return undefined;
  if (parts.some((part) => part !== "Mod" && part !== "Alt" && part !== "Shift")) return undefined;
  return {
    mod: modifiers.has("Mod"),
    alt: modifiers.has("Alt"),
    shift: modifiers.has("Shift"),
    code,
  };
}

export function formatChord(chord: ShortcutChord): string {
  return [chord.mod && "Mod", chord.alt && "Alt", chord.shift && "Shift", chord.code]
    .filter(Boolean)
    .join("+");
}

/** The code a keydown stands for, from `code` when the platform gives it, else from `key`. */
export function eventCode(key: string, code: string | undefined): string | undefined {
  if (code && code !== "Unidentified") return code;
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return `Digit${key}`;
  if (key === ",") return "Comma";
  if (key === ".") return "Period";
  return undefined;
}

/** The chords bound to each command once the user's changes are applied. */
export function effectiveShortcuts(
  bindings: ShortcutBindings | undefined,
): Record<CustomizableShortcutCommand, readonly string[]> {
  const result = { ...DEFAULT_SHORTCUTS } as Record<CustomizableShortcutCommand, readonly string[]>;
  for (const command of customizableShortcutCommands) {
    const custom = bindings?.[command];
    if (custom === null) result[command] = [];
    else if (custom !== undefined) result[command] = [custom];
  }
  // A chord the user gave to another command leaves the default alias of this one.
  const taken = new Set(
    customizableShortcutCommands.flatMap((command) =>
      bindings?.[command] ? [bindings[command] as string] : [],
    ),
  );
  for (const command of customizableShortcutCommands) {
    if (bindings?.[command] !== undefined) continue;
    result[command] = result[command].filter((chord) => !taken.has(chord));
  }
  return result;
}

export interface ShortcutKeyInput {
  /** The platform shortcut modifier (Cmd on macOS, Ctrl elsewhere) is held. */
  readonly modifier: boolean;
  readonly alt?: boolean;
  readonly shift: boolean;
  readonly key: string;
  readonly code?: string;
}

export function commandForChord(
  input: ShortcutKeyInput,
  bindings: ShortcutBindings | undefined,
): CustomizableShortcutCommand | undefined {
  const code = eventCode(input.key, input.code);
  if (!code) return undefined;
  const pressed = formatChord({
    mod: input.modifier,
    alt: Boolean(input.alt),
    shift: input.shift,
    code,
  });
  const shortcuts = effectiveShortcuts(bindings);
  return customizableShortcutCommands.find((command) => shortcuts[command].includes(pressed));
}

export type ChordRejection = "invalid" | "needsModifier" | "reserved" | "taken";

/**
 * Why a chord cannot be given to a command, or undefined when it can. `taken` names a chord
 * already shown for another command.
 */
export function checkChord(
  command: CustomizableShortcutCommand,
  chord: string,
  bindings: ShortcutBindings | undefined,
): { readonly reason: ChordRejection; readonly other?: CustomizableShortcutCommand } | undefined {
  const parsed = parseChord(chord);
  if (!parsed) return { reason: "invalid" };
  // Without Cmd (macOS) or Ctrl the key would type into the composer instead.
  if (!parsed.mod) return { reason: "needsModifier" };
  if (RESERVED_CHORDS.includes(formatChord(parsed))) return { reason: "reserved" };
  const shortcuts = effectiveShortcuts(bindings);
  const other = customizableShortcutCommands.find(
    (candidate) => candidate !== command && shortcuts[candidate][0] === chord,
  );
  return other ? { reason: "taken", other } : undefined;
}

/** Drops unknown commands and invalid chords; anything else keeps its default. */
export function toShortcutBindings(value: unknown): ShortcutBindings {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const result: Partial<Record<CustomizableShortcutCommand, string | null>> = {};
  for (const [command, chord] of Object.entries(value as Record<string, unknown>)) {
    if (!isCustomizableShortcutCommand(command)) continue;
    if (chord === null) result[command] = null;
    else if (typeof chord === "string" && parseChord(chord)) {
      const normalized = formatChord(parseChord(chord)!);
      if (checkChord(command, normalized, {})?.reason === "reserved") continue;
      result[command] = normalized;
    }
  }
  return result;
}

/** An Electron menu accelerator for a chord, e.g. "CommandOrControl+Shift+R". */
export function chordAccelerator(chord: string): string | undefined {
  const parsed = parseChord(chord);
  if (!parsed) return undefined;
  const key = parsed.code
    .replace(/^Key/, "")
    .replace(/^Digit/, "")
    .replace(/^Arrow/, "")
    .replace(/^Comma$/, ",")
    .replace(/^Period$/, ".")
    .replace(/^Slash$/, "/")
    .replace(/^Semicolon$/, ";")
    .replace(/^Quote$/, "'")
    .replace(/^BracketLeft$/, "[")
    .replace(/^BracketRight$/, "]")
    .replace(/^Backslash$/, "\\")
    .replace(/^Minus$/, "-")
    .replace(/^Equal$/, "=")
    .replace(/^Backquote$/, "`")
    .replace(/^Enter$/, "Return");
  return [parsed.mod && "CommandOrControl", parsed.alt && "Alt", parsed.shift && "Shift", key]
    .filter(Boolean)
    .join("+");
}

const KEY_LABELS: Readonly<Record<string, string>> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

function keyLabel(code: string): string {
  return KEY_LABELS[code] ?? code.replace(/^Key/, "").replace(/^Digit/, "");
}

/** The keys of a chord as the platform writes them: ⌥⇧⌘K on macOS, Ctrl+Alt+Shift+K elsewhere. */
export function chordKeys(platform: NodeJS.Platform, chord: string): readonly string[] {
  const parsed = parseChord(chord);
  if (!parsed) return [];
  const key = keyLabel(parsed.code);
  if (platform === "darwin") {
    return [parsed.alt && "⌥", parsed.shift && "⇧", parsed.mod && "⌘", key].filter(
      (part): part is string => Boolean(part),
    );
  }
  return [parsed.mod && "Ctrl", parsed.alt && "Alt", parsed.shift && "Shift", key].filter(
    (part): part is string => Boolean(part),
  );
}

export function chordLabel(platform: NodeJS.Platform, chord: string): string {
  return chordKeys(platform, chord).join(platform === "darwin" ? "" : "+");
}

/** The chord in the `aria-keyshortcuts` form, e.g. "Control+Shift+R". */
export function chordAriaKeys(platform: NodeJS.Platform, chord: string): string | undefined {
  const parsed = parseChord(chord);
  if (!parsed) return undefined;
  return [
    parsed.mod && (platform === "darwin" ? "Meta" : "Control"),
    parsed.alt && "Alt",
    parsed.shift && "Shift",
    keyLabel(parsed.code),
  ]
    .filter(Boolean)
    .join("+");
}
