import type { PackageFolder } from "../packages/package-install-dialog";
import { AssistantsPage } from "../assistants/assistants-page";
import { MissionsPage } from "../missions/missions-page";
import { PackagesPage } from "../packages/packages-page";
import type { AppearanceState } from "../../../contracts/appearance";
import type { ShortcutBindings } from "../../../contracts/shortcuts";
import type { ReactNode } from "react";
import type {
  RuntimeSettingsSnapshot,
  RuntimeSnapshot,
} from "@jarvis/session-driver/runtime-types";
import type {
  ModelSettingsScopeMode,
  NotificationPreferences,
  ThemePresetId,
  WorkspaceRecord,
} from "../../../contracts/desktop-state";
import type {
  CustomProviderConfig,
  DesktopNotificationPermissionStatus,
} from "../../../contracts/ipc";
import { useTranslation } from "../../i18n";
import { SettingsAppearanceSection } from "./settings-appearance-section";
import { SettingsGeneralSection } from "./settings-general-section";
import { type McpSettingsActions, SettingsMcpSection } from "./settings-mcp-section";
import { SettingsModelsSection } from "./settings-models-section";
import { SettingsNotificationsSection } from "./settings-notifications-section";
import { SettingsProvidersSection } from "./settings-providers-section";
import { type SettingsSection, settingsSectionDefinition } from "./settings-sections";
import { SettingsShortcutsSection } from "./settings-shortcuts-section";
import { SettingsNetworkSection } from "./settings-network-section";
import { SettingsOcrSection } from "./settings-ocr-section";
import { SettingsMailSection } from "./settings-mail-section";
import { SettingsVoiceSection } from "./settings-voice-section";
import { SettingsApplicationSection } from "./settings-application-section";
import { SettingsActivitySection } from "./settings-activity-section";
import { SettingsVaultSection } from "./settings-vault-section";
import { SettingsSshSection } from "./settings-ssh-section";

export type { SettingsSection } from "./settings-sections";

interface SettingsViewProps {
  readonly workspace?: WorkspaceRecord;
  readonly runtime?: RuntimeSnapshot;
  readonly section: SettingsSection;
  readonly platform: NodeJS.Platform;
  /** Shown beside the page title, such as the workspace a page edits. */
  readonly headerAccessory?: ReactNode;
  readonly onSelectSection: (section: SettingsSection) => void;
  readonly notificationPreferences: NotificationPreferences;
  readonly notificationPermissionStatus: DesktopNotificationPermissionStatus;
  readonly notificationPermissionPending: boolean;
  readonly modelSettingsScopeMode: ModelSettingsScopeMode;
  readonly integratedTerminalShell: string;
  readonly themeMode: "system" | "light" | "dark";
  readonly themePresetId: ThemePresetId;
  readonly appearance: AppearanceState;
  readonly shortcuts: ShortcutBindings;
  readonly onSetShortcuts: (shortcuts: ShortcutBindings) => Promise<unknown>;
  /** The folders a package can be turned on in. */
  readonly folders: readonly PackageFolder[];
  /** Opens a new thread with `/atelier` ready to send (A3, issue #94). */
  readonly onStartAssistantInterview?: (assistantId?: string) => void;
  /** Settings › Missions: opens a run's thread (A4, issue #95). */
  readonly onOpenThread?: (target: { workspaceId: string; sessionId: string }) => void;
  readonly onSetAppearance: (appearance: AppearanceState) => void;
  readonly enableTransparency: boolean;
  readonly onSetModelSettingsScopeMode: (mode: ModelSettingsScopeMode) => void;
  readonly onSetDefaultModel: (provider: string, modelId: string) => void;
  readonly onSetThinkingLevel: (
    thinkingLevel: RuntimeSettingsSnapshot["defaultThinkingLevel"],
  ) => void;
  readonly onToggleSkillCommands: (enabled: boolean) => void;
  readonly onSetScopedModelPatterns: (patterns: readonly string[]) => void;
  readonly onLoginProvider: (providerId: string) => void;
  readonly onLogoutProvider: (providerId: string) => void;
  readonly onSetProviderApiKey: (providerId: string, apiKey: string) => Promise<string | undefined>;
  readonly onRemoveProviderApiKey: (providerId: string) => Promise<string | undefined>;
  readonly onSaveCustomProvider: (config: CustomProviderConfig) => Promise<string | undefined>;
  readonly onDeleteCustomProvider: (providerId: string) => Promise<string | undefined>;
  readonly onSetNotificationPreferences: (preferences: Partial<NotificationPreferences>) => void;
  readonly onSetIntegratedTerminalShell: (shellPath: string) => void;
  readonly onRequestNotificationPermission: () => void;
  readonly onOpenSystemNotificationSettings: () => void;
  readonly onSetThemeMode: (mode: "system" | "light" | "dark") => void;
  readonly onSetThemePresetId: (presetId: ThemePresetId) => void;
  readonly onSetEnableTransparency: (enabled: boolean) => void;
  readonly mcpActions: McpSettingsActions;
}

export function SettingsView({
  workspace,
  runtime,
  section,
  platform,
  headerAccessory,
  onSelectSection,
  notificationPreferences,
  notificationPermissionStatus,
  notificationPermissionPending,
  modelSettingsScopeMode,
  integratedTerminalShell,
  themeMode,
  themePresetId,
  appearance,
  shortcuts,
  onSetShortcuts,
  folders,
  onStartAssistantInterview,
  onOpenThread,
  onSetAppearance,
  enableTransparency,
  onSetModelSettingsScopeMode,
  onSetDefaultModel,
  onSetThinkingLevel,
  onToggleSkillCommands,
  onSetScopedModelPatterns,
  onLoginProvider,
  onLogoutProvider,
  onSetProviderApiKey,
  onRemoveProviderApiKey,
  onSaveCustomProvider,
  onDeleteCustomProvider,
  onSetNotificationPreferences,
  onSetIntegratedTerminalShell,
  onRequestNotificationPermission,
  onOpenSystemNotificationSettings,
  onSetThemeMode,
  onSetThemePresetId,
  onSetEnableTransparency,
  mcpActions,
}: SettingsViewProps) {
  const { t } = useTranslation();
  const definition = settingsSectionDefinition(section);
  const header = (
    <header className="view-header">
      <div>
        <h1 className="view-header__title">{t(definition.titleKey)}</h1>
        <p className="view-header__body">
          {t(definition.descriptionKey, {
            workspace: workspace?.name ?? t("settings.thisWorkspace"),
          })}
        </p>
      </div>
      {headerAccessory ? <div className="view-header__actions">{headerAccessory}</div> : null}
    </header>
  );

  if (!workspace && definition.needsWorkspace) {
    return (
      <section className="canvas">
        <div className="conversation settings-view">
          {header}
          <div className="settings-group">
            <div className="settings-row">
              <div className="settings-row__label">
                <div className="settings-row__title">{t("settings.selectWorkspace.title")}</div>
                <div className="settings-row__description">
                  {t("settings.selectWorkspace.body")}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="canvas">
      <div className="conversation settings-view">
        {header}

        <div className="settings-grid">
          {section === "appearance" ? (
            <SettingsAppearanceSection
              themeMode={themeMode}
              themePresetId={themePresetId}
              appearance={appearance}
              onSetAppearance={onSetAppearance}
              onSetThemeMode={onSetThemeMode}
              onSetThemePresetId={onSetThemePresetId}
              enableTransparency={enableTransparency}
              onSetEnableTransparency={onSetEnableTransparency}
            />
          ) : null}

          {section === "general" ? (
            <SettingsGeneralSection
              runtime={runtime}
              modelSettingsScopeMode={modelSettingsScopeMode}
              integratedTerminalShell={integratedTerminalShell}
              onSetModelSettingsScopeMode={onSetModelSettingsScopeMode}
              onSetIntegratedTerminalShell={onSetIntegratedTerminalShell}
              onToggleSkillCommands={onToggleSkillCommands}
            />
          ) : null}

          {section === "shortcuts" ? (
            <SettingsShortcutsSection
              platform={platform}
              shortcuts={shortcuts}
              onSetShortcuts={onSetShortcuts}
            />
          ) : null}

          {section === "application" ? <SettingsApplicationSection runtime={runtime} /> : null}

          {section === "network" ? <SettingsNetworkSection /> : null}

          {section === "voice" ? <SettingsVoiceSection /> : null}
          {section === "ocr" ? <SettingsOcrSection /> : null}
          {section === "mail" ? <SettingsMailSection /> : null}

          {section === "packages" ? <PackagesPage folders={folders} /> : null}

          {section === "assistants" ? (
            <AssistantsPage
              {...(onStartAssistantInterview
                ? { onStartInterview: onStartAssistantInterview }
                : {})}
            />
          ) : null}

          {section === "missions" ? (
            <MissionsPage folders={folders} {...(onOpenThread ? { onOpenThread } : {})} />
          ) : null}

          {section === "vault" ? <SettingsVaultSection /> : null}

          {section === "ssh" ? <SettingsSshSection /> : null}

          {section === "activity" ? <SettingsActivitySection /> : null}

          {section === "providers" ? (
            <SettingsProvidersSection
              runtime={runtime}
              onLoginProvider={onLoginProvider}
              onLogoutProvider={onLogoutProvider}
              onSetProviderApiKey={onSetProviderApiKey}
              onRemoveProviderApiKey={onRemoveProviderApiKey}
              onSaveCustomProvider={onSaveCustomProvider}
              onDeleteCustomProvider={onDeleteCustomProvider}
            />
          ) : null}

          {section === "models" ? (
            <SettingsModelsSection
              runtime={runtime}
              onOpenProviders={() => onSelectSection("providers")}
              onSetDefaultModel={onSetDefaultModel}
              onSetScopedModelPatterns={onSetScopedModelPatterns}
              onSetThinkingLevel={onSetThinkingLevel}
            />
          ) : null}

          {section === "mcp" && workspace ? (
            <SettingsMcpSection actions={mcpActions} workspaceId={workspace.id} />
          ) : null}

          {section === "notifications" ? (
            <SettingsNotificationsSection
              notificationPreferences={notificationPreferences}
              notificationPermissionStatus={notificationPermissionStatus}
              notificationPermissionPending={notificationPermissionPending}
              onSetNotificationPreferences={onSetNotificationPreferences}
              onRequestNotificationPermission={onRequestNotificationPermission}
              onOpenSystemNotificationSettings={onOpenSystemNotificationSettings}
            />
          ) : null}
        </div>
      </div>
    </section>
  );
}
