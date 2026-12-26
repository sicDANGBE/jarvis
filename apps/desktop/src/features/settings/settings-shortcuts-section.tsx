import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  checkChord,
  chordKeys,
  DEFAULT_SHORTCUTS,
  effectiveShortcuts,
  formatChord,
  type CustomizableShortcutCommand,
  type ShortcutBindings,
} from "../../../contracts/shortcuts";
import { useTranslation, type MessageKey } from "../../i18n";
import { SettingsGroup, SettingsRow } from "./settings-utils";

/**
 * "Mod" is Cmd on macOS and Ctrl elsewhere; "Ctrl" is Control on every platform.
 * "TabMod" is Control on macOS and Alt elsewhere, the side panel tab modifier.
 */
type KeyModifier = "Ctrl" | "Alt" | "Shift" | "Mod";
type Modifier = KeyModifier | "TabMod";

/** A shortcut the user may change (issue #85), or a fixed one. */
type Shortcut =
  | { readonly titleKey: MessageKey; readonly command: CustomizableShortcutCommand }
  | {
      readonly titleKey: MessageKey;
      readonly modifiers: readonly Modifier[];
      readonly key: string;
    };

interface ShortcutGroup {
  readonly titleKey: MessageKey;
  readonly shortcuts: readonly Shortcut[];
}

// Customizable commands follow contracts/shortcuts.ts; the fixed ones mirror the keys the renderer
// handles itself (find, thread switcher, composer, terminal tabs).
const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    titleKey: "settings.shortcuts.groupApp",
    shortcuts: [
      { titleKey: "settings.shortcuts.commandPalette", command: "open-command-palette" },
      { titleKey: "settings.shortcuts.goToFile", command: "open-file-palette" },
      { titleKey: "settings.shortcuts.threadHistory", command: "open-thread-history" },
      { titleKey: "settings.shortcuts.openSettings", command: "open-settings" },
      { titleKey: "settings.shortcuts.toggleSidebar", command: "toggle-sidebar" },
      { titleKey: "settings.shortcuts.toggleSidePanel", command: "toggle-side-panel" },
      { titleKey: "settings.shortcuts.newWindow", modifiers: ["Mod", "Shift"], key: "N" },
    ],
  },
  {
    titleKey: "settings.shortcuts.groupThreads",
    shortcuts: [
      { titleKey: "settings.shortcuts.newThread", command: "open-new-thread" },
      { titleKey: "settings.shortcuts.renameThread", command: "rename-thread" },
      { titleKey: "settings.shortcuts.archiveThread", command: "archive-thread" },
      { titleKey: "settings.shortcuts.switchRecent", modifiers: ["Mod"], key: "1–9" },
      { titleKey: "settings.shortcuts.cycleThreads", modifiers: ["Ctrl"], key: "Tab" },
      { titleKey: "settings.shortcuts.findInThread", modifiers: ["Mod"], key: "F" },
    ],
  },
  {
    titleKey: "settings.shortcuts.groupComposer",
    shortcuts: [
      { titleKey: "settings.shortcuts.send", modifiers: [], key: "Enter" },
      { titleKey: "settings.shortcuts.steer", modifiers: ["Mod"], key: "Enter" },
      { titleKey: "settings.shortcuts.newLine", modifiers: ["Shift"], key: "Enter" },
    ],
  },
  {
    titleKey: "settings.shortcuts.groupWorkbench",
    shortcuts: [
      { titleKey: "settings.shortcuts.toggleTerminal", command: "toggle-terminal" },
      { titleKey: "settings.shortcuts.newTerminalTab", command: "new-side-panel-tab" },
      { titleKey: "settings.shortcuts.toggleReview", command: "toggle-review" },
      { titleKey: "settings.shortcuts.switchSidePanelTab", modifiers: ["TabMod"], key: "1–9" },
      { titleKey: "settings.shortcuts.closeWorkbenchTab", modifiers: ["Mod"], key: "W" },
    ],
  },
];

// Apple's modifier order is ⌃⌥⇧⌘, matching the menu bar and the command palette hints.
const MAC_MODIFIERS: readonly (readonly [KeyModifier, string])[] = [
  ["Ctrl", "⌃"],
  ["Alt", "⌥"],
  ["Shift", "⇧"],
  ["Mod", "⌘"],
];

function fixedKeys(
  platform: NodeJS.Platform,
  modifiers: readonly Modifier[],
  key: string,
): readonly string[] {
  const held = modifiers.map((modifier): KeyModifier =>
    modifier === "TabMod" ? (platform === "darwin" ? "Ctrl" : "Alt") : modifier,
  );
  if (platform === "darwin") {
    const symbols = MAC_MODIFIERS.filter(([modifier]) => held.includes(modifier)).map(
      ([, symbol]) => symbol,
    );
    return [...symbols, key === "Enter" ? "↩" : key];
  }
  const names = (["Ctrl", "Alt", "Shift"] as const).filter(
    (modifier) => held.includes(modifier) || (modifier === "Ctrl" && held.includes("Mod")),
  );
  return [...names, key];
}

const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph", "CapsLock"]);

function Keys({ keys }: { readonly keys: readonly string[] }) {
  return (
    <span className="settings-keys">
      {keys.map((key) => (
        <kbd key={key}>{key}</kbd>
      ))}
    </span>
  );
}

export function SettingsShortcutsSection({
  platform,
  shortcuts,
  onSetShortcuts,
}: {
  readonly platform: NodeJS.Platform;
  readonly shortcuts: ShortcutBindings;
  readonly onSetShortcuts: (shortcuts: ShortcutBindings) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [recording, setRecording] = useState<CustomizableShortcutCommand | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const recordRef = useRef<HTMLButtonElement | null>(null);
  const effective = effectiveShortcuts(shortcuts);

  // While recording, main lets every chord reach this page instead of running its command.
  useEffect(() => {
    if (!recording) return;
    const capture = (active: boolean): void => {
      window.piApp?.setShortcutCapture?.(active).catch((error: unknown) => {
        console.error("[renderer] setShortcutCapture failed", error);
      });
    };
    capture(true);
    recordRef.current?.focus();
    return () => capture(false);
  }, [recording]);

  const titleOf = (command: CustomizableShortcutCommand): string => {
    for (const group of SHORTCUT_GROUPS) {
      for (const shortcut of group.shortcuts) {
        if ("command" in shortcut && shortcut.command === command) return t(shortcut.titleKey);
      }
    }
    return command;
  };

  const save = (next: ShortcutBindings, text: string) => {
    onSetShortcuts(next).then(
      () => setMessage({ text, error: false }),
      (error: unknown) =>
        setMessage({ text: error instanceof Error ? error.message : String(error), error: true }),
    );
  };

  const change = (command: CustomizableShortcutCommand, chord: string | null | undefined) => {
    const next: Partial<Record<CustomizableShortcutCommand, string | null>> = { ...shortcuts };
    if (chord === undefined || chord === DEFAULT_SHORTCUTS[command][0]) delete next[command];
    else next[command] = chord;
    const title = titleOf(command);
    save(
      next,
      chord === null
        ? t("settings.shortcuts.removed", { title })
        : chord === undefined
          ? t("settings.shortcuts.restored", { title })
          : t("settings.shortcuts.changed", { title }),
    );
  };

  const record = (
    command: CustomizableShortcutCommand,
    event: KeyboardEvent<HTMLButtonElement>,
  ) => {
    // Nothing else acts on this key: not the app's own shortcuts, not the composer.
    event.preventDefault();
    event.stopPropagation();
    if (MODIFIER_KEYS.has(event.key)) return;
    if (event.key === "Escape") {
      setRecording(null);
      setMessage(null);
      return;
    }
    if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      setRecording(null);
      return;
    }
    const chord = formatChord({
      mod: platform === "darwin" ? event.metaKey : event.ctrlKey,
      alt: event.altKey,
      shift: event.shiftKey,
      code: event.code,
    });
    const rejected = checkChord(command, chord, shortcuts);
    if (rejected) {
      setMessage({
        text:
          rejected.reason === "taken" && rejected.other
            ? t("settings.shortcuts.taken", { title: titleOf(rejected.other) })
            : rejected.reason === "needsModifier"
              ? t("settings.shortcuts.needsModifier", {
                  modifier: platform === "darwin" ? "⌘" : "Ctrl",
                })
              : rejected.reason === "reserved"
                ? t("settings.shortcuts.reserved")
                : t("settings.shortcuts.invalid"),
        error: true,
      });
      return;
    }
    setRecording(null);
    change(command, chord);
  };

  const customized = Object.keys(shortcuts).length > 0;

  return (
    <>
      <SettingsGroup>
        <SettingsRow
          title={t("settings.shortcuts.customizeTitle")}
          description={t("settings.shortcuts.customizeDescription")}
        >
          {customized ? (
            <button
              className="button"
              data-testid="shortcuts-reset-all"
              onClick={() => save({}, t("settings.shortcuts.allRestored"))}
              type="button"
            >
              {t("settings.shortcuts.resetAll")}
            </button>
          ) : null}
        </SettingsRow>
      </SettingsGroup>
      <p
        className={message?.error ? "settings-shortcuts__error" : "settings-shortcuts__status"}
        data-testid="shortcuts-message"
        role={message?.error ? "alert" : "status"}
      >
        {message?.text ?? ""}
      </p>
      {SHORTCUT_GROUPS.map((group) => (
        <SettingsGroup key={group.titleKey} title={t(group.titleKey)}>
          {group.shortcuts.map((shortcut) => {
            const title = t(shortcut.titleKey);
            if (!("command" in shortcut)) {
              return (
                <SettingsRow key={shortcut.titleKey} title={title}>
                  <Keys keys={fixedKeys(platform, shortcut.modifiers, shortcut.key)} />
                </SettingsRow>
              );
            }
            const { command } = shortcut;
            const chord = effective[command][0];
            const isRecording = recording === command;
            return (
              <SettingsRow key={command} title={title}>
                <span className="settings-shortcut" data-testid={`shortcut-${command}`}>
                  {isRecording ? (
                    <button
                      aria-label={t("settings.shortcuts.recordingLabel", { title })}
                      className="settings-shortcut__record"
                      data-testid={`shortcut-record-${command}`}
                      onBlur={() => setRecording(null)}
                      onKeyDown={(event) => record(command, event)}
                      ref={recordRef}
                      type="button"
                    >
                      {t("settings.shortcuts.recording")}
                    </button>
                  ) : chord ? (
                    <Keys keys={chordKeys(platform, chord)} />
                  ) : (
                    <span className="settings-shortcut__none">{t("settings.shortcuts.none")}</span>
                  )}
                  {isRecording ? null : (
                    <button
                      aria-label={t("settings.shortcuts.changeLabel", { title })}
                      className="button"
                      data-testid={`shortcut-change-${command}`}
                      onClick={() => {
                        setMessage(null);
                        setRecording(command);
                      }}
                      type="button"
                    >
                      {t("settings.shortcuts.change")}
                    </button>
                  )}
                  {!isRecording && chord ? (
                    <button
                      aria-label={t("settings.shortcuts.removeLabel", { title })}
                      className="button button--ghost"
                      onClick={() => change(command, null)}
                      type="button"
                    >
                      {t("settings.shortcuts.remove")}
                    </button>
                  ) : null}
                  {!isRecording && shortcuts[command] !== undefined ? (
                    <button
                      aria-label={t("settings.shortcuts.restoreLabel", { title })}
                      className="button button--ghost"
                      data-testid={`shortcut-restore-${command}`}
                      onClick={() => change(command, undefined)}
                      type="button"
                    >
                      {t("settings.shortcuts.restore")}
                    </button>
                  ) : null}
                </span>
              </SettingsRow>
            );
          })}
        </SettingsGroup>
      ))}
    </>
  );
}
