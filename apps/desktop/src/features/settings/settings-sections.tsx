import type { ReactNode } from "react";
import { translate, type MessageKey, type Translate } from "../../i18n";
import {
  BellIcon,
  ClockIcon,
  ExtensionIcon,
  GlobeIcon,
  KeyboardIcon,
  MicIcon,
  ScanTextIcon,
  LockIcon,
  MailIcon,
  ModelIcon,
  PackageIcon,
  PlugIcon,
  RefreshIcon,
  SettingsIcon,
  SkillIcon,
  SlidersIcon,
  SparkIcon,
  SunIcon,
  TerminalIcon,
} from "../../ui/icons";

export interface SettingsSectionDefinition {
  readonly id: string;
  readonly titleKey: MessageKey;
  readonly groupKey: MessageKey;
  readonly icon: ReactNode;
  /** Words people search for that are not in the title, such as the page's row titles. */
  readonly keywords: readonly string[];
  /** Copy under the page title; `{workspace}` is the selected workspace's name. */
  readonly descriptionKey: MessageKey;
  /** Pages that read or write one workspace's runtime. */
  readonly needsWorkspace: boolean;
}

/**
 * Nav order: grouped the way Codex groups its settings, one entry per page. Entries
 * hold message keys rather than copy, so the table stays static and typed while the
 * page renders in the chosen language.
 */
export const SETTINGS_SECTIONS = [
  {
    id: "general",
    titleKey: "settings.nav.general",
    groupKey: "settings.group.app",
    icon: <SettingsIcon />,
    keywords: ["model settings scope", "per repo", "skill slash commands", "terminal", "shell"],
    descriptionKey: "settings.section.general.description",
    needsWorkspace: false,
  },
  {
    id: "appearance",
    titleKey: "settings.nav.appearance",
    groupKey: "settings.group.app",
    icon: <SunIcon />,
    keywords: ["theme", "light", "dark", "system", "preset", "colors", "transparency", "language"],
    descriptionKey: "settings.section.appearance.description",
    needsWorkspace: false,
  },
  {
    id: "notifications",
    titleKey: "settings.nav.notifications",
    groupKey: "settings.group.app",
    icon: <BellIcon />,
    keywords: ["alerts", "background", "completion", "failures", "approval", "macos"],
    descriptionKey: "settings.section.notifications.description",
    needsWorkspace: false,
  },
  {
    id: "application",
    titleKey: "settings.nav.application",
    groupKey: "settings.group.app",
    icon: <SlidersIcon />,
    keywords: [
      "configuration",
      "harness",
      "internet",
      "network",
      "réseau",
      "traces",
      "agency",
      "agence",
      "jarvis-config.json",
    ],
    descriptionKey: "settings.section.application.description",
    needsWorkspace: false,
  },
  {
    id: "network",
    titleKey: "settings.nav.network",
    groupKey: "settings.group.app",
    icon: <GlobeIcon />,
    keywords: ["internet", "network", "réseau", "proxy", "hosts", "sites", "intranet"],
    descriptionKey: "settings.section.network.description",
    needsWorkspace: false,
  },
  {
    id: "voice",
    titleKey: "settings.nav.voice",
    groupKey: "settings.group.app",
    icon: <MicIcon />,
    keywords: ["voix", "voice", "dictée", "dictation", "micro", "whisper", "voxtral", "vllm"],
    descriptionKey: "settings.section.voice.description",
    needsWorkspace: false,
  },
  {
    id: "ocr",
    titleKey: "settings.nav.ocr",
    groupKey: "settings.group.app",
    icon: <ScanTextIcon />,
    keywords: ["ocr", "texte", "text", "scan", "numérisé", "image", "pdf", "reconnaissance"],
    descriptionKey: "settings.section.ocr.description",
    needsWorkspace: false,
  },
  {
    id: "mail",
    titleKey: "settings.nav.mail",
    groupKey: "settings.group.app",
    icon: <MailIcon />,
    keywords: ["mail", "messagerie", "imap", "smtp", "caldav", "agenda", "calendar", "thunderbird"],
    descriptionKey: "settings.section.mail.description",
    needsWorkspace: false,
  },
  {
    id: "ssh",
    titleKey: "settings.nav.ssh",
    groupKey: "settings.group.app",
    icon: <TerminalIcon />,
    keywords: ["ssh", "config", "hosts", "hôtes", "serveur", "server", "keys", "clés", "proxyjump"],
    descriptionKey: "settings.section.ssh.description",
    needsWorkspace: false,
  },
  {
    id: "vault",
    titleKey: "settings.nav.vault",
    groupKey: "settings.group.app",
    icon: <LockIcon />,
    keywords: ["secrets", "passwords", "keys", "keychain", "coffre", "mot de passe", "trousseau"],
    descriptionKey: "settings.section.vault.description",
    needsWorkspace: false,
  },
  {
    id: "activity",
    titleKey: "settings.nav.activity",
    groupKey: "settings.group.app",
    icon: <ClockIcon />,
    keywords: ["audit", "journal", "activité", "history", "historique", "log", "export"],
    descriptionKey: "settings.section.activity.description",
    needsWorkspace: false,
  },
  {
    id: "shortcuts",
    titleKey: "settings.nav.shortcuts",
    groupKey: "settings.group.app",
    icon: <KeyboardIcon />,
    keywords: ["keys", "hotkeys", "keybindings"],
    descriptionKey: "settings.section.shortcuts.description",
    needsWorkspace: false,
  },
  {
    id: "providers",
    titleKey: "settings.nav.providers",
    groupKey: "settings.group.agent",
    icon: <PlugIcon />,
    keywords: ["login", "logout", "oauth", "api key", "auth", "custom endpoint"],
    descriptionKey: "settings.section.providers.description",
    needsWorkspace: true,
  },
  {
    id: "models",
    titleKey: "settings.nav.models",
    groupKey: "settings.group.agent",
    icon: <ModelIcon />,
    keywords: ["default model", "reasoning", "thinking", "enabled models"],
    descriptionKey: "settings.section.models.description",
    needsWorkspace: true,
  },
  {
    id: "mcp",
    titleKey: "settings.nav.mcp",
    groupKey: "settings.group.agent",
    icon: <ExtensionIcon />,
    keywords: ["mcp", "mcp.json", "model context protocol", "servers", "code mode", "codemode"],
    descriptionKey: "settings.section.mcp.description",
    needsWorkspace: true,
  },
  {
    id: "assistants",
    titleKey: "settings.nav.assistants",
    groupKey: "settings.group.customize",
    icon: <SparkIcon />,
    keywords: ["assistants", "agents", "atelier", "workshop", "interview", "trials", "versions"],
    descriptionKey: "settings.section.assistants.description",
    needsWorkspace: false,
  },
  {
    id: "missions",
    titleKey: "settings.nav.missions",
    groupKey: "settings.group.customize",
    icon: <RefreshIcon />,
    keywords: ["missions", "tasks", "schedule", "watch", "folder", "reports", "dashboard"],
    descriptionKey: "settings.section.missions.description",
    needsWorkspace: false,
  },
  {
    id: "packages",
    titleKey: "settings.nav.packages",
    groupKey: "settings.group.customize",
    icon: <PackageIcon />,
    keywords: ["packages", "plugins", "modules", "terminal", "git", "browser", "draw.io", "ssh"],
    descriptionKey: "settings.section.packages.description",
    needsWorkspace: false,
  },
] as const satisfies readonly SettingsSectionDefinition[];

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["id"];

/** Pages reserved for administrators (issue #32): the main process refuses their actions too. */
export const ADMIN_SECTION_IDS: ReadonlySet<string> = new Set([
  "activity",
  "providers",
  "mcp",
  "packages",
]);

/** Skills and extensions live in the settings nav but are their own app views. */
export const CUSTOMIZE_SECTION_ID = "customize";

/** The settings nav in one language: every section, then Skills and extensions. */
export function settingsNavItems(t: Translate) {
  return [
    ...SETTINGS_SECTIONS.map((section) => ({
      id: section.id,
      title: t(section.titleKey),
      group: t(section.groupKey),
      icon: section.icon,
      keywords: section.keywords,
    })),
    {
      id: CUSTOMIZE_SECTION_ID,
      title: t("settings.nav.customize"),
      group: t("settings.group.customize"),
      icon: <SkillIcon />,
      keywords: ["skills", "extensions", "plugins", "slash commands", "tools"],
    },
  ];
}

export function settingsSectionDefinition(section: SettingsSection): SettingsSectionDefinition {
  return SETTINGS_SECTIONS.find((definition) => definition.id === section) ?? SETTINGS_SECTIONS[0];
}

/** English unless a locale is passed; the command palette builds labels outside React. */
export function sectionTitle(section: SettingsSection, t: Translate = translate): string {
  return t(settingsSectionDefinition(section).titleKey);
}
