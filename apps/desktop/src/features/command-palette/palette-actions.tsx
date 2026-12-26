import { builtinToolAvailable, currentAppFeatures } from "../../app/app-features";
import type { ReactNode } from "react";
import { formatShortcut } from "../../../contracts/ipc";
import { translate, type Translate } from "../../i18n";
import { shortcutLabel } from "../../ui/shortcut-labels";
import type { BuiltinToolKind } from "../../../contracts/workbench";
import type { ThreadAction } from "../threads/thread-actions";
import { BUILTIN_TOOL_ENTRIES } from "../workbench/builtin-tools";
import type { SettingsSection } from "../settings/settings-view";
import { sectionTitle } from "../settings/settings-sections";
import {
  ClockIcon,
  ExtensionIcon,
  FileIcon,
  FolderIcon,
  ModelIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SidebarToggleIcon,
  SidePanelIcon,
  SkillIcon,
} from "../../ui/icons";

export type PaletteMode = "commands" | "files" | "models" | "history";

export interface PaletteAction {
  readonly id: string;
  readonly title: string;
  readonly icon: ReactNode;
  readonly hint?: string;
  /** Actions that open another palette list keep the palette open. */
  readonly keepsOpen?: boolean;
  readonly run: () => void;
}

/** "Settings" itself opens General. */
const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  "appearance",
  "notifications",
  "shortcuts",
  "providers",
  "models",
  "mcp",
];

/** What the app can do right now; an action is listed only when it would work. */
export interface PaletteActionContext {
  readonly platform: NodeJS.Platform;
  readonly hasWorkspace: boolean;
  /** A thread is open in the main pane, with the actions its menus show. */
  readonly thread?: {
    readonly canSwitchModel: boolean;
    readonly actions: readonly ThreadAction[];
  };
  readonly canToggleSidebar: boolean;
  readonly newThread: () => void;
  readonly openFolder: () => void;
  readonly openSettings: (section: SettingsSection) => void;
  readonly openSkills: () => void;
  readonly openExtensions: () => void;
  readonly openScheduledTasks: () => void;
  readonly toggleSidebar: () => void;
  /** Shows the tool in the side panel, or hides the panel when that tool is already showing. */
  readonly toggleTool: (kind: BuiltinToolKind) => void;
  readonly toggleSidePanel: () => void;
  /** Extension views the side panel can open for this thread. */
  readonly extensionViews: readonly {
    readonly id: string;
    readonly title: string;
    readonly open: () => void;
  }[];
  readonly findInThread: () => void;
  readonly openPaletteMode: (mode: PaletteMode) => void;
}

export function buildPaletteActions(
  context: PaletteActionContext,
  t: Translate = translate,
): readonly PaletteAction[] {
  const { platform, thread } = context;
  const actions: PaletteAction[] = [];
  if (context.hasWorkspace) {
    actions.push({
      id: "new-thread",
      title: t("nav.newThread"),
      icon: <PlusIcon />,
      hint: shortcutLabel(platform, "open-new-thread"),
      run: context.newThread,
    });
  }
  actions.push(
    {
      id: "open-folder",
      title: t("commandPalette.action.openFolder"),
      icon: <FolderIcon />,
      run: context.openFolder,
    },
    {
      id: "thread-history",
      title: t("commandPalette.action.threadHistory"),
      icon: <ClockIcon />,
      hint: shortcutLabel(platform, "open-thread-history"),
      keepsOpen: true,
      run: () => context.openPaletteMode("history"),
    },
  );
  if (thread) {
    actions.push(
      {
        id: "go-to-file",
        title: t("commandPalette.action.goToFile"),
        icon: <FileIcon />,
        hint: shortcutLabel(platform, "open-file-palette"),
        keepsOpen: true,
        run: () => context.openPaletteMode("files"),
      },
      {
        id: "find-in-thread",
        title: t("commandPalette.action.findInThread"),
        icon: <SearchIcon />,
        hint: formatShortcut(platform, "F"),
        run: context.findInThread,
      },
    );
    if (thread.canSwitchModel) {
      actions.push({
        id: "switch-model",
        title: t("commandPalette.action.switchModel"),
        icon: <ModelIcon />,
        keepsOpen: true,
        run: () => context.openPaletteMode("models"),
      });
    }
    for (const { kind, label, Icon, shortcutCommand } of BUILTIN_TOOL_ENTRIES.filter((entry) =>
      builtinToolAvailable(entry.kind, currentAppFeatures()),
    )) {
      actions.push({
        id: `toggle-${kind}`,
        title: t("commandPalette.action.toggleTool", { tool: label.toLowerCase() }),
        icon: <Icon />,
        hint: shortcutCommand ? shortcutLabel(platform, shortcutCommand) : undefined,
        run: () => context.toggleTool(kind),
      });
    }
    actions.push({
      id: "toggle-side-panel",
      title: t("commandPalette.action.toggleSidePanel"),
      icon: <SidePanelIcon />,
      hint: shortcutLabel(platform, "toggle-side-panel"),
      run: context.toggleSidePanel,
    });
    for (const view of context.extensionViews) {
      actions.push({
        id: `extension-view:${view.id}`,
        title: t("commandPalette.action.openView", { title: view.title }),
        icon: <ExtensionIcon />,
        run: view.open,
      });
    }
    actions.push(...thread.actions);
  }
  if (context.canToggleSidebar) {
    actions.push({
      id: "toggle-sidebar",
      title: t("threads.sidebar.toggle"),
      icon: <SidebarToggleIcon />,
      hint: shortcutLabel(platform, "toggle-sidebar"),
      run: context.toggleSidebar,
    });
  }
  actions.push({
    id: "scheduled-tasks",
    title: t("commandPalette.action.scheduledTasks"),
    icon: <ClockIcon />,
    run: context.openScheduledTasks,
  });
  if (context.hasWorkspace) {
    actions.push(
      { id: "skills", title: t("nav.skills"), icon: <SkillIcon />, run: context.openSkills },
      {
        id: "extensions",
        title: t("nav.extensions"),
        icon: <ExtensionIcon />,
        run: context.openExtensions,
      },
    );
  }
  actions.push({
    id: "settings",
    title: t("account.settings"),
    icon: <SettingsIcon />,
    hint: shortcutLabel(platform, "open-settings"),
    run: () => context.openSettings("general"),
  });
  for (const section of SETTINGS_SECTIONS) {
    actions.push({
      id: `settings-${section}`,
      title: t("commandPalette.action.settingsSection", { section: sectionTitle(section, t) }),
      icon: <SettingsIcon />,
      run: () => context.openSettings(section),
    });
  }
  return actions;
}
