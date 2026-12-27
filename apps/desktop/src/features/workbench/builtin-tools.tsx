import type { CustomizableShortcutCommand } from "../../../contracts/shortcuts";
import type { ComponentType, ReactNode } from "react";
import { BUILTIN_TOOL_KINDS, type BuiltinToolKind } from "../../../contracts/workbench";
import type { PiDesktopApi } from "../../../contracts/ipc";
import type { MessageKey } from "../../i18n";
import { BrowserPanel } from "./browser-panel";
import { DrawioPanel } from "./drawio-panel";
import { MailPanel } from "./mail-panel";
import { OfficePanel } from "./office-panel";
import {
  BrowserPreviewIcon,
  DiagramIcon,
  DiffIcon,
  FileIcon,
  MailIcon,
  OfficeDocumentIcon,
  TerminalIcon,
} from "../../ui/icons";

interface BuiltinToolDefinition {
  /** English name, for surfaces that do not read the catalogs yet. */
  readonly label: string;
  readonly labelKey: MessageKey;
  /** Shown in the tool chooser. */
  readonly descriptionKey: MessageKey;
  readonly Icon: ComponentType;
  /** The command whose shortcut toggles the tool, when it has one. */
  readonly shortcutCommand?: CustomizableShortcutCommand;
}

/** Presentation for every built-in tool; a missing kind fails the build. */
export const BUILTIN_TOOLS = {
  files: {
    label: "Files",
    labelKey: "workbench.tools.files.label",
    descriptionKey: "workbench.tools.files.description",
    Icon: FileIcon,
  },
  changes: {
    label: "Review",
    labelKey: "workbench.review.title",
    descriptionKey: "workbench.tools.changes.description",
    Icon: DiffIcon,
    shortcutCommand: "toggle-review",
  },
  terminal: {
    label: "Terminal",
    labelKey: "workbench.tools.terminal.label",
    descriptionKey: "workbench.tools.terminal.description",
    Icon: TerminalIcon,
    shortcutCommand: "toggle-terminal",
  },
  browser: {
    label: "Browser",
    labelKey: "workbench.tools.browser.label",
    descriptionKey: "workbench.tools.browser.description",
    Icon: BrowserPreviewIcon,
  },
  drawio: {
    label: "Diagram",
    labelKey: "workbench.tools.drawio.label",
    descriptionKey: "workbench.tools.drawio.description",
    Icon: DiagramIcon,
  },
  office: {
    label: "Document",
    labelKey: "workbench.tools.office.label",
    descriptionKey: "workbench.tools.office.description",
    Icon: OfficeDocumentIcon,
  },
  mail: {
    label: "Mail",
    labelKey: "workbench.tools.mail.label",
    descriptionKey: "workbench.tools.mail.description",
    Icon: MailIcon,
  },
} as const satisfies Record<BuiltinToolKind, BuiltinToolDefinition>;

/** Chooser order follows the contract's kind list. */
export const BUILTIN_TOOL_ENTRIES = BUILTIN_TOOL_KINDS.map(
  (kind): BuiltinToolDefinition & { readonly kind: BuiltinToolKind } => ({
    kind,
    ...BUILTIN_TOOLS[kind],
  }),
);

/** The composition root supplies one panel per built-in tool; rendered only while selected. */
type BuiltinToolPanels = Record<BuiltinToolKind, () => ReactNode>;

/** Requires a panel for every built-in kind, so a new tool cannot silently render nothing. */
export function renderBuiltinToolPanel(
  kind: BuiltinToolKind,
  panels: BuiltinToolPanels,
): ReactNode {
  return panels[kind]();
}

/** The tools whose panel needs only the desktop API. */
export function apiToolPanels(
  api: PiDesktopApi | undefined,
): Pick<BuiltinToolPanels, "browser" | "drawio" | "mail" | "office"> {
  return {
    browser: () => <BrowserPanel api={api} />,
    drawio: () => <DrawioPanel api={api} />,
    mail: () => <MailPanel api={api} />,
    office: () => <OfficePanel api={api} />,
  };
}
