import type { SessionSearchHit } from "./session-search";
import type { ThreadMarkChange } from "./thread-marks";
import type { DictationAvailability, DictationEvent } from "./dictation";
import type { SpeechAudio, SpeechAvailability } from "./speech";
import type {
  CalendarEvent,
  MailDraft,
  MailFolder,
  MailListOptions,
  MailMessage,
  MailState,
  MailSummary,
} from "./mail";
import type {
  AssistantCatalog,
  AssistantDefinition,
  AssistantTrialResult,
  AssistantVersionInfo,
  AssistantWorkshopState,
} from "./assistants";
import type {
  MissionDefinition,
  MissionReactionInput,
  MissionRun,
  MissionsState,
} from "./missions";
import type { WatchSummary } from "./watches";
import type { Lesson, LessonUpdate, NotebookState } from "./notebooks";
import type { PackagePreview, PackageSource, PackagesState } from "./packages";
import type { BuiltinPackageId } from "./features";
import type { AppearanceState } from "./appearance";
import { commandForChord, type ShortcutBindings } from "./shortcuts";
import type { VaultState } from "./vault";
import type { AppConfigCheck, AppConfigState } from "./app-config";
import type { AuthState } from "./auth";
import type { SideConversationView } from "./side-conversation";
import type { RunCommandResult } from "./run-command";
import type { AppFeatures, DesktopToolStatus, SandboxStatus } from "./app-config";
import type { AboutInfo, AppUpdateState, UsageReport } from "./account";
import type { AuditEvent, AuditQuery, AuditState } from "./audit";
import type { ApprovalMode, ApprovalModeState } from "./approvals";
import type { ManagedSettingView } from "./managed-settings";
import type {
  ExtensionViewOpenFile,
  DesktopExtensionViewInfo,
  OpenExtensionViewInput,
  ExtensionViewConnection,
  ExtensionViewMessage,
  ExtensionViewCatalogChange,
} from "./extension-views";
import type { RuntimeSettingsSnapshot } from "@jarvis/session-driver/runtime-types";
import type { ExtensionActionEffect, ExtensionActionRequest } from "./extension-actions";
import type {
  NavigateSessionTreeOptions,
  NavigateSessionTreeResult,
  SessionTreeSnapshot,
} from "@jarvis/session-driver/types";
import type { SessionContextDetails } from "@jarvis/session-driver";
import type { DesktopEditorList } from "./editors";
import type { SessionRef } from "@jarvis/session-driver/types";
import type { SessionTurnStats } from "@jarvis/session-driver";
import type { NetworkActivityEvent, NetworkActivityListener } from "./network";
import type {
  BrowserActivity,
  BrowserBounds,
  BrowserConnection,
  BrowserImportResult,
  BrowserProfile,
  BrowserSite,
  BrowserState,
} from "./browser";
import type { DrawioExportFormat, DrawioState } from "./drawio";
import type { OfficeEditorState, OfficeExportFormat } from "./office-editor";
import type { DesktopUser } from "./user";
import type { SaveTaskWorkbenchTemplateInput, TaskWorkbenchTemplate } from "./workbench";
import type {
  TurnChangesInput,
  TurnChangesResult,
  GetReviewInput,
  ReviewResult,
  ReviewFileInput,
  ReviewFileResult,
  SetReviewFileReviewedInput,
  SetReviewFileReviewedResult,
  ChangeReviewFileStageInput,
  ChangeReviewFileStageResult,
} from "./review";
import type {
  AppView,
  ComposerAttachment,
  CreateSessionInput,
  CreateWorktreeInput,
  DesktopAppState,
  ForkThreadInput,
  ModelSettingsScopeMode,
  NotificationPreferences,
  RemoveWorktreeInput,
  SendChildThreadFollowUpInput,
  SetChildSupervisionLoopInput,
  SelectedTranscriptPatch,
  SelectedTranscriptRecord,
  SessionExtensionUiUpdate,
  StartThreadInput,
  ThemePresetId,
  ThreadGrouping,
  WorkspaceSessionTarget,
  CreateScheduledTaskInput,
  UpdateScheduledTaskInput,
} from "./desktop-state";

export type DesktopNotificationPermissionStatus =
  "granted" | "denied" | "default" | "unsupported" | "unknown";

/** What is known about a model: from the gateway (LiteLLM `/model/info`) or typed by the user. */
export interface CustomProviderModelDetails {
  readonly contextWindow?: number;
  /** Maximum output tokens. */
  readonly maxTokens?: number;
  readonly reasoning?: boolean;
  /** The model reads images. */
  readonly images?: boolean;
  /** USD per million tokens. */
  readonly cost?: {
    readonly input: number;
    readonly output: number;
    readonly cacheRead: number;
    readonly cacheWrite: number;
  };
}

/** Scheduled tasks while Jarvis is closed (decision D8, issue #37). */
export interface BackgroundTasksState {
  /** Linux with a stable launcher (AppImage or installed binary). */
  readonly supported: boolean;
  readonly enabled: boolean;
  /** The `systemd --user` timer is installed and enabled. */
  readonly daemon: boolean;
  /** Why the timer could not be enabled. */
  readonly detail?: string;
}

export interface CustomProviderModelConfig extends CustomProviderModelDetails {
  readonly id: string;
}

/** A key's spend and budget, as a LiteLLM gateway reports it (issue #58). */
export interface ProviderBudget {
  readonly providerId: string;
  readonly spendUsd: number;
  readonly maxBudgetUsd?: number;
  /** "30d", "1mo"… */
  readonly period?: string;
  readonly resetsAt?: string;
}

export interface CustomProviderConfig {
  readonly api?: "openai-completions" | "openai-responses" | "anthropic-messages";
  readonly providerId: string;
  readonly baseUrl: string;
  readonly apiKey?: string;
  readonly models: readonly CustomProviderModelConfig[];
}

export interface CustomProviderProbeInput {
  readonly api?: CustomProviderConfig["api"];
  readonly baseUrl: string;
  readonly apiKey?: string;
}

export type CustomProviderProbeResult =
  | {
      readonly ok: true;
      readonly models: readonly string[];
      /** Per model, what the gateway publishes (LiteLLM), to prefill limits and prices. */
      readonly details?: Readonly<Record<string, CustomProviderModelDetails>>;
    }
  | { readonly ok: false; readonly error: string };

export type McpServerScope = "global" | "project";

/** An `mcp.json` server as Settings shows it; `env`, `headers` and `oauth` never leave main. */
export interface McpServerRecord {
  readonly name: string;
  readonly scope: McpServerScope;
  readonly transport: "stdio" | "http";
  readonly command?: string;
  readonly args?: readonly string[];
  readonly url?: string;
  /** What the server offers, in a sentence; pi shows it to the model with the server. */
  readonly description?: string;
  readonly enabled: boolean;
  /** Environment variables, headers or sign-in config are set; their values never leave main. */
  readonly hasHiddenSettings: boolean;
}

export interface McpServersSnapshot {
  /** The global mcp.json new servers are saved to, with the home directory shown as `~`. */
  readonly globalConfigPath: string;
  readonly servers: readonly McpServerRecord[];
  /** mcp.json files that could not be read, and servers pi skips, with why. */
  readonly errors: readonly string[];
  /** Whether pi's global `defaultTools` switches code mode on. */
  readonly codemodeAlwaysOn: boolean;
}

export type NewMcpServerInput = { readonly name: string; readonly description?: string } & (
  { readonly command: string; readonly args: readonly string[] } | { readonly url: string }
);

/** Renderer argument carrying a forced UI locale, e.g. `--jarvis-ui-locale=en`. */
export const uiLocaleArgumentPrefix = "--jarvis-ui-locale=";

export const desktopIpc = {
  networkActivity: "jarvis:network-activity",
  browserState: "jarvis:browser-state",
  getDictation: "jarvis:get-dictation",
  dictationStart: "jarvis:dictation-start",
  dictationAudio: "jarvis:dictation-audio",
  dictationStop: "jarvis:dictation-stop",
  dictationCancel: "jarvis:dictation-cancel",
  dictationEvent: "jarvis:dictation-event",
  getSpeech: "jarvis:get-speech",
  speechSynthesize: "jarvis:speech-synthesize",
  speechCancel: "jarvis:speech-cancel",
  getBackgroundTasks: "jarvis:get-background-tasks",
  mailState: "jarvis:mail-state",
  mailFolders: "jarvis:mail-folders",
  mailList: "jarvis:mail-list",
  mailRead: "jarvis:mail-read",
  mailSaveDraft: "jarvis:mail-save-draft",
  mailSend: "jarvis:mail-send",
  mailEvents: "jarvis:mail-events",
  mailOpenThunderbird: "jarvis:mail-open-thunderbird",
  browserActivity: "jarvis:browser-activity",
  getBrowserState: "jarvis:get-browser-state",
  browserOpen: "jarvis:browser-open",
  browserNavigate: "jarvis:browser-navigate",
  setBrowserBounds: "jarvis:set-browser-bounds",
  browserConnections: "jarvis:browser-connections",
  browserProfiles: "jarvis:browser-profiles",
  browserProfileSites: "jarvis:browser-profile-sites",
  browserImport: "jarvis:browser-import",
  browserRevoke: "jarvis:browser-revoke",
  drawioState: "jarvis:drawio-state",
  drawioReveal: "jarvis:drawio-reveal",
  getDrawioState: "jarvis:get-drawio-state",
  drawioExport: "jarvis:drawio-export",
  setDrawioBounds: "jarvis:set-drawio-bounds",
  officeEditorState: "jarvis:office-editor-state",
  officeEditorReveal: "jarvis:office-editor-reveal",
  getOfficeEditorState: "jarvis:get-office-editor-state",
  officeEditorExport: "jarvis:office-editor-export",
  officeEditorOpen: "jarvis:office-editor-open",
  setOfficeEditorBounds: "jarvis:set-office-editor-bounds",
  authStateChanged: "jarvis:auth-state-changed",
  getAuthState: "jarvis:get-auth-state",
  signIn: "jarvis:sign-in",
  cancelSignIn: "jarvis:cancel-sign-in",
  signOut: "jarvis:sign-out",
  getCurrentUser: "jarvis:get-current-user",
  getManagedSettings: "jarvis:get-managed-settings",
  getVault: "jarvis:get-vault",
  setVaultSecret: "jarvis:set-vault-secret",
  deleteVaultSecret: "jarvis:delete-vault-secret",
  revokeSecretGrant: "jarvis:revoke-secret-grant",
  setManagedSetting: "jarvis:set-managed-setting",
  getPackages: "jarvis:get-packages",
  preparePackage: "jarvis:prepare-package",
  choosePackage: "jarvis:choose-package",
  installPackage: "jarvis:install-package",
  installSuggestedPackage: "jarvis:install-suggested-package",
  removeSuggestedPackage: "jarvis:remove-suggested-package",
  installCatalogMcpServer: "jarvis:install-catalog-mcp-server",
  removeCatalogMcpServer: "jarvis:remove-catalog-mcp-server",
  discardPackage: "jarvis:discard-package",
  removePackage: "jarvis:remove-package",
  setPackageActive: "jarvis:set-package-active",
  setBuiltinPackageEnabled: "jarvis:set-builtin-package-enabled",
  getAppConfig: "jarvis:get-app-config",
  checkAppConfig: "jarvis:check-app-config",
  saveAppConfig: "jarvis:save-app-config",
  restartApp: "jarvis:restart-app",
  setUiLocale: "jarvis:set-ui-locale",
  getAppFeatures: "jarvis:get-app-features",
  getDesktopTools: "jarvis:get-desktop-tools",
  chooseSandboxFolder: "jarvis:choose-sandbox-folder",
  chooseOfficeProgram: "jarvis:choose-office-program",
  getSandboxStatus: "jarvis:get-sandbox-status",
  getProviderBudgets: "jarvis:get-provider-budgets",
  getUsageReport: "jarvis:get-usage-report",
  getAboutInfo: "jarvis:get-about-info",
  getAppUpdateState: "jarvis:get-app-update-state",
  checkAppUpdate: "jarvis:check-app-update",
  installAppUpdate: "jarvis:install-app-update",
  takeReleaseNotice: "jarvis:take-release-notice",
  getAuditState: "jarvis:get-audit-state",
  getAssistants: "jarvis:get-assistants",
  getAssistantWorkshop: "jarvis:get-assistant-workshop",
  getAssistantHistory: "jarvis:get-assistant-history",
  getAssistantVersion: "jarvis:get-assistant-version",
  saveAssistant: "jarvis:save-assistant",
  removeAssistant: "jarvis:remove-assistant",
  discardAssistantDraft: "jarvis:discard-assistant-draft",
  restoreAssistantVersion: "jarvis:restore-assistant-version",
  exportAssistant: "jarvis:export-assistant",
  importAssistants: "jarvis:import-assistants",
  runAssistantTrial: "jarvis:run-assistant-trial",
  getMissions: "jarvis:get-missions",
  saveMission: "jarvis:save-mission",
  setMissionStatus: "jarvis:set-mission-status",
  removeMission: "jarvis:remove-mission",
  runMission: "jarvis:run-mission",
  reactToMissionRun: "jarvis:react-to-mission-run",
  chooseMissionFolder: "jarvis:choose-mission-folder",
  getWatches: "jarvis:get-watches",
  stopWatch: "jarvis:stop-watch",
  getNotebook: "jarvis:get-notebook",
  updateLesson: "jarvis:update-lesson",
  addLesson: "jarvis:add-lesson",
  mergeNotebook: "jarvis:merge-notebook",
  getApprovalMode: "jarvis:get-approval-mode",
  setApprovalMode: "jarvis:set-approval-mode",
  queryAudit: "jarvis:query-audit",
  exportAudit: "jarvis:export-audit",
  runProposedCommand: "jarvis:run-proposed-command",
  startSideConversation: "jarvis:start-side-conversation",
  askSideConversation: "jarvis:ask-side-conversation",
  closeSideConversation: "jarvis:close-side-conversation",
  getNetworkActivity: "jarvis:get-network-activity",
  extensionViewOpenFile: "jarvis:extension-view-open-file",
  listExtensionViews: "jarvis:list-extension-views",
  openExtensionView: "jarvis:open-extension-view",
  sendExtensionViewMessage: "jarvis:send-extension-view-message",
  closeExtensionView: "jarvis:close-extension-view",
  runExtensionAction: "jarvis:run-extension-action",
  extensionViewMessage: "jarvis:extension-view-message",
  extensionViewCatalogChanged: "jarvis:extension-view-catalog-changed",
  stateRequest: "jarvis:state-request",
  stateChanged: "jarvis:state-changed",
  getTaskWorkbenchTemplate: "jarvis:get-task-workbench-template",
  saveTaskWorkbenchTemplate: "jarvis:save-task-workbench-template",
  selectedTranscriptRequest: "jarvis:selected-transcript-request",
  selectedTranscriptChanged: "jarvis:selected-transcript-changed",
  selectedTranscriptResend: "jarvis:selected-transcript-resend",
  extensionUiChanged: "jarvis:extension-ui-changed",
  appCommand: "jarvis:app-command",
  workspacePicked: "jarvis:workspace-picked",
  addWorkspacePath: "jarvis:add-workspace-path",
  listSshHosts: "jarvis:list-ssh-hosts",
  browseSshDirectory: "jarvis:browse-ssh-directory",
  getSshConfig: "jarvis:get-ssh-config",
  saveSshHost: "jarvis:save-ssh-host",
  deleteSshHost: "jarvis:delete-ssh-host",
  sshEffectiveOptions: "jarvis:ssh-effective-options",
  testSshHost: "jarvis:test-ssh-host",
  generateSshKey: "jarvis:generate-ssh-key",
  pickWorkspace: "jarvis:pick-workspace",
  selectWorkspace: "jarvis:select-workspace",
  renameWorkspace: "jarvis:rename-workspace",
  removeWorkspace: "jarvis:remove-workspace",
  reorderWorkspaces: "jarvis:reorder-workspaces",
  reorderPinnedSessions: "jarvis:reorder-pinned-sessions",
  openWorkspaceInFinder: "jarvis:open-workspace-in-finder",
  listEditors: "jarvis:list-editors",
  setPreferredEditor: "jarvis:set-preferred-editor",
  openWorkspaceInEditor: "jarvis:open-workspace-in-editor",
  createWorktree: "jarvis:create-worktree",
  removeWorktree: "jarvis:remove-worktree",
  openSkillInFinder: "jarvis:open-skill-in-finder",
  openExtensionInFinder: "jarvis:open-extension-in-finder",
  syncCurrentWorkspace: "jarvis:sync-current-workspace",
  selectSession: "jarvis:select-session",
  renameSession: "jarvis:rename-session",
  archiveSession: "jarvis:archive-session",
  unarchiveSession: "jarvis:unarchive-session",
  markSessionRead: "jarvis:mark-session-read",
  setSessionPinned: "jarvis:set-session-pinned",
  setSessionMark: "jarvis:set-session-mark",
  searchSessions: "jarvis:search-sessions",
  openSessionInNewWindow: "jarvis:open-session-in-new-window",
  createSession: "jarvis:create-session",
  startThread: "jarvis:start-thread",
  forkThread: "jarvis:fork-thread",
  sendChildThreadFollowUp: "jarvis:send-child-thread-follow-up",
  setChildSupervisionLoop: "jarvis:set-child-supervision-loop",
  createScheduledTask: "jarvis:create-scheduled-task",
  updateScheduledTask: "jarvis:update-scheduled-task",
  deleteScheduledTask: "jarvis:delete-scheduled-task",
  beginScheduledTaskInterview: "jarvis:begin-scheduled-task-interview",
  cancelCurrentRun: "jarvis:cancel-current-run",
  setActiveView: "jarvis:set-active-view",
  setSidebarCollapsed: "jarvis:set-sidebar-collapsed",
  setThreadGrouping: "jarvis:set-thread-grouping",
  createProject: "jarvis:create-project",
  renameProject: "jarvis:rename-project",
  deleteProject: "jarvis:delete-project",
  setWorkspaceProject: "jarvis:set-workspace-project",
  setWorkspaceCollapsed: "jarvis:set-workspace-collapsed",
  refreshRuntime: "jarvis:refresh-runtime",
  setModelSettingsScopeMode: "jarvis:set-model-settings-scope-mode",
  setDefaultModel: "jarvis:set-default-model",
  setDefaultThinkingLevel: "jarvis:set-default-thinking-level",
  setSessionModel: "jarvis:set-session-model",
  setSessionThinkingLevel: "jarvis:set-session-thinking-level",
  loginProvider: "jarvis:login-provider",
  logoutProvider: "jarvis:logout-provider",
  setProviderApiKey: "jarvis:set-provider-api-key",
  listCustomProviders: "jarvis:list-custom-providers",
  setCustomProvider: "jarvis:set-custom-provider",
  deleteCustomProvider: "jarvis:delete-custom-provider",
  probeCustomProviderModels: "jarvis:probe-custom-provider-models",
  setEnableSkillCommands: "jarvis:set-enable-skill-commands",
  setScopedModelPatterns: "jarvis:set-scoped-model-patterns",
  setSkillEnabled: "jarvis:set-skill-enabled",
  setExtensionEnabled: "jarvis:set-extension-enabled",
  listMcpServers: "jarvis:list-mcp-servers",
  addMcpServer: "jarvis:add-mcp-server",
  removeMcpServer: "jarvis:remove-mcp-server",
  setMcpServerEnabled: "jarvis:set-mcp-server-enabled",
  setCodemodeAlwaysOn: "jarvis:set-codemode-always-on",
  respondToHostUiRequest: "jarvis:respond-to-host-ui-request",
  setNotificationPreferences: "jarvis:set-notification-preferences",
  setIntegratedTerminalShell: "jarvis:set-integrated-terminal-shell",
  setEnableTransparency: "jarvis:set-enable-transparency",
  terminalEnsurePanel: "jarvis:terminal-ensure-panel",
  terminalCreateSession: "jarvis:terminal-create-session",
  terminalSetActiveSession: "jarvis:terminal-set-active-session",
  terminalWrite: "jarvis:terminal-write",
  terminalResize: "jarvis:terminal-resize",
  terminalRestartSession: "jarvis:terminal-restart-session",
  terminalCloseSession: "jarvis:terminal-close-session",
  terminalSetTitle: "jarvis:terminal-set-title",
  terminalSetFocused: "jarvis:terminal-set-focused",
  sidePanelSetFocused: "jarvis:side-panel-set-focused",
  shortcutCapture: "jarvis:shortcut-capture",
  terminalData: "jarvis:terminal-data",
  terminalExit: "jarvis:terminal-exit",
  terminalError: "jarvis:terminal-error",
  getNotificationPermissionStatus: "jarvis:get-notification-permission-status",
  requestNotificationPermission: "jarvis:request-notification-permission",
  openSystemNotificationSettings: "jarvis:open-system-notification-settings",
  notificationPermissionStatusChanged: "jarvis:notification-permission-status-changed",
  missionsChanged: "jarvis:missions-changed",
  watchesChanged: "jarvis:watches-changed",
  appUpdateChanged: "jarvis:app-update-changed",
  notebookChanged: "jarvis:notebook-changed",
  pickComposerAttachments: "jarvis:pick-composer-attachments",
  addComposerAttachments: "jarvis:add-composer-attachments",
  removeComposerAttachment: "jarvis:remove-composer-attachment",
  editQueuedComposerMessage: "jarvis:edit-queued-composer-message",
  cancelQueuedComposerEdit: "jarvis:cancel-queued-composer-edit",
  removeQueuedComposerMessage: "jarvis:remove-queued-composer-message",
  steerQueuedComposerMessage: "jarvis:steer-queued-composer-message",
  persistComposerDraft: "jarvis:persist-composer-draft",
  updateComposerDraft: "jarvis:update-composer-draft",
  flushPendingComposerDraft: "jarvis:flush-pending-composer-draft",
  pendingComposerDraftFlushed: "jarvis:pending-composer-draft-flushed",
  submitComposer: "jarvis:submit-composer",
  getSessionTree: "jarvis:get-session-tree",
  getSessionContext: "jarvis:get-session-context",
  exportSessionContext: "jarvis:export-session-context",
  compactSessionInBackground: "jarvis:compact-session-in-background",
  getTurnStats: "jarvis:get-turn-stats",
  navigateSessionTree: "jarvis:navigate-session-tree",
  toggleWindowMaximize: "jarvis:toggle-window-maximize",
  minimizeWindow: "jarvis:minimize-window",
  closeWindow: "jarvis:close-window",
  listWorkspaceFiles: "jarvis:list-workspace-files",
  readWorkspaceFile: "jarvis:read-workspace-file",
  revealWorkspaceFile: "jarvis:reveal-workspace-file",
  getChangedFiles: "jarvis:get-changed-files",
  getFileDiff: "jarvis:get-file-diff",
  stageFile: "jarvis:stage-file",
  getTurnChanges: "jarvis:get-turn-changes",
  getReview: "jarvis:get-review",
  getReviewFile: "jarvis:get-review-file",
  setReviewFileReviewed: "jarvis:set-review-file-reviewed",
  changeReviewFileStage: "jarvis:change-review-file-stage",
  getThemeMode: "jarvis:get-theme-mode",
  getResolvedTheme: "jarvis:get-resolved-theme",
  setThemeMode: "jarvis:set-theme-mode",
  setThemePresetId: "jarvis:set-theme-preset-id",
  setAppearance: "jarvis:set-appearance",
  setShortcuts: "jarvis:set-shortcuts",
  themeChanged: "jarvis:theme-changed",
  windowFocused: "jarvis:window-focused",
  ping: "app:ping",
  openExternal: "app:open-external",
  relaunchApplication: "jarvis:relaunch-application",
} as const;

export const desktopCommands = {
  openSettings: "open-settings",
  openNewThread: "open-new-thread",
  toggleTerminal: "toggle-terminal",
  toggleSidePanel: "toggle-side-panel",
  toggleReview: "toggle-review",
  newSidePanelTab: "new-side-panel-tab",
  closeFocusedSurface: "close-focused-surface",
  toggleSidebar: "toggle-sidebar",
  openCommandPalette: "open-command-palette",
  openFilePalette: "open-file-palette",
  openThreadHistory: "open-thread-history",
  renameThread: "rename-thread",
  archiveThread: "archive-thread",
  selectRecentThread1: "select-recent-thread-1",
  selectRecentThread2: "select-recent-thread-2",
  selectRecentThread3: "select-recent-thread-3",
  selectRecentThread4: "select-recent-thread-4",
  selectRecentThread5: "select-recent-thread-5",
  selectRecentThread6: "select-recent-thread-6",
  selectRecentThread7: "select-recent-thread-7",
  selectRecentThread8: "select-recent-thread-8",
  selectRecentThread9: "select-recent-thread-9",
  selectSidePanelTab1: "select-side-panel-tab-1",
  selectSidePanelTab2: "select-side-panel-tab-2",
  selectSidePanelTab3: "select-side-panel-tab-3",
  selectSidePanelTab4: "select-side-panel-tab-4",
  selectSidePanelTab5: "select-side-panel-tab-5",
  selectSidePanelTab6: "select-side-panel-tab-6",
  selectSidePanelTab7: "select-side-panel-tab-7",
  selectSidePanelTab8: "select-side-panel-tab-8",
  selectSidePanelTab9: "select-side-panel-tab-9",
} as const;

const RECENT_THREAD_COMMANDS = [
  desktopCommands.selectRecentThread1,
  desktopCommands.selectRecentThread2,
  desktopCommands.selectRecentThread3,
  desktopCommands.selectRecentThread4,
  desktopCommands.selectRecentThread5,
  desktopCommands.selectRecentThread6,
  desktopCommands.selectRecentThread7,
  desktopCommands.selectRecentThread8,
  desktopCommands.selectRecentThread9,
] as const;

export const THREAD_SHORTCUT_SLOT_COUNT = RECENT_THREAD_COMMANDS.length;

export function isRecentThreadCommand(command: PiDesktopCommand | undefined): boolean {
  return (RECENT_THREAD_COMMANDS as readonly (PiDesktopCommand | undefined)[]).includes(command);
}

const SIDE_PANEL_TAB_COMMANDS = [
  desktopCommands.selectSidePanelTab1,
  desktopCommands.selectSidePanelTab2,
  desktopCommands.selectSidePanelTab3,
  desktopCommands.selectSidePanelTab4,
  desktopCommands.selectSidePanelTab5,
  desktopCommands.selectSidePanelTab6,
  desktopCommands.selectSidePanelTab7,
  desktopCommands.selectSidePanelTab8,
  desktopCommands.selectSidePanelTab9,
] as const;

export const SIDE_PANEL_TAB_SHORTCUT_SLOT_COUNT = SIDE_PANEL_TAB_COMMANDS.length;

/** The zero-based side panel tab a command selects, or undefined for other commands. */
export function sidePanelTabIndex(command: PiDesktopCommand | undefined): number | undefined {
  const index = (SIDE_PANEL_TAB_COMMANDS as readonly (PiDesktopCommand | undefined)[]).indexOf(
    command,
  );
  return index < 0 ? undefined : index;
}

/**
 * The side panel tab modifier: Control on macOS, where Command switches threads,
 * and Alt elsewhere, where Control does. It must be the only modifier held.
 */
export function sidePanelTabModifierHeld(
  platform: NodeJS.Platform,
  input: {
    readonly meta: boolean;
    readonly control: boolean;
    readonly alt: boolean;
    readonly shift: boolean;
  },
): boolean {
  if (input.shift || input.meta) return false;
  return platform === "darwin" ? input.control && !input.alt : input.alt && !input.control;
}

/**
 * Control+1-9 on macOS and Alt+1-9 elsewhere select side panel tab N. Keypad
 * digits are left alone so Windows Alt codes keep typing characters.
 */
export function getSidePanelTabCommand(
  platform: NodeJS.Platform,
  input: {
    readonly meta: boolean;
    readonly control: boolean;
    readonly alt: boolean;
    readonly shift: boolean;
    readonly key: string;
    readonly code?: string;
  },
): PiDesktopCommand | undefined {
  if (!sidePanelTabModifierHeld(platform, input) || input.code?.startsWith("Numpad")) {
    return undefined;
  }
  const digit = input.code?.match(/^Digit([1-9])$/)?.[1] ?? input.key.match(/^[1-9]$/)?.[0];
  return digit ? SIDE_PANEL_TAB_COMMANDS[Number(digit) - 1] : undefined;
}

export function getSidePanelTabShortcutLabel(platform: NodeJS.Platform, slot: number): string {
  return `${platform === "darwin" ? "⌃" : "Alt+"}${slot}`;
}

export function getDesktopShortcutLabel(platform: NodeJS.Platform, key: string): string {
  return `${platform === "darwin" ? "⌘" : "Ctrl+"}${key.toUpperCase()}`;
}

export function formatShortcut(
  platform: NodeJS.Platform,
  key: string,
  modifiers: { readonly shift?: boolean; readonly alt?: boolean } = {},
): string {
  if (platform === "darwin") {
    return `${modifiers.alt ? "⌥" : ""}${modifiers.shift ? "⇧" : ""}⌘${key.toUpperCase()}`;
  }
  return `Ctrl+${modifiers.alt ? "Alt+" : ""}${modifiers.shift ? "Shift+" : ""}${key.toUpperCase()}`;
}

export function getSidePanelToggleShortcutLabel(platform: NodeJS.Platform): string {
  return platform === "darwin" ? "⌘⌥B" : "Ctrl+Alt+B";
}

// A state push leaves out the model catalog (`runtimeByWorkspace`) when it is unchanged
// since the last push to that window; the window keeps the one it has.
export type PiDesktopStatePush = Omit<DesktopAppState, "runtimeByWorkspace"> & {
  readonly runtimeByWorkspace?: DesktopAppState["runtimeByWorkspace"];
};
export type PiDesktopStateListener = (state: PiDesktopStatePush) => void;
export type PiDesktopSelectedTranscriptListener = (
  payload: SelectedTranscriptRecord | SelectedTranscriptPatch | null,
) => void;
export type PiDesktopExtensionUiListener = (update: SessionExtensionUiUpdate) => void;
export type PiDesktopCommand = (typeof desktopCommands)[keyof typeof desktopCommands];

export type ChangedFileStatus =
  "added" | "copied" | "deleted" | "modified" | "renamed" | "untracked";

export interface ChangedFileEntry {
  readonly path: string;
  readonly previousPath?: string;
  readonly stagingSourcePath?: string;
  readonly status: ChangedFileStatus;
  readonly staged: boolean;
}

export type ChangedFilesErrorCode =
  "git-status-failed" | "git-status-invalid" | "workspace-unavailable";

export interface ChangedFilesError {
  readonly code: ChangedFilesErrorCode;
  readonly message: string;
}

export type ChangedFilesResult =
  | {
      readonly state: "available";
      readonly files: readonly ChangedFileEntry[];
    }
  | {
      readonly state: "unavailable";
      readonly error: ChangedFilesError;
    };

export interface WorkspaceFilePreview {
  readonly path: string;
  readonly content: string;
  readonly truncated: boolean;
  readonly binary: boolean;
  readonly sizeBytes: number;
}

export interface TerminalSize {
  readonly cols: number;
  readonly rows: number;
}

export type TerminalSessionStatus = "running" | "exited" | "error";

export interface TerminalSessionSnapshot {
  readonly id: string;
  readonly workspaceId: string;
  readonly cwd: string;
  readonly shell: string;
  readonly title: string;
  readonly status: TerminalSessionStatus;
  readonly replay: string;
  readonly truncated: boolean;
  readonly exitCode?: number;
  readonly signal?: number;
}

export interface TerminalPanelSnapshot {
  readonly workspaceId: string;
  readonly rootKey: string;
  readonly activeSessionId: string;
  readonly sessions: readonly TerminalSessionSnapshot[];
}

export interface TerminalDataEvent {
  readonly terminalId: string;
  readonly data: string;
}

export interface TerminalExitEvent {
  readonly terminalId: string;
  readonly exitCode?: number;
  readonly signal?: number;
}

export interface TerminalErrorEvent {
  readonly terminalId: string;
  readonly message: string;
}

export interface DesktopShortcutInput {
  readonly modifier: boolean;
  readonly alt?: boolean;
  readonly shift: boolean;
  readonly key: string;
  readonly code?: string;
}

/** Command on macOS, Control on Windows and Linux. */
export function platformShortcutModifier(
  platform: NodeJS.Platform,
  input: { readonly meta: boolean; readonly control: boolean },
): boolean {
  return platform === "darwin" ? input.meta : input.control;
}

const MAX_QUEUED_DESKTOP_COMMANDS = 16;

/**
 * Delivers main-process shortcuts to the renderer.
 * A chord can arrive before React subscribes, or in the gap while a listener
 * is swapped. Those commands are kept until the next subscriber.
 */
export function createDesktopCommandSubscription() {
  let listener: ((command: PiDesktopCommand) => void) | null = null;
  const queued: PiDesktopCommand[] = [];
  return {
    subscribe(next: (command: PiDesktopCommand) => void): () => void {
      listener = next;
      const pending = queued.splice(0, queued.length);
      for (const command of pending) next(command);
      return () => {
        if (listener === next) listener = null;
      };
    },
    deliver(command: PiDesktopCommand): void {
      if (listener) {
        listener(command);
        return;
      }
      queued.push(command);
      if (queued.length > MAX_QUEUED_DESKTOP_COMMANDS) queued.shift();
    },
  };
}

/** Collapses a repeated keydown from one physical chord so a toggle stays open. */
export const SEARCH_CHORD_TOGGLE_MS = 200;
export const REVIEW_TOGGLE_DEDUPE_MS = 8;

export type ChordSource = "main" | "renderer";

/**
 * Collapses one chord that reaches the renderer twice, once forwarded by the main
 * process and once as a keydown. Repeats from the same source are separate presses.
 */
export function createChordPairGate(windowMs = REVIEW_TOGGLE_DEDUPE_MS) {
  let last: { readonly source: ChordSource; readonly at: number } | undefined;
  return (source: ChordSource, now: number): boolean => {
    if (last && last.source !== source && now - last.at < windowMs) {
      last = undefined;
      return false;
    }
    last = { source, at: now };
    return true;
  };
}

export function createChordToggleGate(windowMs = SEARCH_CHORD_TOGGLE_MS) {
  let last = Number.NEGATIVE_INFINITY;
  return (now: number): boolean => {
    if (now - last < windowMs) return false;
    last = now;
    return true;
  };
}

export interface EarlyModifierChord {
  readonly key: string;
  readonly code: string;
}

function isBufferedModifierChord(key: string, code?: string): boolean {
  const lower = key.toLowerCase();
  if (lower === "f" || code === "KeyF") return true;
  if (lower === "," || code === "Comma") return true;
  if (lower === "r" || code === "KeyR") return true;
  return /^[1-9]$/.test(key) || /^Digit[1-9]$/.test(code ?? "");
}

/**
 * Keeps Command/Ctrl chords that arrive before the React shortcut listener
 * exists. Search, settings, Review, and thread digits are replayed.
 */
export function createEarlyModifierChordBuffer() {
  const pending: EarlyModifierChord[] = [];
  let ready = false;
  return {
    note(
      input: EarlyModifierChord & { readonly modifier: boolean; readonly shift: boolean },
    ): void {
      if (ready || !input.modifier || input.shift) return;
      if (!isBufferedModifierChord(input.key, input.code)) return;
      pending.push({ key: input.key, code: input.code });
      if (pending.length > 8) pending.shift();
    },
    arm(): readonly EarlyModifierChord[] {
      ready = true;
      return pending.splice(0, pending.length);
    },
  };
}

export const earlyModifierChords = createEarlyModifierChordBuffer();

export function getDesktopCommandFromShortcut(
  input: DesktopShortcutInput,
  bindings?: ShortcutBindings,
): PiDesktopCommand | undefined {
  if (!input.modifier) {
    return undefined;
  }

  const command = commandForChord(input, bindings);
  if (command) {
    return command;
  }

  if (input.alt) {
    return undefined;
  }

  if (!input.shift) {
    const digitFromKey = /^[1-9]$/.test(input.key) ? input.key : undefined;
    const digitFromCode = input.code?.match(/^Digit([1-9])$/)?.[1];
    const digit = digitFromKey ?? digitFromCode;
    if (digit) {
      return RECENT_THREAD_COMMANDS[Number(digit) - 1];
    }
  }

  return undefined;
}

/**
 * Callers accept palette commands only from the platform modifier, so macOS
 * Control+K and Control+P stay with text fields, and only from a first press.
 */
export function isPaletteCommand(command: PiDesktopCommand | undefined): boolean {
  return (
    command === desktopCommands.openCommandPalette ||
    command === desktopCommands.openFilePalette ||
    command === desktopCommands.openThreadHistory
  );
}

/**
 * Commands that act once per press and only from the platform modifier. macOS
 * Control chords stay with text fields, and off macOS the terminal keeps Control
 * chords. Holding Archive would otherwise archive each next thread in turn, and
 * holding Review would flicker the panel. New Tab is the exception in the terminal,
 * where the shell keeps it to open another terminal.
 */
export function isSinglePressCommand(command: PiDesktopCommand | undefined): boolean {
  return (
    isPaletteCommand(command) ||
    command === desktopCommands.toggleReview ||
    command === desktopCommands.newSidePanelTab ||
    command === desktopCommands.renameThread ||
    command === desktopCommands.archiveThread
  );
}

export function isCloseFocusedSurfaceShortcut(input: {
  readonly meta: boolean;
  readonly control: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly key: string;
  readonly code?: string;
  readonly platform: NodeJS.Platform;
}): boolean {
  if (input.alt || input.shift) {
    return false;
  }
  const platformModifier = input.platform === "darwin" ? input.meta : input.control;
  const otherModifier = input.platform === "darwin" ? input.control : input.meta;
  if (!platformModifier || otherModifier) {
    return false;
  }
  return input.key.toLowerCase() === "w" || input.code === "KeyW";
}

/**
 * Main passes this to the renderer when the window is frameless and the app
 * must draw its own title bar with minimize, maximize and close (Linux).
 */
export const drawWindowControlsArgument = "--pi-draw-window-controls";

export interface PiDesktopApi {
  platform: NodeJS.Platform;
  /** True when the window has no native title bar and the app draws its own. */
  drawsWindowControls: boolean;
  /** UI locale forced by the main process (JARVIS_UI_LOCALE), used by test harnesses. */
  uiLocale?: string;
  versions: NodeJS.ProcessVersions;
  ping(): Promise<string>;
  getState(): Promise<DesktopAppState>;
  getTaskWorkbenchTemplate(target: SessionRef): Promise<TaskWorkbenchTemplate | null>;
  saveTaskWorkbenchTemplate(input: SaveTaskWorkbenchTemplateInput): Promise<void>;
  onStateChanged(listener: PiDesktopStateListener): () => void;
  /** Recent network access attempts seen by the network gateway (newest last). */
  getNetworkActivity(): Promise<readonly NetworkActivityEvent[]>;
  /** The current user; undefined until authentication exists outside development builds. */
  getCurrentUser(): Promise<DesktopUser | undefined>;
  /** Jarvis's managed settings with their source and lock (issue #41). */
  getManagedSettings(): Promise<readonly ManagedSettingView[]>;
  /** The vault's names and dates (never values), or why it is closed (issue #13). */
  getVault(): Promise<VaultState>;
  setVaultSecret(name: string, value: string): Promise<VaultState>;
  deleteVaultSecret(name: string): Promise<VaultState>;
  /** Withdraws a stored permission to use a secret (issue #14). */
  revokeSecretGrant(secret: string, scope: string, target: string): Promise<VaultState>;
  /** Saves the user's choice; rejected when the agency locked the setting. */
  setManagedSetting(key: string, value: unknown): Promise<readonly ManagedSettingView[]>;
  /** Installed packages, and those the catalogues offer (issues #72 to #74). */
  getPackages(): Promise<PackagesState>;
  /** Copies a package aside and describes it. Nothing of it runs before `installPackage`. */
  preparePackage(source: PackageSource): Promise<PackagePreview>;
  /** Same, after the user picks a folder or an archive; null when they cancel. */
  choosePackage(kind: "folder" | "archive"): Promise<PackagePreview | null>;
  /** The user's agreement: puts the package in place and turns it on, everywhere or in a folder. */
  installPackage(token: string, workspaceId: string, everywhere: boolean): Promise<PackagesState>;
  /** Installs, for every project, a package the agency offers (issue #33). */
  installSuggestedPackage(id: string): Promise<PackagesState>;
  removeSuggestedPackage(id: string): Promise<PackagesState>;
  /** Installs a server of the agency's catalogue; `secrets` are the values the user typed. */
  installCatalogMcpServer(
    id: string,
    secrets: Readonly<Record<string, string>>,
  ): Promise<PackagesState>;
  removeCatalogMcpServer(id: string): Promise<PackagesState>;
  discardPackage(token: string): Promise<void>;
  removePackage(path: string): Promise<PackagesState>;
  setPackageActive(
    path: string,
    target: { readonly workspaceId: string; readonly everywhere: boolean },
    active: boolean,
  ): Promise<PackagesState>;
  /** Turns one of Jarvis's own functions on or off (issue #75). */
  setBuiltinPackageEnabled(id: BuiltinPackageId, enabled: boolean): Promise<DesktopAppState>;
  /** The local configuration file (issue #43); editable in development builds by an admin. */
  getAppConfig(): Promise<AppConfigState>;
  checkAppConfig(text: string): Promise<AppConfigCheck>;
  saveAppConfig(text: string): Promise<AppConfigState>;
  /** Restarts Jarvis so a saved configuration applies. */
  restartApp(): Promise<void>;
  /** The language the renderer shows, for native dialogs, notifications and menus (issue #9). */
  setUiLocale(locale: string): Promise<void>;
  /** Features the agency's configuration turns on (issue #4). */
  getAppFeatures(): Promise<AppFeatures>;
  /** Desktop programs the agent can drive, found on this computer (issue #43). */
  getDesktopTools(): Promise<readonly DesktopToolStatus[]>;
  /** Lets the user pick their office suite's program (issue #30); null when cancelled. */
  /** A folder to open to the agent's commands; null when cancelled. */
  chooseSandboxFolder(): Promise<string | null>;
  chooseOfficeProgram(): Promise<string | null>;
  /** Dictée (issue #46) : réglée ou non, et par quel protocole. */
  getDictation(): Promise<DictationAvailability>;
  /** Ouvre une dictée ; le texte arrive par `onDictationEvent`. */
  startDictation(): Promise<string>;
  /** PCM16 mono 16 kHz capté au micro. */
  sendDictationAudio(id: string, pcm: Uint8Array): void;
  stopDictation(id: string): void;
  cancelDictation(id: string): void;
  onDictationEvent(listener: (event: DictationEvent) => void): () => void;
  /** Lecture à voix haute (issue #47) : réglée ou non. */
  getSpeech(): Promise<SpeechAvailability>;
  /** Le son d'un morceau de réponse ; une nouvelle demande annule la précédente. */
  synthesizeSpeech(text: string): Promise<SpeechAudio>;
  /** Arrête la demande en cours (la lecture s'arrête côté renderer). */
  cancelSpeech(): void;
  /** Messagerie et agenda (issue #51). */
  getMailState(): Promise<MailState>;
  listMailFolders(): Promise<MailFolder[]>;
  listMail(options: MailListOptions): Promise<MailSummary[]>;
  /** Marks the message as read. */
  readMail(folder: string, uid: number): Promise<MailMessage>;
  /** Returns the folder the draft was saved in. */
  saveMailDraft(draft: MailDraft): Promise<string>;
  /** Sends at once: the user pressed Send. */
  sendMail(draft: MailDraft): Promise<string>;
  listCalendarEvents(from: string, to: string): Promise<CalendarEvent[]>;
  openInThunderbird(messageId?: string): Promise<void>;
  /** The command sandbox's layer (issue #55). */
  getSandboxStatus(): Promise<SandboxStatus>;
  /** The user's consumption from this computer's sessions (issue #49). */
  getUsageReport(): Promise<UsageReport>;
  getAboutInfo(): Promise<AboutInfo>;
  /** In-app update (issue #35): where it stands, check now, install and restart. */
  getAppUpdateState(): Promise<AppUpdateState>;
  checkAppUpdate(): Promise<AppUpdateState>;
  installAppUpdate(): Promise<AppUpdateState>;
  onAppUpdateChanged(callback: (state: AppUpdateState) => void): () => void;
  /** True once after an update, to show « Nouveautés » (issue #49). */
  takeReleaseNotice(): Promise<boolean>;
  /** Journal d'audit (issue #31) : état, consultation, export d'une période. */
  getAuditState(): Promise<AuditState>;
  /** Assistants (D25) ; avec une discussion, l'assistant qui y est actif. */
  getAssistants(sessionId?: string): Promise<AssistantCatalog>;
  /** Scheduled tasks while Jarvis is closed (issue #37). */
  getBackgroundTasks(): Promise<BackgroundTasksState>;
  /** Atelier d'assistants (A3, issue #94). */
  getAssistantWorkshop(): Promise<AssistantWorkshopState>;
  getAssistantHistory(id: string): Promise<readonly AssistantVersionInfo[]>;
  getAssistantVersion(id: string, version: number): Promise<AssistantDefinition>;
  /** Saves a new version; the main process numbers it. */
  saveAssistant(definition: unknown): Promise<AssistantDefinition>;
  removeAssistant(id: string): Promise<void>;
  discardAssistantDraft(id: string): Promise<void>;
  restoreAssistantVersion(id: string, version: number): Promise<AssistantDefinition>;
  /** Asks where to write the package; the path written, or null when cancelled. */
  exportAssistant(id: string): Promise<string | null>;
  /** Asks for a `.json` or `.tgz`; the assistants imported. */
  importAssistants(): Promise<readonly AssistantDefinition[]>;
  /** The first answer of a version (unsaved edits included) to a trial request, without tools. */
  runAssistantTrial(definition: unknown, request: string): Promise<AssistantTrialResult>;
  /** Missions (A4, issue #95): definitions and run history, all on this computer. */
  getMissions(): Promise<MissionsState>;
  /** Creates (id null) or replaces a mission; the main process validates it. */
  saveMission(id: string | null, mission: unknown): Promise<MissionDefinition>;
  setMissionStatus(id: string, status: "active" | "paused"): Promise<void>;
  removeMission(id: string): Promise<void>;
  /** "Lancer maintenant": the run recorded, before it ends. */
  runMission(id: string): Promise<MissionRun>;
  reactToMissionRun(reaction: MissionReactionInput): Promise<void>;
  /** Asks for the folder a mission watches; null when cancelled. */
  chooseMissionFolder(): Promise<string | null>;
  /** A mission or a run changed (a run started, moved on or ended). */
  onMissionsChanged(callback: () => void): () => void;
  /** Watches: what the agent follows on its own, all discussions together. */
  getWatches(): Promise<readonly WatchSummary[]>;
  stopWatch(id: string): Promise<void>;
  onWatchesChanged(callback: () => void): () => void;
  /** Notebooks of lessons (A5, issue #96), one per assistant, kept on this computer. */
  getNotebook(): Promise<NotebookState>;
  /** Accept (optionally edited), refuse, edit, retire, restore, remove, or promote (admin). */
  updateLesson(update: LessonUpdate): Promise<void>;
  /** A lesson written by the user: accepted straight away. */
  addLesson(assistantId: string, text: string): Promise<Lesson>;
  /** Asks the model to merge an assistant's accepted lessons; the merge comes back proposed. */
  mergeNotebook(assistantId: string): Promise<void>;
  onNotebookChanged(callback: () => void): () => void;
  /** Mode de validation d'une discussion (issue #53). */
  getApprovalMode(target: WorkspaceSessionTarget): Promise<ApprovalModeState>;
  setApprovalMode(target: WorkspaceSessionTarget, mode: ApprovalMode): Promise<ApprovalModeState>;
  queryAudit(query: AuditQuery): Promise<readonly AuditEvent[]>;
  exportAudit(query: AuditQuery, format: "jsonl" | "csv"): Promise<boolean>;
  /** Runs an agent-proposed command after the user confirms it (issue #23, developer mode). */
  runProposedCommand(workspaceId: string, command: string): Promise<RunCommandResult>;
  /** Side conversations (issue #21): a question on a passage, without touching the thread. */
  startSideConversation(excerpt: string, question: string): Promise<SideConversationView>;
  askSideConversation(id: string, question: string): Promise<SideConversationView>;
  closeSideConversation(id: string): Promise<void>;
  onNetworkActivity(listener: NetworkActivityListener): () => void;
  /** The built-in browser the agent drives (issue #28). */
  getBrowserState(): Promise<BrowserState>;
  browserOpen(url: string): Promise<BrowserState>;
  browserNavigate(action: "back" | "forward" | "reload" | "stop"): Promise<void>;
  /** Where the page is drawn in this window; null hides it. */
  setBrowserBounds(bounds: BrowserBounds | null): Promise<void>;
  onBrowserState(listener: (state: BrowserState) => void): () => void;
  onBrowserActivity(listener: (activity: BrowserActivity) => void): () => void;
  /** Its sign-ins (issue #80): listed, imported from the user's browser, revoked. */
  browserConnections(): Promise<BrowserConnection[]>;
  browserProfiles(): Promise<BrowserProfile[]>;
  browserProfileSites(profileId: string): Promise<BrowserSite[]>;
  browserImport(profileId: string, domains: readonly string[]): Promise<BrowserImportResult>;
  /** One site, or every site when `domain` is null. */
  browserRevoke(domain: string | null): Promise<void>;
  /** The embedded draw.io editor (issue #29). */
  getDrawioState(): Promise<DrawioState>;
  drawioExport(format: DrawioExportFormat): Promise<string>;
  setDrawioBounds(bounds: BrowserBounds | null): Promise<void>;
  onDrawioState(listener: (state: DrawioState) => void): () => void;
  /** The agent opened a diagram: show the editor. */
  onDrawioReveal(listener: () => void): () => void;
  /** The embedded office suite (issue #81). */
  getOfficeEditorState(): Promise<OfficeEditorState>;
  /** Writes the open document as `format` next to it; returns the written file. */
  officeEditorExport(format: OfficeExportFormat): Promise<string>;
  /** Asks the user for a document and opens it; null when cancelled. */
  officeEditorOpen(): Promise<OfficeEditorState | null>;
  setOfficeEditorBounds(bounds: BrowserBounds | null): Promise<void>;
  onOfficeEditorState(listener: (state: OfficeEditorState) => void): () => void;
  /** The agent opened a document: show the editor. */
  onOfficeEditorReveal(listener: () => void): () => void;
  /** Sign-in state (issue #16): providers, status and user; never tokens. */
  getAuthState(): Promise<AuthState>;
  /** Opens the provider's sign-in page in the system browser; resolves when it is done. */
  signIn(providerId: string): Promise<AuthState>;
  cancelSignIn(): Promise<void>;
  signOut(): Promise<AuthState>;
  onAuthStateChanged(listener: (state: AuthState) => void): () => void;
  getSelectedTranscript(): Promise<SelectedTranscriptRecord | null>;
  onSelectedTranscriptChanged(listener: PiDesktopSelectedTranscriptListener): () => void;
  resendSelectedTranscript(): void;
  onExtensionUiChanged(listener: PiDesktopExtensionUiListener): () => void;
  onCommand(listener: (command: PiDesktopCommand) => void): () => void;
  onWorkspacePicked(listener: (workspaceId: string) => void): () => void;
  getPathForFile(file: File): string;
  addWorkspacePath(path: string): Promise<DesktopAppState>;
  listSshHosts(): Promise<string[]>;
  browseSshDirectory(host: string, path: string): Promise<import("./ssh").SshDirectoryListing>;
  /** Settings › SSH: every block of ~/.ssh/config and its includes, and the user's key pairs. */
  getSshConfig(): Promise<import("./ssh").SshConfigState>;
  saveSshHost(host: import("./ssh").SshHostInput): Promise<import("./ssh").SshConfigState>;
  deleteSshHost(alias: string): Promise<import("./ssh").SshConfigState>;
  /** What ssh will really use for a host (`ssh -G`, no connection). */
  sshEffectiveOptions(alias: string): Promise<readonly import("./ssh").SshConfigOption[]>;
  /** Connects once, through the network gateway's check and notice. */
  testSshHost(alias: string): Promise<import("./ssh").SshTestResult>;
  generateSshKey(name: string): Promise<import("./ssh").SshConfigState>;
  pickWorkspace(): Promise<DesktopAppState>;
  selectWorkspace(workspaceId: string): Promise<DesktopAppState>;
  renameWorkspace(workspaceId: string, displayName: string): Promise<DesktopAppState>;
  removeWorkspace(workspaceId: string): Promise<DesktopAppState>;
  reorderWorkspaces(workspaceOrder: readonly string[]): Promise<DesktopAppState>;
  reorderPinnedSessions(pinnedSessionOrder: readonly string[]): Promise<DesktopAppState>;
  openWorkspaceInFinder(workspaceId: string): Promise<void>;
  listEditors(): Promise<DesktopEditorList>;
  setPreferredEditor(editorId: string): Promise<DesktopEditorList>;
  openWorkspaceInEditor(workspaceId: string, editorId: string): Promise<DesktopEditorList>;
  createWorktree(input: CreateWorktreeInput): Promise<DesktopAppState>;
  removeWorktree(input: RemoveWorktreeInput): Promise<DesktopAppState>;
  openSkillInFinder(workspaceId: string, filePath: string): Promise<void>;
  openExtensionInFinder(workspaceId: string, filePath: string): Promise<void>;
  syncCurrentWorkspace(): Promise<DesktopAppState>;
  selectSession(target: WorkspaceSessionTarget): Promise<DesktopAppState>;
  renameSession(target: WorkspaceSessionTarget, title: string): Promise<DesktopAppState>;
  archiveSession(target: WorkspaceSessionTarget): Promise<DesktopAppState>;
  unarchiveSession(target: WorkspaceSessionTarget): Promise<DesktopAppState>;
  markSessionRead(target: WorkspaceSessionTarget): Promise<DesktopAppState>;
  setSessionPinned(target: WorkspaceSessionTarget, pinned: boolean): Promise<DesktopAppState>;
  /** Marks a thread unread, or hides it for a while (issue #86). */
  setSessionMark(
    target: WorkspaceSessionTarget,
    change: ThreadMarkChange,
  ): Promise<DesktopAppState>;
  /** Threads whose title or messages hold the query, every project at once (issue #86). */
  searchSessions(query: string): Promise<readonly SessionSearchHit[]>;
  /** Opens the thread in a window of its own, brought back at the next start (issue #86). */
  openSessionInNewWindow(target: WorkspaceSessionTarget): Promise<void>;
  createSession(input: CreateSessionInput): Promise<DesktopAppState>;
  startThread(input: StartThreadInput): Promise<DesktopAppState>;
  forkThread(input: ForkThreadInput): Promise<DesktopAppState>;
  sendChildThreadFollowUp(input: SendChildThreadFollowUpInput): Promise<DesktopAppState>;
  setChildSupervisionLoop(input: SetChildSupervisionLoopInput): Promise<DesktopAppState>;
  createScheduledTask(input: CreateScheduledTaskInput): Promise<DesktopAppState>;
  updateScheduledTask(id: string, patch: UpdateScheduledTaskInput): Promise<DesktopAppState>;
  deleteScheduledTask(id: string): Promise<DesktopAppState>;
  beginScheduledTaskInterview(): Promise<DesktopAppState>;
  cancelCurrentRun(): Promise<DesktopAppState>;
  setActiveView(view: AppView): Promise<DesktopAppState>;
  setSidebarCollapsed(collapsed: boolean): Promise<DesktopAppState>;
  setThreadGrouping(grouping: ThreadGrouping): Promise<DesktopAppState>;
  /** Projects (issue #19): group workspaces, wherever they are on disk. */
  createProject(name: string, workspaceIds?: readonly string[]): Promise<DesktopAppState>;
  renameProject(projectId: string, name: string): Promise<DesktopAppState>;
  deleteProject(projectId: string): Promise<DesktopAppState>;
  /** Attaches a workspace to a project, or detaches it with null. */
  setWorkspaceProject(workspaceId: string, projectId: string | null): Promise<DesktopAppState>;
  setWorkspaceCollapsed(workspaceId: string, collapsed: boolean): Promise<DesktopAppState>;
  refreshRuntime(workspaceId?: string): Promise<DesktopAppState>;
  setModelSettingsScopeMode(mode: ModelSettingsScopeMode): Promise<DesktopAppState>;
  setDefaultModel(workspaceId: string, provider: string, modelId: string): Promise<DesktopAppState>;
  setDefaultThinkingLevel(
    workspaceId: string,
    thinkingLevel: RuntimeSettingsSnapshot["defaultThinkingLevel"],
  ): Promise<DesktopAppState>;
  setSessionModel(
    workspaceId: string,
    sessionId: string,
    provider: string,
    modelId: string,
  ): Promise<DesktopAppState>;
  setSessionThinkingLevel(
    workspaceId: string,
    sessionId: string,
    thinkingLevel: NonNullable<RuntimeSettingsSnapshot["defaultThinkingLevel"]>,
  ): Promise<DesktopAppState>;
  loginProvider(workspaceId: string, providerId: string): Promise<DesktopAppState>;
  logoutProvider(workspaceId: string, providerId: string): Promise<DesktopAppState>;
  setProviderApiKey(
    workspaceId: string,
    providerId: string,
    apiKey: string,
  ): Promise<DesktopAppState>;
  listCustomProviders(): Promise<readonly CustomProviderConfig[]>;
  setCustomProvider(workspaceId: string, config: CustomProviderConfig): Promise<DesktopAppState>;
  deleteCustomProvider(workspaceId: string, providerId: string): Promise<DesktopAppState>;
  probeCustomProviderModels(input: CustomProviderProbeInput): Promise<CustomProviderProbeResult>;
  /** Spend and budget of the custom endpoints' keys, when their gateway reports them (#58). */
  getProviderBudgets(): Promise<readonly ProviderBudget[]>;
  setEnableSkillCommands(workspaceId: string, enabled: boolean): Promise<DesktopAppState>;
  setScopedModelPatterns(
    workspaceId: string,
    patterns: readonly string[],
  ): Promise<DesktopAppState>;
  setSkillEnabled(
    workspaceId: string,
    filePath: string,
    enabled: boolean,
  ): Promise<DesktopAppState>;
  setExtensionEnabled(
    workspaceId: string,
    filePath: string,
    enabled: boolean,
  ): Promise<DesktopAppState>;
  listMcpServers(workspaceId: string): Promise<McpServersSnapshot>;
  addMcpServer(workspaceId: string, server: NewMcpServerInput): Promise<DesktopAppState>;
  removeMcpServer(workspaceId: string, name: string): Promise<DesktopAppState>;
  setMcpServerEnabled(
    workspaceId: string,
    scope: McpServerScope,
    name: string,
    enabled: boolean,
  ): Promise<DesktopAppState>;
  setCodemodeAlwaysOn(workspaceId: string, alwaysOn: boolean): Promise<DesktopAppState>;
  respondToHostUiRequest(
    workspaceId: string,
    sessionId: string,
    response:
      | { readonly requestId: string; readonly value: string }
      | { readonly requestId: string; readonly confirmed: boolean }
      | { readonly requestId: string; readonly cancelled: true },
  ): Promise<DesktopAppState>;
  setNotificationPreferences(
    preferences: Partial<NotificationPreferences>,
  ): Promise<DesktopAppState>;
  setIntegratedTerminalShell(shell: string): Promise<DesktopAppState>;
  setEnableTransparency(enabled: boolean): Promise<DesktopAppState>;
  setThemePresetId(presetId: ThemePresetId): Promise<DesktopAppState>;
  setAppearance(appearance: AppearanceState): Promise<DesktopAppState>;
  setShortcuts(shortcuts: ShortcutBindings): Promise<DesktopAppState>;
  ensureTerminalPanel(
    workspaceId: string,
    terminalScopeId: string,
    size?: Partial<TerminalSize>,
  ): Promise<TerminalPanelSnapshot>;
  createTerminalSession(
    workspaceId: string,
    terminalScopeId: string,
    size?: Partial<TerminalSize>,
  ): Promise<TerminalPanelSnapshot>;
  setActiveTerminalSession(
    workspaceId: string,
    terminalScopeId: string,
    terminalId: string,
  ): Promise<TerminalPanelSnapshot>;
  writeTerminal(terminalId: string, data: string): Promise<void>;
  resizeTerminal(terminalId: string, size: TerminalSize): Promise<void>;
  restartTerminalSession(
    terminalId: string,
    size?: Partial<TerminalSize>,
  ): Promise<TerminalPanelSnapshot>;
  closeTerminalSession(terminalId: string): Promise<TerminalPanelSnapshot | null>;
  setTerminalTitle(terminalId: string, title: string): Promise<void>;
  setTerminalFocused(focused: boolean): Promise<void>;
  setSidePanelFocused(focused: boolean): Promise<void>;
  /** While true, main lets every key reach the page so Settings can record a new shortcut. */
  setShortcutCapture(active: boolean): Promise<void>;
  onTerminalData(listener: (event: TerminalDataEvent) => void): () => void;
  onTerminalExit(listener: (event: TerminalExitEvent) => void): () => void;
  onTerminalError(listener: (event: TerminalErrorEvent) => void): () => void;
  getNotificationPermissionStatus(): Promise<DesktopNotificationPermissionStatus>;
  requestNotificationPermission(): Promise<DesktopNotificationPermissionStatus>;
  openSystemNotificationSettings(): Promise<void>;
  onNotificationPermissionStatusChanged(
    callback: (status: DesktopNotificationPermissionStatus) => void,
  ): () => void;
  pickComposerAttachments(): Promise<DesktopAppState>;
  addComposerAttachments(attachments: readonly ComposerAttachment[]): Promise<DesktopAppState>;
  removeComposerAttachment(attachmentId: string): Promise<DesktopAppState>;
  editQueuedComposerMessage(messageId: string, currentDraft?: string): Promise<DesktopAppState>;
  cancelQueuedComposerEdit(): Promise<DesktopAppState>;
  removeQueuedComposerMessage(messageId: string): Promise<DesktopAppState>;
  steerQueuedComposerMessage(messageId: string): Promise<DesktopAppState>;
  persistComposerDraft(input: {
    readonly target: SessionRef;
    readonly draft: string;
  }): Promise<void>;
  /** Saves the draft typed in `target`, even if another task is selected by the time it lands. */
  updateComposerDraft(composerDraft: string, target: SessionRef): Promise<DesktopAppState>;
  /**
   * Runs `handler` when the window is about to close or the app to quit; it should resolve
   * once the debounced draft has been saved. Main waits a bounded time for it.
   */
  onPendingComposerDraftFlush(handler: () => Promise<void>): () => void;
  submitComposer(
    text: string,
    options?: { readonly deliverAs?: "steer" | "followUp" },
  ): Promise<DesktopAppState>;
  getSessionTree(target: WorkspaceSessionTarget): Promise<SessionTreeSnapshot>;
  /** The context panel (issue #82): its parts, the raw request (secrets masked), its export. */
  getSessionContext(target: WorkspaceSessionTarget): Promise<SessionContextDetails>;
  /** Saves the context as JSON where the user chooses; null when they cancel. */
  exportSessionContext(target: WorkspaceSessionTarget): Promise<string | null>;
  compactSessionInBackground(target: WorkspaceSessionTarget): Promise<void>;
  /** Per-turn usage for the conversation's navigation markers (issue #24). */
  getTurnStats(target: WorkspaceSessionTarget): Promise<readonly SessionTurnStats[]>;
  navigateSessionTree(
    target: WorkspaceSessionTarget,
    targetId: string,
    options?: NavigateSessionTreeOptions,
  ): Promise<{ readonly state: DesktopAppState; readonly result: NavigateSessionTreeResult }>;
  listWorkspaceFiles(
    workspaceId: string,
    options?: { readonly force?: boolean },
  ): Promise<string[]>;
  readWorkspaceFile(workspaceId: string, filePath: string): Promise<WorkspaceFilePreview>;
  revealWorkspaceFile(workspaceId: string, filePath: string): Promise<void>;
  getChangedFiles(workspaceId: string): Promise<ChangedFilesResult>;
  getFileDiff(workspaceId: string, filePath: string): Promise<string>;
  stageFile(workspaceId: string, filePath: string, stagingSourcePath?: string): Promise<void>;
  onExtensionViewOpenFile(listener: (event: ExtensionViewOpenFile) => void): () => void;
  /** Runs a card button's action for its thread, which must be the window's selected one. */
  runExtensionAction(request: ExtensionActionRequest): Promise<ExtensionActionEffect | null>;
  listExtensionViews(target: SessionRef): Promise<readonly DesktopExtensionViewInfo[]>;
  openExtensionView(input: OpenExtensionViewInput): Promise<ExtensionViewConnection>;
  sendExtensionViewMessage(input: ExtensionViewMessage): Promise<void>;
  closeExtensionView(connectionId: string): Promise<void>;
  onExtensionViewMessage(listener: (event: ExtensionViewMessage) => void): () => void;
  onExtensionViewCatalogChanged(listener: (event: ExtensionViewCatalogChange) => void): () => void;
  getTurnChanges(input: TurnChangesInput): Promise<TurnChangesResult>;
  getReview(input: GetReviewInput): Promise<ReviewResult>;
  getReviewFile(input: ReviewFileInput): Promise<ReviewFileResult>;
  setReviewFileReviewed(input: SetReviewFileReviewedInput): Promise<SetReviewFileReviewedResult>;
  changeReviewFileStage(input: ChangeReviewFileStageInput): Promise<ChangeReviewFileStageResult>;
  toggleWindowMaximize(): Promise<void>;
  minimizeWindow(): void;
  closeWindow(): void;
  openExternal(url: string): Promise<void>;
  getThemeMode(): Promise<"system" | "light" | "dark">;
  getResolvedTheme(): Promise<"light" | "dark">;
  setThemeMode(mode: "system" | "light" | "dark"): Promise<DesktopAppState>;
  onThemeChanged(callback: (theme: "light" | "dark") => void): () => void;
  /** The window came back to the foreground, so outside changes (edits, git) may need rereading. */
  onWindowFocused(listener: () => void): () => void;
  relaunchApplication(): Promise<void>;
}
