import type { SessionSearchHit } from "../contracts/session-search";
import type { ThreadMarkChange } from "../contracts/thread-marks";
import type {
  AssistantCatalog,
  AssistantDefinition,
  AssistantTrialResult,
  AssistantVersionInfo,
  AssistantWorkshopState,
} from "../contracts/assistants";
import type {
  MissionDefinition,
  MissionReactionInput,
  MissionRun,
  MissionsState,
} from "../contracts/missions";
import type { WatchSummary } from "../contracts/watches";
import type { DictationAvailability, DictationEvent } from "../contracts/dictation";
import type { SpeechAudio, SpeechAvailability } from "../contracts/speech";
import type { Lesson, LessonUpdate, NotebookState } from "../contracts/notebooks";
import type { PackagePreview, PackageSource, PackagesState } from "../contracts/packages";
import type {
  CalendarEvent,
  MailDraft,
  MailFolder,
  MailListOptions,
  MailMessage,
  MailState,
  MailSummary,
} from "../contracts/mail";
import type { BuiltinPackageId } from "../contracts/features";
import type { AppearanceState } from "../contracts/appearance";
import type { ShortcutBindings } from "../contracts/shortcuts";
import type { VaultState } from "../contracts/vault";
import type { SshConfigOption, SshConfigState, SshTestResult } from "../contracts/ssh";
import type {
  AppConfigCheck,
  AppConfigState,
  AppFeatures,
  DesktopToolStatus,
  SandboxStatus,
} from "../contracts/app-config";
import type { AboutInfo, AppUpdateState, UsageReport } from "../contracts/account";
import type { AuditEvent, AuditQuery, AuditState } from "../contracts/audit";
import type { ApprovalMode, ApprovalModeState } from "../contracts/approvals";
import type { AuthState } from "../contracts/auth";
import type { SideConversationView } from "../contracts/side-conversation";
import type { RunCommandResult } from "../contracts/run-command";
import type { ManagedSettingView } from "../contracts/managed-settings";
import type { DesktopUser } from "../contracts/user";
import type {
  ExtensionViewOpenFile,
  DesktopExtensionViewInfo,
  OpenExtensionViewInput,
  ExtensionViewConnection,
  ExtensionViewMessage,
  ExtensionViewCatalogChange,
} from "../contracts/extension-views";
import type { NetworkActivityEvent, NetworkActivityListener } from "../contracts/network";
import type {
  BrowserActivity,
  BrowserBounds,
  BrowserConnection,
  BrowserImportResult,
  BrowserProfile,
  BrowserSite,
  BrowserState,
} from "../contracts/browser";
import type { DrawioExportFormat, DrawioState } from "../contracts/drawio";
import type { OfficeEditorState, OfficeExportFormat } from "../contracts/office-editor";
import { contextBridge, ipcRenderer, webUtils } from "electron";
import { PRELOAD_DEV_RELOAD_MARKER } from "./dev-reload-preload-probe";
import {
  createDesktopCommandSubscription,
  desktopIpc,
  drawWindowControlsArgument,
  uiLocaleArgumentPrefix,
  type PiDesktopApi,
  type CustomProviderConfig,
  type CustomProviderProbeInput,
  type CustomProviderModelDetails,
  type ProviderBudget,
  type CustomProviderProbeResult,
  type McpServerScope,
  type McpServersSnapshot,
  type NewMcpServerInput,
  type ChangedFilesResult,
  type DesktopNotificationPermissionStatus,
  type WorkspaceFilePreview,
  type PiDesktopCommand,
  type PiDesktopStateListener,
  type PiDesktopStatePush,
  type PiDesktopSelectedTranscriptListener,
  type TerminalDataEvent,
  type TerminalErrorEvent,
  type TerminalExitEvent,
  type TerminalPanelSnapshot,
  type TerminalSize,
  type BackgroundTasksState,
} from "../contracts/ipc";
import type { ExtensionActionEffect, ExtensionActionRequest } from "../contracts/extension-actions";
import type { DesktopEditorList } from "../contracts/editors";
import type { SaveTaskWorkbenchTemplateInput, TaskWorkbenchTemplate } from "../contracts/workbench";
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
} from "../contracts/review";
import type { SessionRef } from "@jarvis/session-driver/types";
import type {
  NavigateSessionTreeOptions,
  NavigateSessionTreeResult,
  SessionTreeSnapshot,
} from "@jarvis/session-driver/types";
import type {
  HostUiResponse,
  SessionContextDetails,
  SessionTurnStats,
} from "@jarvis/session-driver";
import type { RuntimeSettingsSnapshot } from "@jarvis/session-driver/runtime-types";
import type {
  AppView,
  ComposerAttachment,
  CreateSessionInput,
  CreateWorktreeInput,
  DesktopAppState,
  ForkThreadInput,
  NotificationPreferences,
  RemoveWorktreeInput,
  SendChildThreadFollowUpInput,
  SetChildSupervisionLoopInput,
  SelectedTranscriptRecord,
  SessionExtensionUiUpdate,
  StartThreadInput,
  ThemePresetId,
  ThreadGrouping,
  WorkspaceSessionTarget,
  CreateScheduledTaskInput,
  UpdateScheduledTaskInput,
} from "../contracts/desktop-state";

const devReloadMarkersEnabled = process.env.PI_APP_DEV_RELOAD_MARKERS === "1";

function resolveDevReloadMarkers() {
  if (!devReloadMarkersEnabled) {
    return undefined;
  }

  return {
    preload: PRELOAD_DEV_RELOAD_MARKER,
  };
}

const devReloadMarkers = resolveDevReloadMarkers();

if (devReloadMarkers) {
  contextBridge.exposeInMainWorld("__piDevReloadHost", devReloadMarkers);
}

function subscribeIpc<T>(channel: string, listener: (payload: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, payload: T) => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

const pendingDraftFlushHandlers = new Set<() => Promise<void>>();
ipcRenderer.on(desktopIpc.flushPendingComposerDraft, (_event, requestId: number) => {
  // Always acknowledge, even with no handler, so main never waits out its bound needlessly.
  void Promise.allSettled([...pendingDraftFlushHandlers].map((handler) => handler()))
    .then(() => ipcRenderer.invoke(desktopIpc.pendingComposerDraftFlushed, requestId))
    .catch((error: unknown) => {
      console.error("[preload] pending draft flush acknowledgement failed", error);
    });
});

const appCommands = createDesktopCommandSubscription();
ipcRenderer.on(desktopIpc.appCommand, (_event, command: PiDesktopCommand) => {
  appCommands.deliver(command);
});

contextBridge.exposeInMainWorld("piApp", {
  platform: process.platform,
  drawsWindowControls: process.argv.includes(drawWindowControlsArgument),
  uiLocale: process.argv
    .find((argument) => argument.startsWith(uiLocaleArgumentPrefix))
    ?.slice(uiLocaleArgumentPrefix.length),
  versions: process.versions,
  ping: () => ipcRenderer.invoke(desktopIpc.ping) as Promise<string>,
  getState: () => ipcRenderer.invoke(desktopIpc.stateRequest) as Promise<DesktopAppState>,
  getTaskWorkbenchTemplate: (target: SessionRef) =>
    ipcRenderer.invoke(
      desktopIpc.getTaskWorkbenchTemplate,
      target,
    ) as Promise<TaskWorkbenchTemplate | null>,
  saveTaskWorkbenchTemplate: (input: SaveTaskWorkbenchTemplateInput) =>
    ipcRenderer.invoke(desktopIpc.saveTaskWorkbenchTemplate, input) as Promise<void>,
  listExtensionViews: (target: SessionRef) =>
    ipcRenderer.invoke(desktopIpc.listExtensionViews, target) as Promise<
      readonly DesktopExtensionViewInfo[]
    >,
  openExtensionView: (input: OpenExtensionViewInput) =>
    ipcRenderer.invoke(desktopIpc.openExtensionView, input) as Promise<ExtensionViewConnection>,
  sendExtensionViewMessage: (input: ExtensionViewMessage) =>
    ipcRenderer.invoke(desktopIpc.sendExtensionViewMessage, input) as Promise<void>,
  closeExtensionView: (connectionId: string) =>
    ipcRenderer.invoke(desktopIpc.closeExtensionView, connectionId) as Promise<void>,
  onExtensionViewMessage: (listener: (event: ExtensionViewMessage) => void) =>
    subscribeIpc(desktopIpc.extensionViewMessage, listener),
  onExtensionViewCatalogChanged: (listener: (event: ExtensionViewCatalogChange) => void) =>
    subscribeIpc(desktopIpc.extensionViewCatalogChanged, listener),
  onExtensionViewOpenFile: (listener: (event: ExtensionViewOpenFile) => void) =>
    subscribeIpc(desktopIpc.extensionViewOpenFile, listener),
  runExtensionAction: (request: ExtensionActionRequest) =>
    ipcRenderer.invoke(
      desktopIpc.runExtensionAction,
      request,
    ) as Promise<ExtensionActionEffect | null>,
  getTurnChanges: (input: TurnChangesInput) =>
    ipcRenderer.invoke(desktopIpc.getTurnChanges, input) as Promise<TurnChangesResult>,
  getReview: (input: GetReviewInput) =>
    ipcRenderer.invoke(desktopIpc.getReview, input) as Promise<ReviewResult>,
  getReviewFile: (input: ReviewFileInput) =>
    ipcRenderer.invoke(desktopIpc.getReviewFile, input) as Promise<ReviewFileResult>,
  setReviewFileReviewed: (input: SetReviewFileReviewedInput) =>
    ipcRenderer.invoke(
      desktopIpc.setReviewFileReviewed,
      input,
    ) as Promise<SetReviewFileReviewedResult>,
  changeReviewFileStage: (input: ChangeReviewFileStageInput) =>
    ipcRenderer.invoke(
      desktopIpc.changeReviewFileStage,
      input,
    ) as Promise<ChangeReviewFileStageResult>,
  getVault: () => ipcRenderer.invoke(desktopIpc.getVault) as Promise<VaultState>,
  setVaultSecret: (name: string, value: string) =>
    ipcRenderer.invoke(desktopIpc.setVaultSecret, name, value) as Promise<VaultState>,
  deleteVaultSecret: (name: string) =>
    ipcRenderer.invoke(desktopIpc.deleteVaultSecret, name) as Promise<VaultState>,
  revokeSecretGrant: (secret: string, scope: string, target: string) =>
    ipcRenderer.invoke(desktopIpc.revokeSecretGrant, secret, scope, target) as Promise<VaultState>,
  getManagedSettings: () =>
    ipcRenderer.invoke(desktopIpc.getManagedSettings) as Promise<readonly ManagedSettingView[]>,
  setManagedSetting: (key: string, value: unknown) =>
    ipcRenderer.invoke(desktopIpc.setManagedSetting, key, value) as Promise<
      readonly ManagedSettingView[]
    >,
  getPackages: () => ipcRenderer.invoke(desktopIpc.getPackages) as Promise<PackagesState>,
  preparePackage: (source: PackageSource) =>
    ipcRenderer.invoke(desktopIpc.preparePackage, source) as Promise<PackagePreview>,
  choosePackage: (kind: "folder" | "archive") =>
    ipcRenderer.invoke(desktopIpc.choosePackage, kind) as Promise<PackagePreview | null>,
  installSuggestedPackage: (id: string) =>
    ipcRenderer.invoke(desktopIpc.installSuggestedPackage, id) as Promise<PackagesState>,
  removeSuggestedPackage: (id: string) =>
    ipcRenderer.invoke(desktopIpc.removeSuggestedPackage, id) as Promise<PackagesState>,
  installCatalogMcpServer: (id: string, secrets: Readonly<Record<string, string>>) =>
    ipcRenderer.invoke(desktopIpc.installCatalogMcpServer, {
      id,
      secrets,
    }) as Promise<PackagesState>,
  removeCatalogMcpServer: (id: string) =>
    ipcRenderer.invoke(desktopIpc.removeCatalogMcpServer, id) as Promise<PackagesState>,
  installPackage: (token: string, workspaceId: string, everywhere: boolean) =>
    ipcRenderer.invoke(desktopIpc.installPackage, {
      token,
      workspaceId,
      everywhere,
    }) as Promise<PackagesState>,
  discardPackage: (token: string) =>
    ipcRenderer.invoke(desktopIpc.discardPackage, token) as Promise<void>,
  removePackage: (path: string) =>
    ipcRenderer.invoke(desktopIpc.removePackage, path) as Promise<PackagesState>,
  setPackageActive: (
    path: string,
    target: { readonly workspaceId: string; readonly everywhere: boolean },
    active: boolean,
  ) =>
    ipcRenderer.invoke(desktopIpc.setPackageActive, {
      path,
      target,
      active,
    }) as Promise<PackagesState>,
  setBuiltinPackageEnabled: (id: BuiltinPackageId, enabled: boolean) =>
    ipcRenderer.invoke(
      desktopIpc.setBuiltinPackageEnabled,
      id,
      enabled,
    ) as Promise<DesktopAppState>,
  getAppConfig: () => ipcRenderer.invoke(desktopIpc.getAppConfig) as Promise<AppConfigState>,
  checkAppConfig: (text: string) =>
    ipcRenderer.invoke(desktopIpc.checkAppConfig, text) as Promise<AppConfigCheck>,
  saveAppConfig: (text: string) =>
    ipcRenderer.invoke(desktopIpc.saveAppConfig, text) as Promise<AppConfigState>,
  restartApp: () => ipcRenderer.invoke(desktopIpc.restartApp) as Promise<void>,
  getAppFeatures: () => ipcRenderer.invoke(desktopIpc.getAppFeatures) as Promise<AppFeatures>,
  getUsageReport: () => ipcRenderer.invoke(desktopIpc.getUsageReport) as Promise<UsageReport>,
  getAboutInfo: () => ipcRenderer.invoke(desktopIpc.getAboutInfo) as Promise<AboutInfo>,
  getAppUpdateState: () =>
    ipcRenderer.invoke(desktopIpc.getAppUpdateState) as Promise<AppUpdateState>,
  checkAppUpdate: () => ipcRenderer.invoke(desktopIpc.checkAppUpdate) as Promise<AppUpdateState>,
  installAppUpdate: () =>
    ipcRenderer.invoke(desktopIpc.installAppUpdate) as Promise<AppUpdateState>,
  onAppUpdateChanged: (callback: (state: AppUpdateState) => void) => {
    const handler = (_event: unknown, state: AppUpdateState) => callback(state);
    ipcRenderer.on(desktopIpc.appUpdateChanged, handler);
    return () => {
      ipcRenderer.removeListener(desktopIpc.appUpdateChanged, handler);
    };
  },
  takeReleaseNotice: () => ipcRenderer.invoke(desktopIpc.takeReleaseNotice) as Promise<boolean>,
  getAuditState: () => ipcRenderer.invoke(desktopIpc.getAuditState) as Promise<AuditState>,
  getAssistants: (sessionId?: string) =>
    ipcRenderer.invoke(desktopIpc.getAssistants, sessionId) as Promise<AssistantCatalog>,
  getAssistantWorkshop: () =>
    ipcRenderer.invoke(desktopIpc.getAssistantWorkshop) as Promise<AssistantWorkshopState>,
  getAssistantHistory: (id: string) =>
    ipcRenderer.invoke(desktopIpc.getAssistantHistory, id) as Promise<
      readonly AssistantVersionInfo[]
    >,
  getAssistantVersion: (id: string, version: number) =>
    ipcRenderer.invoke(desktopIpc.getAssistantVersion, id, version) as Promise<AssistantDefinition>,
  saveAssistant: (definition: unknown) =>
    ipcRenderer.invoke(desktopIpc.saveAssistant, definition) as Promise<AssistantDefinition>,
  removeAssistant: (id: string) =>
    ipcRenderer.invoke(desktopIpc.removeAssistant, id) as Promise<void>,
  discardAssistantDraft: (id: string) =>
    ipcRenderer.invoke(desktopIpc.discardAssistantDraft, id) as Promise<void>,
  restoreAssistantVersion: (id: string, version: number) =>
    ipcRenderer.invoke(
      desktopIpc.restoreAssistantVersion,
      id,
      version,
    ) as Promise<AssistantDefinition>,
  exportAssistant: (id: string) =>
    ipcRenderer.invoke(desktopIpc.exportAssistant, id) as Promise<string | null>,
  importAssistants: () =>
    ipcRenderer.invoke(desktopIpc.importAssistants) as Promise<readonly AssistantDefinition[]>,
  runAssistantTrial: (definition: unknown, request: string) =>
    ipcRenderer.invoke(
      desktopIpc.runAssistantTrial,
      definition,
      request,
    ) as Promise<AssistantTrialResult>,
  getMissions: () => ipcRenderer.invoke(desktopIpc.getMissions) as Promise<MissionsState>,
  saveMission: (id: string | null, mission: unknown) =>
    ipcRenderer.invoke(desktopIpc.saveMission, { id, mission }) as Promise<MissionDefinition>,
  setMissionStatus: (id: string, status: "active" | "paused") =>
    ipcRenderer.invoke(desktopIpc.setMissionStatus, { id, status }) as Promise<void>,
  removeMission: (id: string) => ipcRenderer.invoke(desktopIpc.removeMission, id) as Promise<void>,
  runMission: (id: string) => ipcRenderer.invoke(desktopIpc.runMission, id) as Promise<MissionRun>,
  reactToMissionRun: (reaction: MissionReactionInput) =>
    ipcRenderer.invoke(desktopIpc.reactToMissionRun, reaction) as Promise<void>,
  chooseMissionFolder: () =>
    ipcRenderer.invoke(desktopIpc.chooseMissionFolder) as Promise<string | null>,
  onMissionsChanged: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on(desktopIpc.missionsChanged, handler);
    return () => {
      ipcRenderer.removeListener(desktopIpc.missionsChanged, handler);
    };
  },
  getWatches: () => ipcRenderer.invoke(desktopIpc.getWatches) as Promise<readonly WatchSummary[]>,
  stopWatch: (id: string) => ipcRenderer.invoke(desktopIpc.stopWatch, id) as Promise<void>,
  onWatchesChanged: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on(desktopIpc.watchesChanged, handler);
    return () => {
      ipcRenderer.removeListener(desktopIpc.watchesChanged, handler);
    };
  },
  getNotebook: () => ipcRenderer.invoke(desktopIpc.getNotebook) as Promise<NotebookState>,
  updateLesson: (update: LessonUpdate) =>
    ipcRenderer.invoke(desktopIpc.updateLesson, update) as Promise<void>,
  addLesson: (assistantId: string, text: string) =>
    ipcRenderer.invoke(desktopIpc.addLesson, { assistantId, text }) as Promise<Lesson>,
  mergeNotebook: (assistantId: string) =>
    ipcRenderer.invoke(desktopIpc.mergeNotebook, assistantId) as Promise<void>,
  onNotebookChanged: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on(desktopIpc.notebookChanged, handler);
    return () => {
      ipcRenderer.removeListener(desktopIpc.notebookChanged, handler);
    };
  },
  getApprovalMode: (target: WorkspaceSessionTarget) =>
    ipcRenderer.invoke(desktopIpc.getApprovalMode, target) as Promise<ApprovalModeState>,
  setApprovalMode: (target: WorkspaceSessionTarget, mode: ApprovalMode) =>
    ipcRenderer.invoke(desktopIpc.setApprovalMode, target, mode) as Promise<ApprovalModeState>,
  queryAudit: (query: AuditQuery) =>
    ipcRenderer.invoke(desktopIpc.queryAudit, query) as Promise<readonly AuditEvent[]>,
  exportAudit: (query: AuditQuery, format: "jsonl" | "csv") =>
    ipcRenderer.invoke(desktopIpc.exportAudit, query, format) as Promise<boolean>,
  getSandboxStatus: () => ipcRenderer.invoke(desktopIpc.getSandboxStatus) as Promise<SandboxStatus>,
  getDesktopTools: () =>
    ipcRenderer.invoke(desktopIpc.getDesktopTools) as Promise<readonly DesktopToolStatus[]>,
  chooseSandboxFolder: () =>
    ipcRenderer.invoke(desktopIpc.chooseSandboxFolder) as Promise<string | null>,
  getDictation: () => ipcRenderer.invoke(desktopIpc.getDictation) as Promise<DictationAvailability>,
  startDictation: () => ipcRenderer.invoke(desktopIpc.dictationStart) as Promise<string>,
  sendDictationAudio: (id: string, pcm: Uint8Array) =>
    ipcRenderer.send(desktopIpc.dictationAudio, id, pcm),
  stopDictation: (id: string) => ipcRenderer.send(desktopIpc.dictationStop, id),
  cancelDictation: (id: string) => ipcRenderer.send(desktopIpc.dictationCancel, id),
  onDictationEvent: (listener: (event: DictationEvent) => void) => {
    const handle = (_event: Electron.IpcRendererEvent, event: DictationEvent) => listener(event);
    ipcRenderer.on(desktopIpc.dictationEvent, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.dictationEvent, handle);
    };
  },
  getSpeech: () => ipcRenderer.invoke(desktopIpc.getSpeech) as Promise<SpeechAvailability>,
  synthesizeSpeech: (text: string) =>
    ipcRenderer.invoke(desktopIpc.speechSynthesize, text) as Promise<SpeechAudio>,
  cancelSpeech: () => ipcRenderer.send(desktopIpc.speechCancel),
  getBackgroundTasks: () =>
    ipcRenderer.invoke(desktopIpc.getBackgroundTasks) as Promise<BackgroundTasksState>,
  getMailState: () => ipcRenderer.invoke(desktopIpc.mailState) as Promise<MailState>,
  listMailFolders: () => ipcRenderer.invoke(desktopIpc.mailFolders) as Promise<MailFolder[]>,
  listMail: (options: MailListOptions) =>
    ipcRenderer.invoke(desktopIpc.mailList, options) as Promise<MailSummary[]>,
  readMail: (folder: string, uid: number) =>
    ipcRenderer.invoke(desktopIpc.mailRead, folder, uid) as Promise<MailMessage>,
  saveMailDraft: (draft: MailDraft) =>
    ipcRenderer.invoke(desktopIpc.mailSaveDraft, draft) as Promise<string>,
  sendMail: (draft: MailDraft) => ipcRenderer.invoke(desktopIpc.mailSend, draft) as Promise<string>,
  listCalendarEvents: (from: string, to: string) =>
    ipcRenderer.invoke(desktopIpc.mailEvents, from, to) as Promise<CalendarEvent[]>,
  openInThunderbird: (messageId?: string) =>
    ipcRenderer.invoke(desktopIpc.mailOpenThunderbird, messageId) as Promise<void>,
  chooseOfficeProgram: () =>
    ipcRenderer.invoke(desktopIpc.chooseOfficeProgram) as Promise<string | null>,
  runProposedCommand: (workspaceId: string, command: string) =>
    ipcRenderer.invoke(
      desktopIpc.runProposedCommand,
      workspaceId,
      command,
    ) as Promise<RunCommandResult>,
  startSideConversation: (excerpt: string, question: string) =>
    ipcRenderer.invoke(
      desktopIpc.startSideConversation,
      excerpt,
      question,
    ) as Promise<SideConversationView>,
  askSideConversation: (id: string, question: string) =>
    ipcRenderer.invoke(
      desktopIpc.askSideConversation,
      id,
      question,
    ) as Promise<SideConversationView>,
  closeSideConversation: (id: string) =>
    ipcRenderer.invoke(desktopIpc.closeSideConversation, id) as Promise<void>,
  setUiLocale: (locale: string) =>
    ipcRenderer.invoke(desktopIpc.setUiLocale, locale) as Promise<void>,
  getCurrentUser: () =>
    ipcRenderer.invoke(desktopIpc.getCurrentUser) as Promise<DesktopUser | undefined>,
  getNetworkActivity: () =>
    ipcRenderer.invoke(desktopIpc.getNetworkActivity) as Promise<readonly NetworkActivityEvent[]>,
  getAuthState: () => ipcRenderer.invoke(desktopIpc.getAuthState) as Promise<AuthState>,
  signIn: (providerId: string) =>
    ipcRenderer.invoke(desktopIpc.signIn, providerId) as Promise<AuthState>,
  cancelSignIn: () => ipcRenderer.invoke(desktopIpc.cancelSignIn) as Promise<void>,
  signOut: () => ipcRenderer.invoke(desktopIpc.signOut) as Promise<AuthState>,
  onAuthStateChanged: (listener: (state: AuthState) => void) => {
    const handle = (_event: Electron.IpcRendererEvent, state: AuthState) => listener(state);
    ipcRenderer.on(desktopIpc.authStateChanged, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.authStateChanged, handle);
    };
  },
  getBrowserState: () => ipcRenderer.invoke(desktopIpc.getBrowserState) as Promise<BrowserState>,
  browserOpen: (url: string) =>
    ipcRenderer.invoke(desktopIpc.browserOpen, url) as Promise<BrowserState>,
  browserNavigate: (action: "back" | "forward" | "reload" | "stop") =>
    ipcRenderer.invoke(desktopIpc.browserNavigate, action) as Promise<void>,
  setBrowserBounds: (bounds: BrowserBounds | null) =>
    ipcRenderer.invoke(desktopIpc.setBrowserBounds, bounds) as Promise<void>,
  browserConnections: () =>
    ipcRenderer.invoke(desktopIpc.browserConnections) as Promise<BrowserConnection[]>,
  browserProfiles: () =>
    ipcRenderer.invoke(desktopIpc.browserProfiles) as Promise<BrowserProfile[]>,
  browserProfileSites: (profileId: string) =>
    ipcRenderer.invoke(desktopIpc.browserProfileSites, profileId) as Promise<BrowserSite[]>,
  browserImport: (profileId: string, domains: readonly string[]) =>
    ipcRenderer.invoke(
      desktopIpc.browserImport,
      profileId,
      domains,
    ) as Promise<BrowserImportResult>,
  browserRevoke: (domain: string | null) =>
    ipcRenderer.invoke(desktopIpc.browserRevoke, domain) as Promise<void>,
  onBrowserState: (listener: (state: BrowserState) => void) => {
    const handle = (_event: Electron.IpcRendererEvent, state: BrowserState) => listener(state);
    ipcRenderer.on(desktopIpc.browserState, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.browserState, handle);
    };
  },
  onBrowserActivity: (listener: (activity: BrowserActivity) => void) => {
    const handle = (_event: Electron.IpcRendererEvent, activity: BrowserActivity) =>
      listener(activity);
    ipcRenderer.on(desktopIpc.browserActivity, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.browserActivity, handle);
    };
  },
  getDrawioState: () => ipcRenderer.invoke(desktopIpc.getDrawioState) as Promise<DrawioState>,
  getOfficeEditorState: () =>
    ipcRenderer.invoke(desktopIpc.getOfficeEditorState) as Promise<OfficeEditorState>,
  officeEditorExport: (format: OfficeExportFormat) =>
    ipcRenderer.invoke(desktopIpc.officeEditorExport, format) as Promise<string>,
  officeEditorOpen: () =>
    ipcRenderer.invoke(desktopIpc.officeEditorOpen) as Promise<OfficeEditorState | null>,
  setOfficeEditorBounds: (bounds: BrowserBounds | null) =>
    ipcRenderer.invoke(desktopIpc.setOfficeEditorBounds, bounds) as Promise<void>,
  onOfficeEditorState: (listener: (state: OfficeEditorState) => void) => {
    const handle = (_event: Electron.IpcRendererEvent, state: OfficeEditorState) => listener(state);
    ipcRenderer.on(desktopIpc.officeEditorState, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.officeEditorState, handle);
    };
  },
  onOfficeEditorReveal: (listener: () => void) => {
    const handle = () => listener();
    ipcRenderer.on(desktopIpc.officeEditorReveal, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.officeEditorReveal, handle);
    };
  },
  drawioExport: (format: DrawioExportFormat) =>
    ipcRenderer.invoke(desktopIpc.drawioExport, format) as Promise<string>,
  setDrawioBounds: (bounds: BrowserBounds | null) =>
    ipcRenderer.invoke(desktopIpc.setDrawioBounds, bounds) as Promise<void>,
  onDrawioState: (listener: (state: DrawioState) => void) => {
    const handle = (_event: Electron.IpcRendererEvent, state: DrawioState) => listener(state);
    ipcRenderer.on(desktopIpc.drawioState, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.drawioState, handle);
    };
  },
  onDrawioReveal: (listener: () => void) => {
    const handle = () => listener();
    ipcRenderer.on(desktopIpc.drawioReveal, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.drawioReveal, handle);
    };
  },
  onNetworkActivity: (listener: NetworkActivityListener) => {
    const handle = (_event: Electron.IpcRendererEvent, activity: NetworkActivityEvent) => {
      listener(activity);
    };
    ipcRenderer.on(desktopIpc.networkActivity, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.networkActivity, handle);
    };
  },
  onStateChanged: (listener: PiDesktopStateListener) => {
    const handle = (_event: Electron.IpcRendererEvent, state: PiDesktopStatePush) => {
      listener(state);
    };
    ipcRenderer.on(desktopIpc.stateChanged, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.stateChanged, handle);
    };
  },
  getSelectedTranscript: () =>
    ipcRenderer.invoke(
      desktopIpc.selectedTranscriptRequest,
    ) as Promise<SelectedTranscriptRecord | null>,
  onSelectedTranscriptChanged: (listener: PiDesktopSelectedTranscriptListener) => {
    const handle = (
      _event: Electron.IpcRendererEvent,
      payload: Parameters<PiDesktopSelectedTranscriptListener>[0],
    ) => {
      listener(payload);
    };
    ipcRenderer.on(desktopIpc.selectedTranscriptChanged, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.selectedTranscriptChanged, handle);
    };
  },
  resendSelectedTranscript: () => ipcRenderer.send(desktopIpc.selectedTranscriptResend),
  onExtensionUiChanged: (listener: (update: SessionExtensionUiUpdate) => void) => {
    const handle = (_event: Electron.IpcRendererEvent, update: SessionExtensionUiUpdate) => {
      listener(update);
    };
    ipcRenderer.on(desktopIpc.extensionUiChanged, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.extensionUiChanged, handle);
    };
  },
  onCommand: (listener: (command: PiDesktopCommand) => void) => appCommands.subscribe(listener),
  onWorkspacePicked: (listener: (workspaceId: string) => void) => {
    const handle = (_event: Electron.IpcRendererEvent, workspaceId: string) => {
      listener(workspaceId);
    };
    ipcRenderer.on(desktopIpc.workspacePicked, handle);
    return () => {
      ipcRenderer.removeListener(desktopIpc.workspacePicked, handle);
    };
  },
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  addWorkspacePath: (workspacePath: string) =>
    ipcRenderer.invoke(desktopIpc.addWorkspacePath, workspacePath) as Promise<DesktopAppState>,
  getSshConfig: () => ipcRenderer.invoke(desktopIpc.getSshConfig) as Promise<SshConfigState>,
  saveSshHost: (host) =>
    ipcRenderer.invoke(desktopIpc.saveSshHost, host) as Promise<SshConfigState>,
  deleteSshHost: (alias) =>
    ipcRenderer.invoke(desktopIpc.deleteSshHost, alias) as Promise<SshConfigState>,
  sshEffectiveOptions: (alias) =>
    ipcRenderer.invoke(desktopIpc.sshEffectiveOptions, alias) as Promise<SshConfigOption[]>,
  testSshHost: (alias) =>
    ipcRenderer.invoke(desktopIpc.testSshHost, alias) as Promise<SshTestResult>,
  generateSshKey: (name) =>
    ipcRenderer.invoke(desktopIpc.generateSshKey, name) as Promise<SshConfigState>,
  listSshHosts: () => ipcRenderer.invoke(desktopIpc.listSshHosts) as Promise<string[]>,
  browseSshDirectory: (host: string, path: string) =>
    ipcRenderer.invoke(desktopIpc.browseSshDirectory, [host, path]) as Promise<
      import("../contracts/ssh").SshDirectoryListing
    >,
  pickWorkspace: () => ipcRenderer.invoke(desktopIpc.pickWorkspace) as Promise<DesktopAppState>,
  selectWorkspace: (workspaceId: string) =>
    ipcRenderer.invoke(desktopIpc.selectWorkspace, workspaceId) as Promise<DesktopAppState>,
  renameWorkspace: (workspaceId: string, displayName: string) =>
    ipcRenderer.invoke(
      desktopIpc.renameWorkspace,
      workspaceId,
      displayName,
    ) as Promise<DesktopAppState>,
  removeWorkspace: (workspaceId: string) =>
    ipcRenderer.invoke(desktopIpc.removeWorkspace, workspaceId) as Promise<DesktopAppState>,
  reorderWorkspaces: (workspaceOrder: readonly string[]) =>
    ipcRenderer.invoke(desktopIpc.reorderWorkspaces, workspaceOrder) as Promise<DesktopAppState>,
  reorderPinnedSessions: (pinnedSessionOrder: readonly string[]) =>
    ipcRenderer.invoke(
      desktopIpc.reorderPinnedSessions,
      pinnedSessionOrder,
    ) as Promise<DesktopAppState>,
  openWorkspaceInFinder: (workspaceId: string) =>
    ipcRenderer.invoke(desktopIpc.openWorkspaceInFinder, workspaceId) as Promise<void>,
  listEditors: () => ipcRenderer.invoke(desktopIpc.listEditors) as Promise<DesktopEditorList>,
  setPreferredEditor: (editorId: string) =>
    ipcRenderer.invoke(desktopIpc.setPreferredEditor, editorId) as Promise<DesktopEditorList>,
  openWorkspaceInEditor: (workspaceId: string, editorId: string) =>
    ipcRenderer.invoke(
      desktopIpc.openWorkspaceInEditor,
      workspaceId,
      editorId,
    ) as Promise<DesktopEditorList>,
  createWorktree: (input: CreateWorktreeInput) =>
    ipcRenderer.invoke(desktopIpc.createWorktree, input) as Promise<DesktopAppState>,
  removeWorktree: (input: RemoveWorktreeInput) =>
    ipcRenderer.invoke(desktopIpc.removeWorktree, input) as Promise<DesktopAppState>,
  openSkillInFinder: (workspaceId: string, filePath: string) =>
    ipcRenderer.invoke(desktopIpc.openSkillInFinder, workspaceId, filePath) as Promise<void>,
  openExtensionInFinder: (workspaceId: string, filePath: string) =>
    ipcRenderer.invoke(desktopIpc.openExtensionInFinder, workspaceId, filePath) as Promise<void>,
  syncCurrentWorkspace: () =>
    ipcRenderer.invoke(desktopIpc.syncCurrentWorkspace) as Promise<DesktopAppState>,
  selectSession: (target: WorkspaceSessionTarget) =>
    ipcRenderer.invoke(desktopIpc.selectSession, target) as Promise<DesktopAppState>,
  renameSession: (target: WorkspaceSessionTarget, title: string) =>
    ipcRenderer.invoke(desktopIpc.renameSession, target, title) as Promise<DesktopAppState>,
  archiveSession: (target: WorkspaceSessionTarget) =>
    ipcRenderer.invoke(desktopIpc.archiveSession, target) as Promise<DesktopAppState>,
  unarchiveSession: (target: WorkspaceSessionTarget) =>
    ipcRenderer.invoke(desktopIpc.unarchiveSession, target) as Promise<DesktopAppState>,
  markSessionRead: (target: WorkspaceSessionTarget) =>
    ipcRenderer.invoke(desktopIpc.markSessionRead, target) as Promise<DesktopAppState>,
  setSessionPinned: (target: WorkspaceSessionTarget, pinned: boolean) =>
    ipcRenderer.invoke(desktopIpc.setSessionPinned, target, pinned) as Promise<DesktopAppState>,
  openSessionInNewWindow: (target: WorkspaceSessionTarget) =>
    ipcRenderer.invoke(desktopIpc.openSessionInNewWindow, target) as Promise<void>,
  searchSessions: (query: string) =>
    ipcRenderer.invoke(desktopIpc.searchSessions, query) as Promise<readonly SessionSearchHit[]>,
  setSessionMark: (target: WorkspaceSessionTarget, change: ThreadMarkChange) =>
    ipcRenderer.invoke(desktopIpc.setSessionMark, target, change) as Promise<DesktopAppState>,
  createSession: (input: CreateSessionInput) =>
    ipcRenderer.invoke(desktopIpc.createSession, input) as Promise<DesktopAppState>,
  startThread: (input: StartThreadInput) =>
    ipcRenderer.invoke(desktopIpc.startThread, input) as Promise<DesktopAppState>,
  forkThread: (input: ForkThreadInput) =>
    ipcRenderer.invoke(desktopIpc.forkThread, input) as Promise<DesktopAppState>,
  sendChildThreadFollowUp: (input: SendChildThreadFollowUpInput) =>
    ipcRenderer.invoke(desktopIpc.sendChildThreadFollowUp, input) as Promise<DesktopAppState>,
  setChildSupervisionLoop: (input: SetChildSupervisionLoopInput) =>
    ipcRenderer.invoke(desktopIpc.setChildSupervisionLoop, input) as Promise<DesktopAppState>,
  createScheduledTask: (input: CreateScheduledTaskInput) =>
    ipcRenderer.invoke(desktopIpc.createScheduledTask, input) as Promise<DesktopAppState>,
  updateScheduledTask: (id: string, patch: UpdateScheduledTaskInput) =>
    ipcRenderer.invoke(desktopIpc.updateScheduledTask, id, patch) as Promise<DesktopAppState>,
  deleteScheduledTask: (id: string) =>
    ipcRenderer.invoke(desktopIpc.deleteScheduledTask, id) as Promise<DesktopAppState>,
  beginScheduledTaskInterview: () =>
    ipcRenderer.invoke(desktopIpc.beginScheduledTaskInterview) as Promise<DesktopAppState>,
  cancelCurrentRun: () =>
    ipcRenderer.invoke(desktopIpc.cancelCurrentRun) as Promise<DesktopAppState>,
  setActiveView: (view: AppView) =>
    ipcRenderer.invoke(desktopIpc.setActiveView, view) as Promise<DesktopAppState>,
  setSidebarCollapsed: (collapsed: boolean) =>
    ipcRenderer.invoke(desktopIpc.setSidebarCollapsed, collapsed) as Promise<DesktopAppState>,
  setThreadGrouping: (grouping: ThreadGrouping) =>
    ipcRenderer.invoke(desktopIpc.setThreadGrouping, grouping) as Promise<DesktopAppState>,
  createProject: (name: string, workspaceIds?: readonly string[]) =>
    ipcRenderer.invoke(desktopIpc.createProject, name, workspaceIds) as Promise<DesktopAppState>,
  renameProject: (projectId: string, name: string) =>
    ipcRenderer.invoke(desktopIpc.renameProject, projectId, name) as Promise<DesktopAppState>,
  deleteProject: (projectId: string) =>
    ipcRenderer.invoke(desktopIpc.deleteProject, projectId) as Promise<DesktopAppState>,
  setWorkspaceProject: (workspaceId: string, projectId: string | null) =>
    ipcRenderer.invoke(
      desktopIpc.setWorkspaceProject,
      workspaceId,
      projectId,
    ) as Promise<DesktopAppState>,
  setWorkspaceCollapsed: (workspaceId: string, collapsed: boolean) =>
    ipcRenderer.invoke(
      desktopIpc.setWorkspaceCollapsed,
      workspaceId,
      collapsed,
    ) as Promise<DesktopAppState>,
  refreshRuntime: (workspaceId?: string) =>
    ipcRenderer.invoke(desktopIpc.refreshRuntime, workspaceId) as Promise<DesktopAppState>,
  setModelSettingsScopeMode: (mode: "app-global" | "per-repo") =>
    ipcRenderer.invoke(desktopIpc.setModelSettingsScopeMode, mode) as Promise<DesktopAppState>,
  setDefaultModel: (workspaceId: string, provider: string, modelId: string) =>
    ipcRenderer.invoke(
      desktopIpc.setDefaultModel,
      workspaceId,
      provider,
      modelId,
    ) as Promise<DesktopAppState>,
  setDefaultThinkingLevel: (
    workspaceId: string,
    thinkingLevel: RuntimeSettingsSnapshot["defaultThinkingLevel"],
  ) =>
    ipcRenderer.invoke(
      desktopIpc.setDefaultThinkingLevel,
      workspaceId,
      thinkingLevel,
    ) as Promise<DesktopAppState>,
  setSessionModel: (workspaceId: string, sessionId: string, provider: string, modelId: string) =>
    ipcRenderer.invoke(
      desktopIpc.setSessionModel,
      workspaceId,
      sessionId,
      provider,
      modelId,
    ) as Promise<DesktopAppState>,
  setSessionThinkingLevel: (
    workspaceId: string,
    sessionId: string,
    thinkingLevel: RuntimeSettingsSnapshot["defaultThinkingLevel"],
  ) =>
    ipcRenderer.invoke(
      desktopIpc.setSessionThinkingLevel,
      workspaceId,
      sessionId,
      thinkingLevel,
    ) as Promise<DesktopAppState>,
  loginProvider: (workspaceId: string, providerId: string) =>
    ipcRenderer.invoke(
      desktopIpc.loginProvider,
      workspaceId,
      providerId,
    ) as Promise<DesktopAppState>,
  logoutProvider: (workspaceId: string, providerId: string) =>
    ipcRenderer.invoke(
      desktopIpc.logoutProvider,
      workspaceId,
      providerId,
    ) as Promise<DesktopAppState>,
  setProviderApiKey: (workspaceId: string, providerId: string, apiKey: string) =>
    ipcRenderer.invoke(
      desktopIpc.setProviderApiKey,
      workspaceId,
      providerId,
      apiKey,
    ) as Promise<DesktopAppState>,
  listCustomProviders: () =>
    ipcRenderer.invoke(desktopIpc.listCustomProviders) as Promise<readonly CustomProviderConfig[]>,
  setCustomProvider: (workspaceId: string, config: CustomProviderConfig) =>
    ipcRenderer.invoke(
      desktopIpc.setCustomProvider,
      workspaceId,
      config,
    ) as Promise<DesktopAppState>,
  deleteCustomProvider: (workspaceId: string, providerId: string) =>
    ipcRenderer.invoke(
      desktopIpc.deleteCustomProvider,
      workspaceId,
      providerId,
    ) as Promise<DesktopAppState>,
  getProviderBudgets: () =>
    ipcRenderer.invoke(desktopIpc.getProviderBudgets) as Promise<readonly ProviderBudget[]>,
  probeCustomProviderModels: (input: CustomProviderProbeInput) =>
    ipcRenderer.invoke(
      desktopIpc.probeCustomProviderModels,
      input,
    ) as Promise<CustomProviderProbeResult>,
  setEnableSkillCommands: (workspaceId: string, enabled: boolean) =>
    ipcRenderer.invoke(
      desktopIpc.setEnableSkillCommands,
      workspaceId,
      enabled,
    ) as Promise<DesktopAppState>,
  setScopedModelPatterns: (workspaceId: string, patterns: readonly string[]) =>
    ipcRenderer.invoke(
      desktopIpc.setScopedModelPatterns,
      workspaceId,
      patterns,
    ) as Promise<DesktopAppState>,
  setSkillEnabled: (workspaceId: string, filePath: string, enabled: boolean) =>
    ipcRenderer.invoke(
      desktopIpc.setSkillEnabled,
      workspaceId,
      filePath,
      enabled,
    ) as Promise<DesktopAppState>,
  setExtensionEnabled: (workspaceId: string, filePath: string, enabled: boolean) =>
    ipcRenderer.invoke(
      desktopIpc.setExtensionEnabled,
      workspaceId,
      filePath,
      enabled,
    ) as Promise<DesktopAppState>,
  listMcpServers: (workspaceId: string) =>
    ipcRenderer.invoke(desktopIpc.listMcpServers, workspaceId) as Promise<McpServersSnapshot>,
  addMcpServer: (workspaceId: string, server: NewMcpServerInput) =>
    ipcRenderer.invoke(desktopIpc.addMcpServer, workspaceId, server) as Promise<DesktopAppState>,
  removeMcpServer: (workspaceId: string, name: string) =>
    ipcRenderer.invoke(desktopIpc.removeMcpServer, workspaceId, name) as Promise<DesktopAppState>,
  setMcpServerEnabled: (
    workspaceId: string,
    scope: McpServerScope,
    name: string,
    enabled: boolean,
  ) =>
    ipcRenderer.invoke(
      desktopIpc.setMcpServerEnabled,
      workspaceId,
      scope,
      name,
      enabled,
    ) as Promise<DesktopAppState>,
  setCodemodeAlwaysOn: (workspaceId: string, alwaysOn: boolean) =>
    ipcRenderer.invoke(
      desktopIpc.setCodemodeAlwaysOn,
      workspaceId,
      alwaysOn,
    ) as Promise<DesktopAppState>,
  respondToHostUiRequest: (workspaceId: string, sessionId: string, response: HostUiResponse) =>
    ipcRenderer.invoke(
      desktopIpc.respondToHostUiRequest,
      workspaceId,
      sessionId,
      response,
    ) as Promise<DesktopAppState>,
  setNotificationPreferences: (preferences: Partial<NotificationPreferences>) =>
    ipcRenderer.invoke(
      desktopIpc.setNotificationPreferences,
      preferences,
    ) as Promise<DesktopAppState>,
  setIntegratedTerminalShell: (shellPath: string) =>
    ipcRenderer.invoke(
      desktopIpc.setIntegratedTerminalShell,
      shellPath,
    ) as Promise<DesktopAppState>,
  setEnableTransparency: (enabled: boolean) =>
    ipcRenderer.invoke(desktopIpc.setEnableTransparency, enabled) as Promise<DesktopAppState>,
  setThemePresetId: (presetId: ThemePresetId) =>
    ipcRenderer.invoke(desktopIpc.setThemePresetId, presetId) as Promise<DesktopAppState>,
  setAppearance: (appearance: AppearanceState) =>
    ipcRenderer.invoke(desktopIpc.setAppearance, appearance) as Promise<DesktopAppState>,
  setShortcuts: (shortcuts: ShortcutBindings) =>
    ipcRenderer.invoke(desktopIpc.setShortcuts, shortcuts) as Promise<DesktopAppState>,
  ensureTerminalPanel: (
    workspaceId: string,
    terminalScopeId: string,
    size?: Partial<TerminalSize>,
  ) =>
    ipcRenderer.invoke(
      desktopIpc.terminalEnsurePanel,
      workspaceId,
      terminalScopeId,
      size,
    ) as Promise<TerminalPanelSnapshot>,
  createTerminalSession: (
    workspaceId: string,
    terminalScopeId: string,
    size?: Partial<TerminalSize>,
  ) =>
    ipcRenderer.invoke(
      desktopIpc.terminalCreateSession,
      workspaceId,
      terminalScopeId,
      size,
    ) as Promise<TerminalPanelSnapshot>,
  setActiveTerminalSession: (workspaceId: string, terminalScopeId: string, terminalId: string) =>
    ipcRenderer.invoke(
      desktopIpc.terminalSetActiveSession,
      workspaceId,
      terminalScopeId,
      terminalId,
    ) as Promise<TerminalPanelSnapshot>,
  writeTerminal: (terminalId: string, data: string) =>
    ipcRenderer.invoke(desktopIpc.terminalWrite, terminalId, data) as Promise<void>,
  resizeTerminal: (terminalId: string, size: TerminalSize) =>
    ipcRenderer.invoke(desktopIpc.terminalResize, terminalId, size) as Promise<void>,
  restartTerminalSession: (terminalId: string, size?: Partial<TerminalSize>) =>
    ipcRenderer.invoke(
      desktopIpc.terminalRestartSession,
      terminalId,
      size,
    ) as Promise<TerminalPanelSnapshot>,
  closeTerminalSession: (terminalId: string) =>
    ipcRenderer.invoke(
      desktopIpc.terminalCloseSession,
      terminalId,
    ) as Promise<TerminalPanelSnapshot | null>,
  setTerminalTitle: (terminalId: string, title: string) =>
    ipcRenderer.invoke(desktopIpc.terminalSetTitle, terminalId, title) as Promise<void>,
  setTerminalFocused: (focused: boolean) => {
    ipcRenderer.send(desktopIpc.terminalSetFocused, focused);
    return Promise.resolve();
  },
  setSidePanelFocused: (focused: boolean) => {
    ipcRenderer.send(desktopIpc.sidePanelSetFocused, focused);
    return Promise.resolve();
  },
  setShortcutCapture: (active: boolean) => {
    ipcRenderer.send(desktopIpc.shortcutCapture, active);
    return Promise.resolve();
  },
  onTerminalData: (listener: (event: TerminalDataEvent) => void) =>
    subscribeIpc(desktopIpc.terminalData, listener),
  onTerminalExit: (listener: (event: TerminalExitEvent) => void) =>
    subscribeIpc(desktopIpc.terminalExit, listener),
  onTerminalError: (listener: (event: TerminalErrorEvent) => void) =>
    subscribeIpc(desktopIpc.terminalError, listener),
  getNotificationPermissionStatus: () =>
    ipcRenderer.invoke(
      desktopIpc.getNotificationPermissionStatus,
    ) as Promise<DesktopNotificationPermissionStatus>,
  requestNotificationPermission: () =>
    ipcRenderer.invoke(
      desktopIpc.requestNotificationPermission,
    ) as Promise<DesktopNotificationPermissionStatus>,
  openSystemNotificationSettings: () =>
    ipcRenderer.invoke(desktopIpc.openSystemNotificationSettings) as Promise<void>,
  onNotificationPermissionStatusChanged: (
    callback: (status: DesktopNotificationPermissionStatus) => void,
  ) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      status: DesktopNotificationPermissionStatus,
    ) => callback(status);
    ipcRenderer.on(desktopIpc.notificationPermissionStatusChanged, handler);
    return () => {
      ipcRenderer.removeListener(desktopIpc.notificationPermissionStatusChanged, handler);
    };
  },
  pickComposerAttachments: () =>
    ipcRenderer.invoke(desktopIpc.pickComposerAttachments) as Promise<DesktopAppState>,
  addComposerAttachments: (attachments: readonly ComposerAttachment[]) =>
    ipcRenderer.invoke(desktopIpc.addComposerAttachments, attachments) as Promise<DesktopAppState>,
  removeComposerAttachment: (attachmentId: string) =>
    ipcRenderer.invoke(
      desktopIpc.removeComposerAttachment,
      attachmentId,
    ) as Promise<DesktopAppState>,
  editQueuedComposerMessage: (messageId: string, currentDraft?: string) =>
    ipcRenderer.invoke(
      desktopIpc.editQueuedComposerMessage,
      messageId,
      currentDraft,
    ) as Promise<DesktopAppState>,
  cancelQueuedComposerEdit: () =>
    ipcRenderer.invoke(desktopIpc.cancelQueuedComposerEdit) as Promise<DesktopAppState>,
  removeQueuedComposerMessage: (messageId: string) =>
    ipcRenderer.invoke(
      desktopIpc.removeQueuedComposerMessage,
      messageId,
    ) as Promise<DesktopAppState>,
  steerQueuedComposerMessage: (messageId: string) =>
    ipcRenderer.invoke(
      desktopIpc.steerQueuedComposerMessage,
      messageId,
    ) as Promise<DesktopAppState>,
  persistComposerDraft: (input: { readonly target: SessionRef; readonly draft: string }) =>
    ipcRenderer.invoke(desktopIpc.persistComposerDraft, input) as Promise<void>,
  updateComposerDraft: (composerDraft: string, target: SessionRef) =>
    ipcRenderer.invoke(
      desktopIpc.updateComposerDraft,
      composerDraft,
      target,
    ) as Promise<DesktopAppState>,
  onPendingComposerDraftFlush: (handler: () => Promise<void>) => {
    pendingDraftFlushHandlers.add(handler);
    return () => {
      pendingDraftFlushHandlers.delete(handler);
    };
  },
  submitComposer: (text: string, options?: { readonly deliverAs?: "steer" | "followUp" }) =>
    ipcRenderer.invoke(desktopIpc.submitComposer, text, options) as Promise<DesktopAppState>,
  getSessionContext: (target: WorkspaceSessionTarget) =>
    ipcRenderer.invoke(desktopIpc.getSessionContext, target) as Promise<SessionContextDetails>,
  exportSessionContext: (target: WorkspaceSessionTarget) =>
    ipcRenderer.invoke(desktopIpc.exportSessionContext, target) as Promise<string | null>,
  compactSessionInBackground: (target: WorkspaceSessionTarget) =>
    ipcRenderer.invoke(desktopIpc.compactSessionInBackground, target) as Promise<void>,
  getSessionTree: (target: WorkspaceSessionTarget) =>
    ipcRenderer.invoke(desktopIpc.getSessionTree, target) as Promise<SessionTreeSnapshot>,
  getTurnStats: (target: WorkspaceSessionTarget) =>
    ipcRenderer.invoke(desktopIpc.getTurnStats, target) as Promise<readonly SessionTurnStats[]>,
  navigateSessionTree: (
    target: WorkspaceSessionTarget,
    targetId: string,
    options?: NavigateSessionTreeOptions,
  ) =>
    ipcRenderer.invoke(desktopIpc.navigateSessionTree, target, targetId, options) as Promise<{
      readonly state: DesktopAppState;
      readonly result: NavigateSessionTreeResult;
    }>,
  listWorkspaceFiles: (workspaceId: string, options?: { readonly force?: boolean }) =>
    ipcRenderer.invoke(desktopIpc.listWorkspaceFiles, workspaceId, options) as Promise<string[]>,
  readWorkspaceFile: (workspaceId: string, filePath: string) =>
    ipcRenderer.invoke(
      desktopIpc.readWorkspaceFile,
      workspaceId,
      filePath,
    ) as Promise<WorkspaceFilePreview>,
  revealWorkspaceFile: (workspaceId: string, filePath: string) =>
    ipcRenderer.invoke(desktopIpc.revealWorkspaceFile, workspaceId, filePath) as Promise<void>,
  getChangedFiles: (workspaceId: string) =>
    ipcRenderer.invoke(desktopIpc.getChangedFiles, workspaceId) as Promise<ChangedFilesResult>,
  getFileDiff: (workspaceId: string, filePath: string) =>
    ipcRenderer.invoke(desktopIpc.getFileDiff, workspaceId, filePath) as Promise<string>,
  stageFile: (workspaceId: string, filePath: string, stagingSourcePath?: string) =>
    ipcRenderer.invoke(
      desktopIpc.stageFile,
      workspaceId,
      filePath,
      stagingSourcePath,
    ) as Promise<void>,
  toggleWindowMaximize: () => ipcRenderer.invoke(desktopIpc.toggleWindowMaximize) as Promise<void>,
  minimizeWindow: () => ipcRenderer.send(desktopIpc.minimizeWindow),
  closeWindow: () => ipcRenderer.send(desktopIpc.closeWindow),
  openExternal: (url: string) => ipcRenderer.invoke(desktopIpc.openExternal, url) as Promise<void>,
  getThemeMode: () =>
    ipcRenderer.invoke(desktopIpc.getThemeMode) as Promise<"system" | "light" | "dark">,
  getResolvedTheme: () =>
    ipcRenderer.invoke(desktopIpc.getResolvedTheme) as Promise<"light" | "dark">,
  setThemeMode: (mode: "system" | "light" | "dark") =>
    ipcRenderer.invoke(desktopIpc.setThemeMode, mode) as Promise<DesktopAppState>,
  onWindowFocused: (listener: () => void) => subscribeIpc(desktopIpc.windowFocused, listener),
  onThemeChanged: (callback: (theme: "light" | "dark") => void) => {
    const handler = (_event: Electron.IpcRendererEvent, theme: "light" | "dark") => callback(theme);
    ipcRenderer.on(desktopIpc.themeChanged, handler);
    return () => {
      ipcRenderer.removeListener(desktopIpc.themeChanged, handler);
    };
  },
  relaunchApplication: () => ipcRenderer.invoke(desktopIpc.relaunchApplication) as Promise<void>,
} satisfies PiDesktopApi);
