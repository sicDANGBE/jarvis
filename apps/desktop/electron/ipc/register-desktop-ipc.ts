import { isThreadMarkChange } from "../../contracts/thread-marks";
import type { DictationService } from "../jarvis/dictation-service";
import type { SpeechService } from "../jarvis/speech";
import type { BackgroundTasks } from "../jarvis/background-tasks";
import type { MailService } from "../jarvis/mail-service";
import { isBuiltinPackageId, type BuiltinPackageId } from "../../contracts/features";
import { registerPackagesIpc, type PackageCapabilities } from "./register-packages-ipc";
import { toAppearanceState } from "../../contracts/appearance";
import { toShortcutBindings } from "../../contracts/shortcuts";
import type { VaultState } from "../../contracts/vault";
import type {
  AppConfigCheck,
  AppConfigState,
  AppFeatures,
  DesktopToolStatus,
  SandboxStatus,
} from "../../contracts/app-config";
import type { AboutInfo, AppUpdateState, UsageReport } from "../../contracts/account";
import type { AuditEvent, AuditQuery, AuditState } from "../../contracts/audit";
import type { ApprovalModeState } from "../../contracts/approvals";
import type {
  AssistantCatalog,
  AssistantDefinition,
  AssistantTrialResult,
  AssistantVersionInfo,
  AssistantWorkshopState,
} from "../../contracts/assistants";
import type { AuthState } from "../../contracts/auth";
import type {
  MissionDefinition,
  MissionReactionInput,
  MissionRun,
  MissionsState,
} from "../../contracts/missions";
import type { WatchSummary } from "../../contracts/watches";
import {
  MAX_LESSON_TEXT,
  type Lesson,
  type LessonUpdate,
  type NotebookState,
} from "../../contracts/notebooks";
import type { SideConversationView } from "../../contracts/side-conversation";
import type { RunCommandResult } from "../../contracts/run-command";
import type { ManagedSettingView } from "../../contracts/managed-settings";
import type { DesktopUser } from "../../contracts/user";
import type { NetworkActivityEvent } from "../../contracts/network";
import type {
  BrowserBounds,
  BrowserConnection,
  BrowserImportResult,
  BrowserProfile,
  BrowserSite,
  BrowserState,
} from "../../contracts/browser";
import type { DrawioExportFormat, DrawioState } from "../../contracts/drawio";
import {
  OFFICE_EXPORT_FORMATS,
  type OfficeEditorState,
  type OfficeExportFormat,
} from "../../contracts/office-editor";
import { ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import path from "node:path";
import type { SessionContextDetails, SessionRef } from "@jarvis/session-driver";
import { parseSshWorkspace } from "@jarvis/session-driver";
import { installRemoteHost } from "../remote/install-host";
import { listSshHosts, browseSshDirectory } from "../remote/ssh-discovery";
import {
  deleteSshHost,
  generateSshKey,
  readSshConfig,
  saveSshHost,
  SSH_ALIAS_PATTERN,
  sshEffectiveOptions,
  testSshConnection,
  validateSshHostInput,
} from "../remote/ssh-config";
import type { SshTestResult } from "../../contracts/ssh";
import type {
  ComposerAttachment,
  DesktopAppState,
  WorkspaceSessionTarget,
} from "../../contracts/desktop-state";
import { ComposerAttachmentLimitError } from "../../contracts/composer-attachments";
import {
  desktopIpc,
  type ChangedFilesResult,
  type CustomProviderProbeInput,
  type CustomProviderModelDetails,
  type ProviderBudget,
  type CustomProviderProbeResult,
} from "../../contracts/ipc";
import type { DesktopAppStore } from "../application/app-store";
import type { NotificationPermissionService } from "../platform/notification-permission";
import type { EditorService } from "../platform/editors/editor-service";
import type { TerminalService } from "../platform/terminal-service";
import type { ThemeManager } from "../platform/theme-manager";
import type { WindowOwner } from "../windows/window-owner";
import type { PendingComposerDraftFlusher } from "../windows/pending-draft-flush";
import { WorkbenchRequests, type WorkbenchOwner } from "./workbench-requests";
import type { DesktopExtensionViewOwner } from "../extensions/extension-view-owner";
import { registerExtensionViewRequests } from "./extension-view-requests";
import { registerReviewRequests, type ReviewRequestsOwner } from "./review-requests";
import { mainFrameHandler } from "./main-frame-ipc";
import { assertComposerAttachmentPixels } from "./composer-attachment-pixels";
import {
  expectAppView,
  expectBoolean,
  expectComposerAttachments,
  expectCreateSessionInput,
  expectCreateWorktreeInput,
  expectCustomProviderConfig,
  expectCustomProviderProbeInput,
  expectForkThreadInput,
  expectHostUiResponse,
  expectMcpServerScope,
  expectModelSettingsScopeMode,
  expectNewMcpServerInput,
  expectNavigateSessionTreeOptions,
  expectNonEmptyString,
  expectNotificationPreferences,
  expectOptionalDeliverOptions,
  expectOptionalString,
  expectOptionalThinkingLevel,
  expectRemoveWorktreeInput,
  expectSendChildThreadFollowUpInput,
  expectSaveTaskWorkbenchTemplateInput,
  expectSessionTarget,
  expectRecord,
  expectSetChildSupervisionLoopInput,
  expectStartThreadInput,
  expectCreateScheduledTaskInput,
  expectUpdateScheduledTaskInput,
  expectString,
  expectStringArray,
  expectTerminalSize,
  expectThemeMode,
  expectThemePresetId,
  expectThreadGrouping,
  expectThinkingLevel,
  expectWorkspaceFileListOptions,
  expectExtensionActionRequest,
  expectProjectName,
} from "./request-validation";
import { runExtensionAction, type AppOperationHost } from "../extensions/app-operations";

type StateOwner = Pick<
  DesktopAppStore,
  | "getStateForView"
  | "getSelectedTranscriptForView"
  | "setActiveView"
  | "setSidebarCollapsed"
  | "setThreadGrouping"
  | "createProject"
  | "renameProject"
  | "deleteProject"
  | "setWorkspaceProject"
  | "setWorkspaceCollapsed"
  | "setThemeMode"
  | "setThemePresetId"
  | "setAppearance"
  | "setShortcuts"
  | "setBuiltinPackageEnabled"
  | "isBuiltinPackageEnabled"
>;

type WorkspaceOwner = Pick<
  DesktopAppStore,
  | "addWorkspace"
  | "selectWorkspace"
  | "renameWorkspace"
  | "removeWorkspace"
  | "reorderWorkspaces"
  | "createWorktree"
  | "removeWorktree"
  | "syncCurrentWorkspace"
  | "getWorkspacePath"
  | "getWorkspaceRecords"
>;

type ConversationOwner = Pick<
  DesktopAppStore,
  | "reorderPinnedSessions"
  | "selectSession"
  | "renameSession"
  | "archiveSession"
  | "unarchiveSession"
  | "markSessionRead"
  | "setSessionPinned"
  | "setSessionMark"
  | "searchSessions"
  | "createSession"
  | "startThread"
  | "forkThread"
  | "cancelCurrentRun"
  | "addComposerAttachments"
  | "removeComposerAttachment"
  | "editQueuedComposerMessage"
  | "cancelQueuedComposerEdit"
  | "removeQueuedComposerMessage"
  | "steerQueuedComposerMessage"
  | "updateComposerDraft"
  | "submitComposer"
  | "composerSubmitNeedsSenderView"
  | "runExtensionCommand"
  | "reportExtensionActionFailure"
  | "getSessionTree"
  | "getSessionContext"
  | "compactSessionInBackground"
  | "getTurnStats"
  | "navigateSessionTree"
  | "respondToHostUiRequest"
  | "setSessionModel"
  | "setSessionThinkingLevel"
  | "withError"
>;

type OrchestrationOwner = Pick<
  DesktopAppStore,
  "sendChildThreadFollowUp" | "setChildSupervisionLoop"
>;

type ScheduledTaskOwner = Pick<
  DesktopAppStore,
  | "createScheduledTask"
  | "updateScheduledTask"
  | "deleteScheduledTask"
  | "beginScheduledTaskInterview"
>;

type SettingsOwner = Pick<
  DesktopAppStore,
  | "refreshRuntime"
  | "setModelSettingsScopeMode"
  | "setDefaultModel"
  | "setDefaultThinkingLevel"
  | "loginProvider"
  | "logoutProvider"
  | "setProviderApiKey"
  | "setEnableSkillCommands"
  | "listCustomProviders"
  | "setCustomProvider"
  | "deleteCustomProvider"
  | "setScopedModelPatterns"
  | "setSkillEnabled"
  | "setExtensionEnabled"
  | "listMcpServers"
  | "addMcpServer"
  | "removeMcpServer"
  | "setMcpServerEnabled"
  | "setCodemodeAlwaysOn"
  | "setNotificationPreferences"
  | "setIntegratedTerminalShell"
  | "setEnableTransparency"
  | "getSkillFilePath"
  | "getExtensionFilePath"
>;

export interface DesktopIpcOwners {
  readonly state: StateOwner;
  readonly workbench: WorkbenchOwner;
  readonly review: ReviewRequestsOwner;
  readonly extensionViews: DesktopExtensionViewOwner;
  readonly workspace: WorkspaceOwner;
  readonly conversation: ConversationOwner;
  readonly orchestration: OrchestrationOwner;
  readonly scheduledTasks: ScheduledTaskOwner;
  readonly settings: SettingsOwner;
  readonly composerDraftFlush: Pick<PendingComposerDraftFlusher, "acknowledge" | "flush">;
}

export interface DesktopIpcCapabilities {
  readonly ping: () => string;
  readonly networkActivity: () => readonly NetworkActivityEvent[];
  readonly currentUser: () => DesktopUser | undefined;
  /**
   * Checks the first machine an ssh command will contact against the network gateway, which
   * notifies the user; throws when the policy blocks it.
   */
  readonly sshNetworkCheck: (alias: string) => Promise<void>;
  readonly vault: {
    state(): Promise<VaultState>;
    set(name: string, value: string): Promise<VaultState>;
    delete(name: string): Promise<VaultState>;
    revokeGrant(secret: string, scope: "session" | "project", target: string): Promise<VaultState>;
  };
  readonly packages: PackageCapabilities;
  readonly managedSettings: {
    list(): readonly ManagedSettingView[];
    set(key: string, value: unknown): unknown;
  };
  readonly appConfig: {
    state(): AppConfigState;
    check(text: string): AppConfigCheck;
    /** Refused unless the file is editable (development build, administrator). */
    save(text: string): AppConfigState;
    restart(): void;
  };
  readonly setUiLocale: (locale: string) => void;
  readonly appFeatures: () => AppFeatures;
  readonly desktopTools: () => Promise<readonly DesktopToolStatus[]>;
  /** Asks the user for their office suite's program (issue #30); null when cancelled. */
  readonly chooseSandboxFolder: (window: BrowserWindow) => Promise<string | null>;
  readonly chooseOfficeProgram: (window: BrowserWindow) => Promise<string | null>;
  readonly sandboxStatus: () => SandboxStatus;
  /** The embedded draw.io editor (issue #29). */
  readonly drawio: {
    state(): DrawioState;
    export(format: DrawioExportFormat): Promise<string>;
    setBounds(window: BrowserWindow, bounds: BrowserBounds | null): void;
  };
  /** The embedded office suite (issue #81). */
  readonly officeEditor: {
    state(): OfficeEditorState;
    export(format: OfficeExportFormat): Promise<string>;
    openChosen(window: BrowserWindow): Promise<OfficeEditorState | null>;
    setBounds(window: BrowserWindow, bounds: BrowserBounds | null): void;
  };
  /** The built-in browser (issue #28). */
  /** The context panel (issue #82): vault values masked, export to a file the user picks. */
  readonly sessionContext: {
    redact(details: SessionContextDetails): SessionContextDetails;
    save(window: BrowserWindow, json: string): Promise<string | null>;
  };
  /** Dictée (issue #46). */
  readonly dictation: DictationService;
  readonly speech: SpeechService;
  readonly mail: MailService;
  /** Tâches planifiées application fermée (issue #37). */
  readonly backgroundTasks: BackgroundTasks;
  readonly browser: {
    state(): BrowserState;
    open(url: string): Promise<BrowserState>;
    navigate(action: "back" | "forward" | "reload" | "stop"): void;
    setBounds(window: BrowserWindow, bounds: BrowserBounds | null): void;
    connections(): Promise<BrowserConnection[]>;
    profiles(): BrowserProfile[];
    profileSites(profileId: string): BrowserSite[];
    import(profileId: string, domains: readonly string[]): Promise<BrowserImportResult>;
    revoke(domain: string | null): Promise<void>;
  };
  readonly usageReport: () => Promise<UsageReport>;
  readonly aboutInfo: () => AboutInfo;
  readonly appUpdate: {
    state(): AppUpdateState;
    check(): Promise<AppUpdateState>;
    install(): Promise<AppUpdateState>;
  };
  readonly takeReleaseNotice: () => Promise<boolean>;
  readonly assistants: (sessionId: string | undefined) => AssistantCatalog;
  /** Atelier d'assistants (A3, issue #94): the main process validates every definition. */
  readonly assistantWorkshop: {
    readonly state: () => AssistantWorkshopState;
    readonly history: (id: string) => readonly AssistantVersionInfo[];
    readonly version: (id: string, version: number) => AssistantDefinition;
    readonly save: (definition: unknown) => AssistantDefinition;
    readonly remove: (id: string) => void;
    readonly discardDraft: (id: string) => void;
    readonly restore: (id: string, version: number) => AssistantDefinition;
    readonly exportPackage: (window: BrowserWindow, id: string) => Promise<string | null>;
    readonly importFile: (window: BrowserWindow) => Promise<readonly AssistantDefinition[]>;
    readonly trial: (definition: unknown, request: string) => Promise<AssistantTrialResult>;
  };
  /** Missions (A4, issue #95): the main process validates every mission and reaction. */
  readonly missions: {
    readonly state: () => MissionsState;
    /** Asks the user to approve a new or changed trigger or action (issue #84). */
    readonly save: (
      window: BrowserWindow,
      id: string | null,
      mission: unknown,
    ) => Promise<MissionDefinition>;
    readonly setStatus: (id: string, status: "active" | "paused") => Promise<void>;
    readonly remove: (id: string) => Promise<void>;
    readonly run: (id: string) => Promise<MissionRun>;
    readonly react: (reaction: MissionReactionInput) => Promise<void>;
    readonly chooseFolder: (window: BrowserWindow) => Promise<string | null>;
  };
  /** Watches: created by the agent only; the window shows and stops them. */
  readonly watches: {
    readonly list: () => readonly WatchSummary[];
    readonly stop: (id: string) => Promise<void>;
  };
  /** Notebooks (A5, issue #96): lessons are validated and cleaned of secrets in the main process. */
  readonly notebooks: {
    readonly state: () => NotebookState;
    readonly update: (update: LessonUpdate) => Promise<void>;
    readonly add: (assistantId: string, text: string) => Promise<Lesson>;
    readonly merge: (assistantId: string) => Promise<void>;
  };
  readonly approvals: {
    readonly state: (sessionId: string) => ApprovalModeState;
    readonly set: (sessionId: string, mode: unknown) => ApprovalModeState;
  };
  readonly audit: {
    readonly state: () => AuditState;
    readonly query: (query: AuditQuery) => readonly AuditEvent[];
    readonly export: (
      window: BrowserWindow,
      query: AuditQuery,
      format: "jsonl" | "csv",
    ) => Promise<boolean>;
  };
  readonly runProposedCommand: (
    window: BrowserWindow,
    workspaceId: string,
    command: string,
  ) => Promise<RunCommandResult>;
  readonly sideConversations: {
    start(excerpt: string, question: string): Promise<SideConversationView>;
    ask(id: string, question: string): Promise<SideConversationView>;
    close(id: string): void;
  };
  readonly auth: {
    state(): AuthState;
    signIn(providerId: string): Promise<AuthState>;
    cancel(): void;
    signOut(): Promise<AuthState>;
  };
  readonly theme: ThemeManager;
  readonly editors: EditorService;
  readonly openExternal: (url: string) => Promise<void>;
  /** The application menu shows the new shortcuts. */
  readonly shortcutsChanged: () => void;
  readonly pickWorkspace: (window: BrowserWindow) => Promise<DesktopAppState>;
  readonly createLoginCallbacks: (
    window: BrowserWindow,
  ) => Parameters<DesktopAppStore["loginProvider"]>[2];
  readonly providerBudgets: () => Promise<readonly ProviderBudget[]>;
  readonly probeCustomProviderModels: (
    input: CustomProviderProbeInput,
  ) => Promise<CustomProviderProbeResult>;
  readonly notificationPermission: () => NotificationPermissionService | undefined;
  readonly terminal: () => TerminalService;
  readonly optionalTerminal: () => TerminalService | undefined;
  readonly setTerminalFocused: (webContentsId: number, focused: boolean) => void;
  readonly setSidePanelFocused: (webContentsId: number, focused: boolean) => void;
  readonly setShortcutCapture: (webContentsId: number, active: boolean) => void;
  readonly setTransparency: (enabled: boolean) => void;
  readonly pickComposerAttachments: (
    window: BrowserWindow,
    existing?: readonly ComposerAttachment[],
  ) => Promise<readonly ComposerAttachment[] | undefined>;
  readonly validateComposerAttachments: (
    attachments: readonly ComposerAttachment[],
  ) => readonly ComposerAttachment[];
  readonly listWorkspaceFiles: (
    workspacePath: string,
    options?: { readonly force?: boolean },
  ) => Promise<readonly unknown[]>;
  readonly readWorkspaceFile: (workspacePath: string, filePath: string) => Promise<unknown>;
  readonly revealWorkspaceFile: (workspacePath: string, filePath: string) => Promise<void>;
  readonly getChangedFiles: (workspacePath: string) => Promise<ChangedFilesResult>;
  readonly getFileDiff: (workspacePath: string, filePath: string) => Promise<string>;
  readonly stageFile: (
    workspacePath: string,
    filePath: string,
    options: { readonly sourcePath?: string },
  ) => Promise<void>;
  readonly relaunchApplication: () => void;
  readonly openSessionInNewWindow: (target: WorkspaceSessionTarget) => void;
}

export interface RegisterDesktopIpcOptions {
  readonly windows: WindowOwner;
  readonly owners: DesktopIpcOwners;
  readonly capabilities: DesktopIpcCapabilities;
}

function senderWindow(windows: WindowOwner, event: IpcMainInvokeEvent): BrowserWindow {
  return windows.windowForSender(event.sender);
}

export function registerDesktopIpc({
  windows,
  owners,
  capabilities,
}: RegisterDesktopIpcOptions): void {
  const handleMainFrame = mainFrameHandler(windows);
  registerReviewRequests(handleMainFrame, owners.review);
  registerExtensionViewRequests(handleMainFrame, windows, owners.extensionViews);
  const workbench = new WorkbenchRequests(owners.workbench);
  const workbenchSenders = new WeakSet<Electron.WebContents>();
  const trackWorkbenchSender = (sender: Electron.WebContents) => {
    if (!workbenchSenders.has(sender)) {
      workbenchSenders.add(sender);
      sender.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
        if (isMainFrame && !isInPlace) workbench.resetRenderer(sender);
      });
      sender.once("destroyed", () => workbench.resetRenderer(sender));
    }
    return sender;
  };
  handleMainFrame(desktopIpc.getTaskWorkbenchTemplate, expectSessionTarget, (target, request) => {
    trackWorkbenchSender(request.contents);
    return workbench.get(target);
  });
  handleMainFrame(
    desktopIpc.saveTaskWorkbenchTemplate,
    expectSaveTaskWorkbenchTemplateInput,
    (input, request) => workbench.save(trackWorkbenchSender(request.contents), input),
  );
  const run = (event: IpcMainInvokeEvent, action: () => Promise<DesktopAppState>) =>
    windows.runStateAction(senderWindow(windows, event), action);
  /**
   * Options reserved for administrators (issue #32, decision D13): providers and models, MCP
   * servers, extensions and skills, full access, the audit log. The renderer hides them; this
   * refuses them for anyone else.
   */
  const requireAdmin = () => {
    if (capabilities.currentUser()?.isAdmin !== true) {
      throw new Error("Réservé aux administrateurs de Jarvis.");
    }
  };
  const admin = (event: IpcMainInvokeEvent, action: () => Promise<DesktopAppState>) =>
    run(event, () => {
      requireAdmin();
      return action();
    });
  const immediate = (event: IpcMainInvokeEvent, action: () => Promise<DesktopAppState>) =>
    windows.runImmediateStateAction(senderWindow(windows, event), action);
  const requireWorkspacePath = (event: IpcMainInvokeEvent, rawWorkspaceId: unknown): string => {
    windows.windowForSender(event.sender);
    const workspaceId = expectNonEmptyString(rawWorkspaceId, "workspaceId");
    const workspacePath = owners.workspace.getWorkspacePath(workspaceId);
    if (!workspacePath) {
      throw new Error(`Unknown workspace: ${workspaceId}`);
    }
    return workspacePath;
  };
  const reportLimit = (event: IpcMainInvokeEvent, error: ComposerAttachmentLimitError) =>
    run(event, () => owners.conversation.withError(error));
  const runCatchingLimits = async (
    event: IpcMainInvokeEvent,
    action: () => Promise<DesktopAppState>,
  ): Promise<DesktopAppState> => {
    try {
      return await action();
    } catch (error) {
      if (error instanceof ComposerAttachmentLimitError) {
        return reportLimit(event, error);
      }
      throw error;
    }
  };

  ipcMain.handle(desktopIpc.getVault, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.vault.state();
  });
  ipcMain.handle(desktopIpc.setVaultSecret, (event, name: unknown, value: unknown) => {
    windows.windowForSender(event.sender);
    if (typeof name !== "string" || typeof value !== "string") {
      throw new Error("Invalid vault secret");
    }
    return capabilities.vault.set(name, value);
  });
  ipcMain.handle(desktopIpc.deleteVaultSecret, (event, name: unknown) => {
    windows.windowForSender(event.sender);
    if (typeof name !== "string") throw new Error("Invalid vault secret name");
    return capabilities.vault.delete(name);
  });
  ipcMain.handle(
    desktopIpc.revokeSecretGrant,
    (event, secret: unknown, scope: unknown, target: unknown) => {
      windows.windowForSender(event.sender);
      if (
        typeof secret !== "string" ||
        (scope !== "session" && scope !== "project") ||
        typeof target !== "string"
      ) {
        throw new Error("Invalid secret grant");
      }
      return capabilities.vault.revokeGrant(secret, scope, target);
    },
  );
  registerPackagesIpc(capabilities.packages, handleMainFrame, requireAdmin);
  ipcMain.handle(desktopIpc.setBuiltinPackageEnabled, (event, id: unknown, enabled: unknown) => {
    if (!isBuiltinPackageId(id)) throw new TypeError("Unknown built-in package");
    return admin(event, () => owners.state.setBuiltinPackageEnabled(id, enabled === true));
  });
  ipcMain.handle(desktopIpc.getManagedSettings, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.managedSettings.list();
  });
  ipcMain.handle(desktopIpc.setManagedSetting, (event, key: unknown, value: unknown) => {
    windows.windowForSender(event.sender);
    if (typeof key !== "string") throw new Error("Invalid setting key");
    // The settings owner checks the key, the value's type and the agency's lock.
    capabilities.managedSettings.set(key, value);
    return capabilities.managedSettings.list();
  });
  ipcMain.handle(desktopIpc.getAppConfig, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.appConfig.state();
  });
  ipcMain.handle(desktopIpc.checkAppConfig, (event, text: unknown) => {
    windows.windowForSender(event.sender);
    if (typeof text !== "string") throw new Error("Invalid configuration text");
    return capabilities.appConfig.check(text);
  });
  ipcMain.handle(desktopIpc.saveAppConfig, (event, text: unknown) => {
    windows.windowForSender(event.sender);
    if (typeof text !== "string") throw new Error("Invalid configuration text");
    return capabilities.appConfig.save(text);
  });
  ipcMain.handle(desktopIpc.getAuthState, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.auth.state();
  });
  ipcMain.handle(desktopIpc.signIn, (event, providerId: unknown) => {
    windows.windowForSender(event.sender);
    if (typeof providerId !== "string" || providerId.length > 64) {
      throw new Error("Invalid identity provider");
    }
    return capabilities.auth.signIn(providerId);
  });
  ipcMain.handle(desktopIpc.cancelSignIn, (event) => {
    windows.windowForSender(event.sender);
    capabilities.auth.cancel();
  });
  ipcMain.handle(desktopIpc.signOut, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.auth.signOut();
  });
  ipcMain.handle(desktopIpc.startSideConversation, (event, excerpt: unknown, question: unknown) => {
    windows.windowForSender(event.sender);
    if (typeof excerpt !== "string" || typeof question !== "string") {
      throw new TypeError("excerpt and question must be strings");
    }
    return capabilities.sideConversations.start(excerpt, question);
  });
  ipcMain.handle(desktopIpc.askSideConversation, (event, id: unknown, question: unknown) => {
    windows.windowForSender(event.sender);
    if (typeof id !== "string" || typeof question !== "string") {
      throw new TypeError("id and question must be strings");
    }
    return capabilities.sideConversations.ask(id, question);
  });
  ipcMain.handle(desktopIpc.closeSideConversation, (event, id: unknown) => {
    windows.windowForSender(event.sender);
    if (typeof id !== "string") throw new TypeError("id must be a string");
    capabilities.sideConversations.close(id);
  });
  ipcMain.handle(desktopIpc.runProposedCommand, (event, workspaceId: unknown, command: unknown) => {
    const window = windows.windowForSender(event.sender);
    requireDeveloperMode(capabilities);
    if (typeof workspaceId !== "string" || typeof command !== "string") {
      throw new TypeError("workspaceId and command must be strings");
    }
    return capabilities.runProposedCommand(window, workspaceId, command);
  });
  ipcMain.handle(desktopIpc.getUsageReport, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.usageReport();
  });
  ipcMain.handle(desktopIpc.getAboutInfo, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.aboutInfo();
  });
  ipcMain.handle(desktopIpc.getAppUpdateState, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.appUpdate.state();
  });
  ipcMain.handle(desktopIpc.checkAppUpdate, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.appUpdate.check();
  });
  ipcMain.handle(desktopIpc.installAppUpdate, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.appUpdate.install();
  });
  ipcMain.handle(desktopIpc.getAssistants, (event, rawSessionId: unknown) => {
    windows.windowForSender(event.sender);
    if (
      rawSessionId !== undefined &&
      (typeof rawSessionId !== "string" || rawSessionId.length > 200)
    ) {
      throw new Error("Invalid session id.");
    }
    return capabilities.assistants(rawSessionId);
  });
  const workshop = capabilities.assistantWorkshop;
  const assistantId = (raw: unknown): string => {
    if (typeof raw !== "string" || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(raw)) {
      throw new Error("Invalid assistant id.");
    }
    return raw;
  };
  const assistantVersion = (raw: unknown): number => {
    if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 1) {
      throw new Error("Invalid assistant version.");
    }
    return raw;
  };
  ipcMain.handle(desktopIpc.getAssistantWorkshop, (event) => {
    windows.windowForSender(event.sender);
    return workshop.state();
  });
  ipcMain.handle(desktopIpc.getAssistantHistory, (event, id: unknown) => {
    windows.windowForSender(event.sender);
    return workshop.history(assistantId(id));
  });
  ipcMain.handle(desktopIpc.getAssistantVersion, (event, id: unknown, version: unknown) => {
    windows.windowForSender(event.sender);
    return workshop.version(assistantId(id), assistantVersion(version));
  });
  ipcMain.handle(desktopIpc.saveAssistant, (event, definition: unknown) => {
    windows.windowForSender(event.sender);
    return workshop.save(definition);
  });
  ipcMain.handle(desktopIpc.removeAssistant, (event, id: unknown) => {
    windows.windowForSender(event.sender);
    workshop.remove(assistantId(id));
  });
  ipcMain.handle(desktopIpc.discardAssistantDraft, (event, id: unknown) => {
    windows.windowForSender(event.sender);
    workshop.discardDraft(assistantId(id));
  });
  ipcMain.handle(desktopIpc.restoreAssistantVersion, (event, id: unknown, version: unknown) => {
    windows.windowForSender(event.sender);
    return workshop.restore(assistantId(id), assistantVersion(version));
  });
  ipcMain.handle(desktopIpc.exportAssistant, (event, id: unknown) => {
    const window = windows.windowForSender(event.sender);
    return workshop.exportPackage(window, assistantId(id));
  });
  ipcMain.handle(desktopIpc.importAssistants, (event) => {
    const window = windows.windowForSender(event.sender);
    return workshop.importFile(window);
  });
  ipcMain.handle(desktopIpc.runAssistantTrial, (event, definition: unknown, request: unknown) => {
    windows.windowForSender(event.sender);
    if (typeof request !== "string" || request.trim() === "" || request.length > 8000) {
      throw new Error("Invalid trial request.");
    }
    return workshop.trial(definition, request);
  });
  // Missions start the agent: only the app's own frame may touch them.
  const missions = capabilities.missions;
  const missionId = (raw: unknown): string => {
    if (typeof raw !== "string" || !/^[0-9a-f-]{36}$/.test(raw)) {
      throw new Error("Invalid mission id.");
    }
    return raw;
  };
  const missionRequest = (raw: unknown): Record<string, unknown> => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid request.");
    return raw as Record<string, unknown>;
  };
  handleMainFrame(
    desktopIpc.getMissions,
    () => undefined,
    () => missions.state(),
  );
  handleMainFrame(
    desktopIpc.saveMission,
    (raw) => {
      const { id, mission } = missionRequest(raw);
      return { id: id === null ? null : missionId(id), mission };
    },
    ({ id, mission }, request) => missions.save(request.window, id, mission),
  );
  handleMainFrame(
    desktopIpc.setMissionStatus,
    (raw) => {
      const { id, status } = missionRequest(raw);
      if (status !== "active" && status !== "paused") throw new Error("Invalid mission status.");
      const valid: "active" | "paused" = status;
      return { id: missionId(id), status: valid };
    },
    ({ id, status }) => missions.setStatus(id, status),
  );
  handleMainFrame(desktopIpc.removeMission, missionId, (id) => missions.remove(id));
  handleMainFrame(desktopIpc.runMission, missionId, (id) => missions.run(id));
  handleMainFrame(
    desktopIpc.reactToMissionRun,
    (raw): MissionReactionInput => {
      const { runId, kind, note } = missionRequest(raw);
      if (kind !== "validate" && kind !== "correct" && kind !== "redo" && kind !== "never") {
        throw new Error("Invalid reaction.");
      }
      if (note !== undefined && (typeof note !== "string" || note.length > 4000)) {
        throw new Error("Invalid reaction note.");
      }
      return { runId: missionId(runId), kind, ...(note ? { note } : {}) };
    },
    (reaction) => missions.react(reaction),
  );
  handleMainFrame(
    desktopIpc.chooseMissionFolder,
    () => undefined,
    (_input, request) => missions.chooseFolder(request.window),
  );
  handleMainFrame(
    desktopIpc.getWatches,
    () => undefined,
    () => capabilities.watches.list(),
  );
  handleMainFrame(
    desktopIpc.stopWatch,
    (raw): string => {
      if (typeof raw !== "string" || !/^[0-9a-f-]{36}$/.test(raw)) {
        throw new Error("Invalid watch id.");
      }
      return raw;
    },
    (id) => capabilities.watches.stop(id),
  );
  // Notebooks feed the assistants' context: only the app's own frame may touch them.
  const notebooks = capabilities.notebooks;
  const lessonText = (raw: unknown): string => {
    if (typeof raw !== "string" || raw.length > MAX_LESSON_TEXT * 2) {
      throw new Error("Invalid lesson text.");
    }
    return raw;
  };
  const LESSON_ACTIONS = new Set([
    "accept",
    "refuse",
    "retire",
    "restore",
    "remove",
    "promote",
    "edit",
  ]);
  handleMainFrame(
    desktopIpc.getNotebook,
    () => undefined,
    () => notebooks.state(),
  );
  handleMainFrame(
    desktopIpc.updateLesson,
    (raw): LessonUpdate => {
      const { id, action, text } = missionRequest(raw);
      if (typeof action !== "string" || !LESSON_ACTIONS.has(action)) {
        throw new Error("Invalid lesson action.");
      }
      if (action === "promote") requireAdmin();
      return {
        id: missionId(id),
        action: action as LessonUpdate["action"],
        ...(text === undefined ? {} : { text: lessonText(text) }),
      };
    },
    (update) => notebooks.update(update),
  );
  handleMainFrame(
    desktopIpc.addLesson,
    (raw) => {
      const request = missionRequest(raw);
      return { assistantId: assistantId(request.assistantId), text: lessonText(request.text) };
    },
    ({ assistantId: id, text }) => notebooks.add(id, text),
  );
  handleMainFrame(desktopIpc.mergeNotebook, assistantId, (id) => notebooks.merge(id));
  ipcMain.handle(desktopIpc.getApprovalMode, (event, rawTarget: unknown) => {
    windows.windowForSender(event.sender);
    return capabilities.approvals.state(expectSessionTarget(rawTarget).sessionId);
  });
  ipcMain.handle(desktopIpc.setApprovalMode, (event, rawTarget: unknown, rawMode: unknown) => {
    windows.windowForSender(event.sender);
    // Full access is for administrators (issue #32).
    if (rawMode === "full") requireAdmin();
    return capabilities.approvals.set(expectSessionTarget(rawTarget).sessionId, rawMode);
  });
  ipcMain.handle(desktopIpc.getAuditState, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.audit.state();
  });
  ipcMain.handle(desktopIpc.queryAudit, (event, rawQuery: unknown) => {
    windows.windowForSender(event.sender);
    requireAdmin();
    return capabilities.audit.query(expectAuditQuery(rawQuery));
  });
  ipcMain.handle(desktopIpc.exportAudit, (event, rawQuery: unknown, rawFormat: unknown) => {
    const window = windows.windowForSender(event.sender);
    requireAdmin();
    if (rawFormat !== "jsonl" && rawFormat !== "csv") throw new Error("Invalid export format");
    return capabilities.audit.export(window, expectAuditQuery(rawQuery), rawFormat);
  });
  ipcMain.handle(desktopIpc.takeReleaseNotice, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.takeReleaseNotice();
  });
  ipcMain.handle(desktopIpc.getDrawioState, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.drawio.state();
  });
  ipcMain.handle(desktopIpc.drawioExport, (event, rawFormat: unknown) => {
    windows.windowForSender(event.sender);
    if (rawFormat !== "svg" && rawFormat !== "png") throw new Error("Invalid export format");
    return capabilities.drawio.export(rawFormat);
  });
  ipcMain.handle(desktopIpc.setDrawioBounds, (event, rawBounds: unknown) => {
    const window = windows.windowForSender(event.sender);
    capabilities.drawio.setBounds(window, expectBrowserBounds(rawBounds));
  });
  ipcMain.handle(desktopIpc.getOfficeEditorState, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.officeEditor.state();
  });
  ipcMain.handle(desktopIpc.officeEditorExport, (event, rawFormat: unknown) => {
    windows.windowForSender(event.sender);
    if (!(OFFICE_EXPORT_FORMATS as readonly unknown[]).includes(rawFormat)) {
      throw new Error("Invalid export format");
    }
    return capabilities.officeEditor.export(rawFormat as OfficeExportFormat);
  });
  ipcMain.handle(desktopIpc.officeEditorOpen, (event) => {
    const window = windows.windowForSender(event.sender);
    return capabilities.officeEditor.openChosen(window);
  });
  ipcMain.handle(desktopIpc.setOfficeEditorBounds, (event, rawBounds: unknown) => {
    const window = windows.windowForSender(event.sender);
    capabilities.officeEditor.setBounds(window, expectBrowserBounds(rawBounds));
  });
  ipcMain.handle(desktopIpc.getBrowserState, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.browser.state();
  });
  ipcMain.handle(desktopIpc.browserOpen, (event, rawUrl: unknown) => {
    windows.windowForSender(event.sender);
    if (typeof rawUrl !== "string" || rawUrl.length > 4096) throw new Error("Invalid address");
    return capabilities.browser.open(rawUrl);
  });
  ipcMain.handle(desktopIpc.browserNavigate, (event, rawAction: unknown) => {
    windows.windowForSender(event.sender);
    if (
      rawAction !== "back" &&
      rawAction !== "forward" &&
      rawAction !== "reload" &&
      rawAction !== "stop"
    ) {
      throw new Error("Invalid browser action");
    }
    capabilities.browser.navigate(rawAction);
  });
  ipcMain.handle(desktopIpc.setBrowserBounds, (event, rawBounds: unknown) => {
    const window = windows.windowForSender(event.sender);
    capabilities.browser.setBounds(window, expectBrowserBounds(rawBounds));
  });
  ipcMain.handle(desktopIpc.browserConnections, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.browser.connections();
  });
  ipcMain.handle(desktopIpc.browserProfiles, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.browser.profiles();
  });
  ipcMain.handle(desktopIpc.browserProfileSites, (event, rawId: unknown) => {
    windows.windowForSender(event.sender);
    return capabilities.browser.profileSites(expectProfileId(rawId));
  });
  ipcMain.handle(desktopIpc.browserImport, (event, rawId: unknown, rawDomains: unknown) => {
    windows.windowForSender(event.sender);
    if (
      !Array.isArray(rawDomains) ||
      rawDomains.length === 0 ||
      rawDomains.length > 500 ||
      !rawDomains.every(isSiteName)
    ) {
      throw new Error("Invalid sites");
    }
    return capabilities.browser.import(expectProfileId(rawId), rawDomains);
  });
  ipcMain.handle(desktopIpc.browserRevoke, (event, rawDomain: unknown) => {
    windows.windowForSender(event.sender);
    if (rawDomain !== null && !isSiteName(rawDomain)) throw new Error("Invalid site");
    return capabilities.browser.revoke(rawDomain);
  });
  ipcMain.handle(desktopIpc.getSandboxStatus, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.sandboxStatus();
  });
  ipcMain.handle(desktopIpc.chooseSandboxFolder, (event) =>
    capabilities.chooseSandboxFolder(windows.windowForSender(event.sender)),
  );
  ipcMain.handle(desktopIpc.getDictation, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.dictation.availability();
  });
  ipcMain.handle(desktopIpc.dictationStart, (event) => {
    windows.windowForSender(event.sender);
    const sender = event.sender;
    return capabilities.dictation.start({
      id: sender.id,
      send: (dictationEvent) => {
        if (!sender.isDestroyed()) sender.send(desktopIpc.dictationEvent, dictationEvent);
      },
      once: (name, listener) => sender.once(name, listener),
    });
  });
  ipcMain.on(desktopIpc.dictationAudio, (event, id: unknown, pcm: unknown) => {
    capabilities.dictation.append(event.sender.id, id, pcm);
  });
  ipcMain.on(desktopIpc.dictationStop, (event, id: unknown) => {
    capabilities.dictation.stop(event.sender.id, id);
  });
  ipcMain.on(desktopIpc.dictationCancel, (event, id: unknown) => {
    capabilities.dictation.cancel(event.sender.id, id);
  });
  ipcMain.handle(desktopIpc.getSpeech, (event) => {
    windows.windowForSender(event.sender);
    return { available: capabilities.speech.available() };
  });
  ipcMain.handle(desktopIpc.speechSynthesize, (event, text: unknown) => {
    windows.windowForSender(event.sender);
    return capabilities.speech.synthesize(event.sender.id, text);
  });
  ipcMain.on(desktopIpc.speechCancel, (event) => {
    capabilities.speech.cancel(event.sender.id);
  });
  ipcMain.handle(desktopIpc.getBackgroundTasks, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.backgroundTasks.state();
  });
  ipcMain.handle(desktopIpc.mailState, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.mail.state();
  });
  ipcMain.handle(desktopIpc.mailFolders, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.mail.folders();
  });
  ipcMain.handle(desktopIpc.mailList, (event, options: unknown) => {
    windows.windowForSender(event.sender);
    return capabilities.mail.list(options);
  });
  ipcMain.handle(desktopIpc.mailRead, (event, folder: unknown, uid: unknown) => {
    windows.windowForSender(event.sender);
    return capabilities.mail.read(folder, uid, true);
  });
  ipcMain.handle(desktopIpc.mailSaveDraft, (event, draft: unknown) => {
    windows.windowForSender(event.sender);
    return capabilities.mail.saveDraft(draft);
  });
  ipcMain.handle(desktopIpc.mailSend, (event, draft: unknown) => {
    windows.windowForSender(event.sender);
    return capabilities.mail.send(draft);
  });
  ipcMain.handle(desktopIpc.mailEvents, (event, from: unknown, to: unknown) => {
    windows.windowForSender(event.sender);
    return capabilities.mail.events(from, to);
  });
  ipcMain.handle(desktopIpc.mailOpenThunderbird, (event, messageId: unknown) => {
    windows.windowForSender(event.sender);
    capabilities.mail.openInThunderbird(messageId);
  });
  ipcMain.handle(desktopIpc.chooseOfficeProgram, (event) => {
    const window = windows.windowForSender(event.sender);
    return capabilities.chooseOfficeProgram(window);
  });
  ipcMain.handle(desktopIpc.getDesktopTools, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.desktopTools();
  });
  ipcMain.handle(desktopIpc.getAppFeatures, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.appFeatures();
  });
  ipcMain.handle(desktopIpc.setUiLocale, (event, locale: unknown) => {
    windows.windowForSender(event.sender);
    if (typeof locale !== "string" || locale.length > 35) throw new Error("Invalid locale");
    capabilities.setUiLocale(locale);
  });
  ipcMain.handle(desktopIpc.restartApp, (event) => {
    windows.windowForSender(event.sender);
    capabilities.appConfig.restart();
  });
  ipcMain.handle(desktopIpc.getCurrentUser, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.currentUser();
  });
  ipcMain.handle(desktopIpc.getNetworkActivity, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.networkActivity();
  });
  ipcMain.handle(desktopIpc.ping, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.ping();
  });
  ipcMain.handle(desktopIpc.getThemeMode, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.theme.getMode();
  });
  ipcMain.handle(desktopIpc.getResolvedTheme, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.theme.getResolvedTheme();
  });
  ipcMain.handle(desktopIpc.setThemeMode, (event, rawMode: unknown) => {
    windows.windowForSender(event.sender);
    const mode = expectThemeMode(rawMode);
    capabilities.theme.setMode(mode);
    return run(event, () => owners.state.setThemeMode(mode));
  });
  ipcMain.handle(desktopIpc.setThemePresetId, (event, rawPresetId: unknown) => {
    const presetId = expectThemePresetId(rawPresetId);
    return run(event, () => owners.state.setThemePresetId(presetId));
  });
  ipcMain.handle(desktopIpc.setAppearance, (event, rawAppearance: unknown) => {
    // Any unknown or out-of-range value takes its default.
    const appearance = toAppearanceState(rawAppearance);
    return run(event, () => owners.state.setAppearance(appearance));
  });
  ipcMain.handle(desktopIpc.setShortcuts, (event, rawShortcuts: unknown) => {
    // Unknown commands, invalid or reserved chords are dropped.
    const shortcuts = toShortcutBindings(rawShortcuts);
    return run(event, async () => {
      const state = await owners.state.setShortcuts(shortcuts);
      capabilities.shortcutsChanged();
      return state;
    });
  });
  ipcMain.handle(desktopIpc.openExternal, (event, rawUrl: unknown) => {
    windows.windowForSender(event.sender);
    return capabilities.openExternal(expectString(rawUrl, "url"));
  });
  ipcMain.handle(desktopIpc.relaunchApplication, (event) => {
    windows.windowForSender(event.sender);
    capabilities.relaunchApplication();
  });
  ipcMain.handle(desktopIpc.stateRequest, (event) =>
    owners.state.getStateForView(windows.viewForSender(event.sender)),
  );
  ipcMain.handle(desktopIpc.selectedTranscriptRequest, (event) =>
    owners.state.getSelectedTranscriptForView(windows.viewForSender(event.sender)),
  );
  ipcMain.on(desktopIpc.selectedTranscriptResend, (event) => {
    windows.resendSelectedTranscript(event.sender);
  });

  handleMainFrame(
    desktopIpc.listSshHosts,
    () => undefined,
    () => listSshHosts(),
  );
  handleMainFrame(
    desktopIpc.browseSshDirectory,
    (raw) => {
      if (!Array.isArray(raw)) throw new Error("Invalid SSH directory request");
      return {
        host: expectNonEmptyString(raw[0], "host"),
        path: expectOptionalString(raw[1], "directory") ?? "",
      };
    },
    async ({ host, path }) => {
      await capabilities.sshNetworkCheck(host);
      return browseSshDirectory(host, path);
    },
  );
  const sshAlias = (raw: unknown) => {
    const alias = expectNonEmptyString(raw, "alias");
    if (!SSH_ALIAS_PATTERN.test(alias)) throw new Error("Invalid SSH host");
    return alias;
  };
  handleMainFrame(
    desktopIpc.getSshConfig,
    () => undefined,
    () => readSshConfig(),
  );
  handleMainFrame(desktopIpc.saveSshHost, validateSshHostInput, (host) => saveSshHost(host));
  handleMainFrame(desktopIpc.deleteSshHost, sshAlias, (alias) => deleteSshHost(alias));
  handleMainFrame(desktopIpc.sshEffectiveOptions, sshAlias, (alias) => sshEffectiveOptions(alias));
  handleMainFrame(
    desktopIpc.generateSshKey,
    (raw) => expectNonEmptyString(raw, "name"),
    (name) => generateSshKey(name),
  );
  handleMainFrame(desktopIpc.testSshHost, sshAlias, async (alias): Promise<SshTestResult> => {
    try {
      await capabilities.sshNetworkCheck(alias);
      return await testSshConnection(alias);
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });
  ipcMain.handle(desktopIpc.addWorkspacePath, (event, rawPath: unknown) =>
    run(event, async () => {
      const workspacePath = expectNonEmptyString(rawPath, "workspacePath");
      const remote = parseSshWorkspace(workspacePath);
      if (remote) {
        await browseSshDirectory(remote.host, remote.path);
        await installRemoteHost(workspacePath);
      }
      return owners.workspace.addWorkspace(workspacePath);
    }),
  );
  ipcMain.handle(desktopIpc.pickWorkspace, (event) =>
    capabilities.pickWorkspace(senderWindow(windows, event)),
  );
  ipcMain.handle(desktopIpc.selectWorkspace, (event, rawWorkspaceId: unknown) =>
    run(event, () =>
      owners.workspace.selectWorkspace(expectNonEmptyString(rawWorkspaceId, "workspaceId")),
    ),
  );
  ipcMain.handle(
    desktopIpc.renameWorkspace,
    (event, rawWorkspaceId: unknown, rawDisplayName: unknown) =>
      run(event, () =>
        owners.workspace.renameWorkspace(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectString(rawDisplayName, "displayName"),
        ),
      ),
  );
  ipcMain.handle(desktopIpc.removeWorkspace, (event, rawWorkspaceId: unknown) =>
    run(event, () =>
      owners.workspace.removeWorkspace(expectNonEmptyString(rawWorkspaceId, "workspaceId")),
    ),
  );
  ipcMain.handle(desktopIpc.reorderWorkspaces, (event, rawOrder: unknown) =>
    run(event, () => owners.workspace.reorderWorkspaces(expectStringArray(rawOrder, "order"))),
  );
  ipcMain.handle(desktopIpc.reorderPinnedSessions, (event, rawOrder: unknown) =>
    run(event, () =>
      owners.conversation.reorderPinnedSessions(expectStringArray(rawOrder, "order")),
    ),
  );
  ipcMain.handle(desktopIpc.openWorkspaceInFinder, async (event, rawWorkspaceId: unknown) => {
    await shell.openPath(requireWorkspacePath(event, rawWorkspaceId));
  });
  ipcMain.handle(desktopIpc.listEditors, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.editors.list();
  });
  ipcMain.handle(desktopIpc.setPreferredEditor, (event, rawEditorId: unknown) => {
    windows.windowForSender(event.sender);
    return capabilities.editors.select(expectNonEmptyString(rawEditorId, "editorId"));
  });
  ipcMain.handle(
    desktopIpc.openWorkspaceInEditor,
    async (event, rawWorkspaceId: unknown, rawEditorId: unknown) => {
      const workspacePath = requireWorkspacePath(event, rawWorkspaceId);
      const editorId = expectNonEmptyString(rawEditorId, "editorId");
      return capabilities.editors.open(workspacePath, editorId);
    },
  );
  ipcMain.handle(desktopIpc.createWorktree, (event, rawInput: unknown) =>
    run(event, () => {
      requireBuiltin(capabilities, owners.state, "worktrees");
      return owners.workspace.createWorktree(expectCreateWorktreeInput(rawInput));
    }),
  );
  ipcMain.handle(desktopIpc.removeWorktree, (event, rawInput: unknown) =>
    run(event, () => owners.workspace.removeWorktree(expectRemoveWorktreeInput(rawInput))),
  );
  ipcMain.handle(desktopIpc.syncCurrentWorkspace, (event) =>
    run(event, () => owners.workspace.syncCurrentWorkspace()),
  );

  ipcMain.handle(desktopIpc.selectSession, (event, rawTarget: unknown) => {
    const target = expectSessionTarget(rawTarget);
    return run(event, () => owners.conversation.selectSession(target));
  });
  ipcMain.handle(desktopIpc.renameSession, (event, rawTarget: unknown, rawTitle: unknown) => {
    const target = expectSessionTarget(rawTarget);
    const title = expectString(rawTitle, "title");
    return run(event, () => owners.conversation.renameSession(target, title));
  });
  ipcMain.handle(desktopIpc.archiveSession, (event, rawTarget: unknown) => {
    const target = expectSessionTarget(rawTarget);
    return run(event, () => owners.conversation.archiveSession(target));
  });
  ipcMain.handle(desktopIpc.unarchiveSession, (event, rawTarget: unknown) => {
    const target = expectSessionTarget(rawTarget);
    return run(event, () => owners.conversation.unarchiveSession(target));
  });
  ipcMain.handle(desktopIpc.markSessionRead, (event, rawTarget: unknown) => {
    const target = expectSessionTarget(rawTarget);
    return run(event, () => owners.conversation.markSessionRead(target));
  });
  ipcMain.handle(desktopIpc.setSessionPinned, (event, rawTarget: unknown, rawPinned: unknown) => {
    const target = expectSessionTarget(rawTarget);
    const pinned = expectBoolean(rawPinned, "pinned");
    // Pin metadata has an explicit target and must not wait for an active prompt to finish.
    return immediate(event, () => owners.conversation.setSessionPinned(target, pinned));
  });
  ipcMain.handle(desktopIpc.setSessionMark, (event, rawTarget: unknown, rawChange: unknown) => {
    const target = expectSessionTarget(rawTarget);
    if (!isThreadMarkChange(rawChange)) throw new Error("Invalid thread mark change.");
    return immediate(event, () => owners.conversation.setSessionMark(target, rawChange));
  });
  ipcMain.handle(desktopIpc.openSessionInNewWindow, (event, rawTarget: unknown) => {
    senderWindow(windows, event);
    capabilities.openSessionInNewWindow(expectSessionTarget(rawTarget));
  });
  ipcMain.handle(desktopIpc.searchSessions, (event, rawQuery: unknown) => {
    senderWindow(windows, event);
    if (typeof rawQuery !== "string" || rawQuery.length > 200) throw new Error("Invalid search.");
    return owners.conversation.searchSessions(rawQuery);
  });
  ipcMain.handle(desktopIpc.setActiveView, (event, rawView: unknown) => {
    const view = expectAppView(rawView);
    return run(event, () => owners.state.setActiveView(view));
  });
  ipcMain.handle(desktopIpc.setSidebarCollapsed, (event, rawCollapsed: unknown) =>
    run(event, () => owners.state.setSidebarCollapsed(expectBoolean(rawCollapsed, "collapsed"))),
  );
  ipcMain.handle(desktopIpc.createProject, (event, rawName: unknown, rawWorkspaceIds: unknown) =>
    run(event, () => {
      const workspaceIds =
        rawWorkspaceIds === undefined
          ? []
          : Array.isArray(rawWorkspaceIds) && rawWorkspaceIds.every((id) => typeof id === "string")
            ? (rawWorkspaceIds as string[])
            : (() => {
                throw new TypeError("workspaceIds must be a list of strings");
              })();
      return owners.state.createProject(expectProjectName(rawName), workspaceIds);
    }),
  );
  ipcMain.handle(desktopIpc.renameProject, (event, rawId: unknown, rawName: unknown) =>
    run(event, () =>
      owners.state.renameProject(
        expectNonEmptyString(rawId, "projectId"),
        expectProjectName(rawName),
      ),
    ),
  );
  ipcMain.handle(desktopIpc.deleteProject, (event, rawId: unknown) =>
    run(event, () => owners.state.deleteProject(expectNonEmptyString(rawId, "projectId"))),
  );
  ipcMain.handle(
    desktopIpc.setWorkspaceProject,
    (event, rawWorkspaceId: unknown, rawProjectId: unknown) =>
      run(event, () =>
        owners.state.setWorkspaceProject(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          rawProjectId === null ? null : expectNonEmptyString(rawProjectId, "projectId"),
        ),
      ),
  );
  ipcMain.handle(desktopIpc.setThreadGrouping, (event, rawGrouping: unknown) =>
    run(event, () => owners.state.setThreadGrouping(expectThreadGrouping(rawGrouping))),
  );
  ipcMain.handle(
    desktopIpc.setWorkspaceCollapsed,
    (event, rawWorkspaceId: unknown, rawCollapsed: unknown) => {
      const workspaceId = expectNonEmptyString(rawWorkspaceId, "workspaceId");
      const collapsed = expectBoolean(rawCollapsed, "collapsed");
      return run(event, () => owners.state.setWorkspaceCollapsed(workspaceId, collapsed));
    },
  );

  ipcMain.handle(desktopIpc.refreshRuntime, (event, rawWorkspaceId: unknown) =>
    run(event, () =>
      owners.settings.refreshRuntime(expectOptionalString(rawWorkspaceId, "workspaceId")),
    ),
  );
  ipcMain.handle(desktopIpc.setModelSettingsScopeMode, (event, rawMode: unknown) => {
    const mode = expectModelSettingsScopeMode(rawMode);
    return run(event, () => owners.settings.setModelSettingsScopeMode(mode));
  });
  ipcMain.handle(
    desktopIpc.setSessionModel,
    (
      event,
      rawWorkspaceId: unknown,
      rawSessionId: unknown,
      rawProvider: unknown,
      rawModel: unknown,
    ) =>
      run(event, () =>
        owners.conversation.setSessionModel(
          {
            workspaceId: expectNonEmptyString(rawWorkspaceId, "workspaceId"),
            sessionId: expectNonEmptyString(rawSessionId, "sessionId"),
          },
          expectNonEmptyString(rawProvider, "provider"),
          expectNonEmptyString(rawModel, "modelId"),
        ),
      ),
  );
  ipcMain.handle(
    desktopIpc.setDefaultModel,
    (event, rawWorkspaceId: unknown, rawProvider: unknown, rawModel: unknown) =>
      run(event, () =>
        owners.settings.setDefaultModel(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectNonEmptyString(rawProvider, "provider"),
          expectNonEmptyString(rawModel, "modelId"),
        ),
      ),
  );
  ipcMain.handle(
    desktopIpc.setDefaultThinkingLevel,
    (event, rawWorkspaceId: unknown, thinkingLevel: unknown) =>
      run(event, () =>
        owners.settings.setDefaultThinkingLevel(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectOptionalThinkingLevel(thinkingLevel),
        ),
      ),
  );
  ipcMain.handle(
    desktopIpc.setSessionThinkingLevel,
    (event, rawWorkspaceId: unknown, rawSessionId: unknown, thinkingLevel: unknown) =>
      run(event, () =>
        owners.conversation.setSessionThinkingLevel(
          {
            workspaceId: expectNonEmptyString(rawWorkspaceId, "workspaceId"),
            sessionId: expectNonEmptyString(rawSessionId, "sessionId"),
          },
          expectThinkingLevel(thinkingLevel),
        ),
      ),
  );
  ipcMain.handle(
    desktopIpc.loginProvider,
    (event, rawWorkspaceId: unknown, rawProviderId: unknown) => {
      const window = senderWindow(windows, event);
      requireAdmin();
      return windows.runUnscopedStateAction(window, () =>
        owners.settings.loginProvider(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectNonEmptyString(rawProviderId, "providerId"),
          capabilities.createLoginCallbacks(window),
        ),
      );
    },
  );
  ipcMain.handle(
    desktopIpc.logoutProvider,
    (event, rawWorkspaceId: unknown, rawProviderId: unknown) =>
      admin(event, () =>
        owners.settings.logoutProvider(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectNonEmptyString(rawProviderId, "providerId"),
        ),
      ),
  );
  ipcMain.handle(
    desktopIpc.setProviderApiKey,
    (event, rawWorkspaceId: unknown, rawProviderId: unknown, rawApiKey: unknown) =>
      admin(event, () =>
        owners.settings.setProviderApiKey(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectNonEmptyString(rawProviderId, "providerId"),
          expectString(rawApiKey, "apiKey"),
        ),
      ),
  );
  ipcMain.handle(
    desktopIpc.setEnableSkillCommands,
    (event, rawWorkspaceId: unknown, rawEnabled: unknown) =>
      run(event, () =>
        owners.settings.setEnableSkillCommands(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectBoolean(rawEnabled, "enabled"),
        ),
      ),
  );
  ipcMain.handle(desktopIpc.listCustomProviders, (event) => {
    windows.windowForSender(event.sender);
    return owners.settings.listCustomProviders();
  });
  ipcMain.handle(
    desktopIpc.setCustomProvider,
    (event, rawWorkspaceId: unknown, rawConfig: unknown) =>
      admin(event, () =>
        owners.settings.setCustomProvider(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectCustomProviderConfig(rawConfig),
        ),
      ),
  );
  ipcMain.handle(
    desktopIpc.deleteCustomProvider,
    (event, rawWorkspaceId: unknown, rawProviderId: unknown) =>
      admin(event, () =>
        owners.settings.deleteCustomProvider(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectNonEmptyString(rawProviderId, "providerId"),
        ),
      ),
  );
  ipcMain.handle(desktopIpc.getProviderBudgets, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.providerBudgets();
  });
  ipcMain.handle(desktopIpc.probeCustomProviderModels, (event, rawInput: unknown) => {
    windows.windowForSender(event.sender);
    requireAdmin();
    return capabilities.probeCustomProviderModels(expectCustomProviderProbeInput(rawInput));
  });
  ipcMain.handle(
    desktopIpc.setScopedModelPatterns,
    (event, rawWorkspaceId: unknown, rawPatterns: unknown) =>
      run(event, () =>
        owners.settings.setScopedModelPatterns(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectStringArray(rawPatterns, "patterns"),
        ),
      ),
  );
  ipcMain.handle(
    desktopIpc.setSkillEnabled,
    (event, rawWorkspaceId: unknown, rawFilePath: unknown, rawEnabled: unknown) =>
      admin(event, () =>
        owners.settings.setSkillEnabled(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectNonEmptyString(rawFilePath, "filePath"),
          expectBoolean(rawEnabled, "enabled"),
        ),
      ),
  );
  ipcMain.handle(
    desktopIpc.setExtensionEnabled,
    (event, rawWorkspaceId: unknown, rawFilePath: unknown, rawEnabled: unknown) =>
      admin(event, () =>
        owners.settings.setExtensionEnabled(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectNonEmptyString(rawFilePath, "filePath"),
          expectBoolean(rawEnabled, "enabled"),
        ),
      ),
  );
  ipcMain.handle(desktopIpc.listMcpServers, (event, rawWorkspaceId: unknown) => {
    windows.windowForSender(event.sender);
    return owners.settings.listMcpServers(expectNonEmptyString(rawWorkspaceId, "workspaceId"));
  });
  ipcMain.handle(desktopIpc.addMcpServer, (event, rawWorkspaceId: unknown, rawServer: unknown) =>
    admin(event, () =>
      owners.settings.addMcpServer(
        expectNonEmptyString(rawWorkspaceId, "workspaceId"),
        expectNewMcpServerInput(rawServer),
      ),
    ),
  );
  ipcMain.handle(desktopIpc.removeMcpServer, (event, rawWorkspaceId: unknown, rawName: unknown) =>
    admin(event, () =>
      owners.settings.removeMcpServer(
        expectNonEmptyString(rawWorkspaceId, "workspaceId"),
        expectNonEmptyString(rawName, "name"),
      ),
    ),
  );
  ipcMain.handle(
    desktopIpc.setMcpServerEnabled,
    (event, rawWorkspaceId: unknown, rawScope: unknown, rawName: unknown, rawEnabled: unknown) =>
      admin(event, () =>
        owners.settings.setMcpServerEnabled(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectMcpServerScope(rawScope),
          expectNonEmptyString(rawName, "name"),
          expectBoolean(rawEnabled, "enabled"),
        ),
      ),
  );
  ipcMain.handle(
    desktopIpc.setCodemodeAlwaysOn,
    (event, rawWorkspaceId: unknown, rawAlwaysOn: unknown) =>
      run(event, () =>
        owners.settings.setCodemodeAlwaysOn(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectBoolean(rawAlwaysOn, "alwaysOn"),
        ),
      ),
  );
  ipcMain.handle(
    desktopIpc.respondToHostUiRequest,
    (event, rawWorkspaceId: unknown, rawSessionId: unknown, rawResponse: unknown) =>
      immediate(event, () =>
        owners.conversation.respondToHostUiRequest(
          {
            workspaceId: expectNonEmptyString(rawWorkspaceId, "workspaceId"),
            sessionId: expectNonEmptyString(rawSessionId, "sessionId"),
          },
          expectHostUiResponse(rawResponse),
        ),
      ),
  );
  ipcMain.handle(desktopIpc.setNotificationPreferences, (event, rawPreferences: unknown) =>
    run(event, () =>
      owners.settings.setNotificationPreferences(expectNotificationPreferences(rawPreferences)),
    ),
  );
  ipcMain.handle(desktopIpc.setIntegratedTerminalShell, (event, rawShellPath: unknown) =>
    run(event, () =>
      owners.settings.setIntegratedTerminalShell(expectString(rawShellPath, "shellPath")),
    ),
  );
  ipcMain.handle(desktopIpc.setEnableTransparency, async (event, rawEnabled: unknown) => {
    const window = senderWindow(windows, event);
    const enabled = expectBoolean(rawEnabled, "enabled");
    return windows.runUnscopedStateAction(window, async () => {
      const state = await owners.settings.setEnableTransparency(enabled);
      capabilities.setTransparency(enabled);
      return state;
    });
  });

  registerTerminalIpc(windows, capabilities, owners.state);

  ipcMain.handle(desktopIpc.getNotificationPermissionStatus, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.notificationPermission()?.getCurrentStatus() ?? Promise.resolve("unknown");
  });
  ipcMain.handle(desktopIpc.requestNotificationPermission, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.notificationPermission()?.requestPermission() ?? Promise.resolve("unknown");
  });
  ipcMain.handle(desktopIpc.openSystemNotificationSettings, (event) => {
    windows.windowForSender(event.sender);
    return capabilities.notificationPermission()?.openSystemSettings() ?? Promise.resolve();
  });

  ipcMain.handle(desktopIpc.createSession, (event, rawInput: unknown) =>
    run(event, () => owners.conversation.createSession(expectCreateSessionInput(rawInput))),
  );
  ipcMain.handle(desktopIpc.startThread, (event, rawInput: unknown) => {
    const input = expectStartThreadInput(rawInput);
    if (input.environment === "worktree") requireBuiltin(capabilities, owners.state, "worktrees");
    if (input.attachments?.length) {
      assertComposerAttachmentPixels(input.attachments);
    }
    return run(event, () => owners.conversation.startThread(input));
  });
  ipcMain.handle(desktopIpc.forkThread, (event, rawInput: unknown) =>
    run(event, () => {
      const input = expectForkThreadInput(rawInput);
      if (input.environment === "worktree") requireBuiltin(capabilities, owners.state, "worktrees");
      return owners.conversation.forkThread(input);
    }),
  );
  ipcMain.handle(desktopIpc.sendChildThreadFollowUp, (event, rawInput: unknown) =>
    run(event, () =>
      owners.orchestration.sendChildThreadFollowUp(expectSendChildThreadFollowUpInput(rawInput)),
    ),
  );
  ipcMain.handle(desktopIpc.setChildSupervisionLoop, (event, rawInput: unknown) =>
    run(event, () =>
      owners.orchestration.setChildSupervisionLoop(expectSetChildSupervisionLoopInput(rawInput)),
    ),
  );
  ipcMain.handle(desktopIpc.createScheduledTask, (event, rawInput: unknown) =>
    run(event, () =>
      owners.scheduledTasks.createScheduledTask(expectCreateScheduledTaskInput(rawInput)),
    ),
  );
  ipcMain.handle(desktopIpc.updateScheduledTask, (event, rawId: unknown, rawPatch: unknown) =>
    run(event, () =>
      owners.scheduledTasks.updateScheduledTask(
        expectNonEmptyString(rawId, "id"),
        expectUpdateScheduledTaskInput(rawPatch),
      ),
    ),
  );
  ipcMain.handle(desktopIpc.deleteScheduledTask, (event, rawId: unknown) =>
    run(event, () => owners.scheduledTasks.deleteScheduledTask(expectNonEmptyString(rawId, "id"))),
  );
  ipcMain.handle(desktopIpc.beginScheduledTaskInterview, (event) =>
    run(event, () => owners.scheduledTasks.beginScheduledTaskInterview()),
  );
  ipcMain.handle(
    desktopIpc.openSkillInFinder,
    (event, rawWorkspaceId: unknown, rawFilePath: unknown) => {
      windows.windowForSender(event.sender);
      return openOwnedFileInFinder(
        owners.settings.getSkillFilePath(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectNonEmptyString(rawFilePath, "filePath"),
        ),
        expectString(rawFilePath, "filePath"),
        "skill",
      );
    },
  );
  ipcMain.handle(
    desktopIpc.openExtensionInFinder,
    (event, rawWorkspaceId: unknown, rawFilePath: unknown) => {
      windows.windowForSender(event.sender);
      return openOwnedFileInFinder(
        owners.settings.getExtensionFilePath(
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectNonEmptyString(rawFilePath, "filePath"),
        ),
        expectString(rawFilePath, "filePath"),
        "extension",
      );
    },
  );

  ipcMain.handle(desktopIpc.cancelCurrentRun, (event) => {
    const target = windows.targetForSender(event.sender);
    // A long slash command can still own the serialized action queue.
    // Stop must bypass that queue and cancel the captured target immediately.
    return immediate(event, () => owners.conversation.cancelCurrentRun(target));
  });
  ipcMain.handle(desktopIpc.pickComposerAttachments, (event) =>
    runCatchingLimits(event, async () => {
      const window = senderWindow(windows, event);
      const target = windows.targetForSender(event.sender);
      const existing = (await windows.stateForWindow(window)).composerAttachments ?? [];
      const attachments = await capabilities.pickComposerAttachments(window, existing);
      if (!attachments?.length) {
        return windows.stateForWindow(window);
      }
      assertComposerAttachmentPixels(attachments);
      return windows.runStateAction(window, () =>
        owners.conversation.addComposerAttachments(target, attachments),
      );
    }),
  );
  ipcMain.handle(desktopIpc.addComposerAttachments, (event, rawAttachments: unknown) =>
    runCatchingLimits(event, () => {
      const target = windows.targetForSender(event.sender);
      const attachments = capabilities.validateComposerAttachments(
        expectComposerAttachments(rawAttachments),
      );
      assertComposerAttachmentPixels(attachments);
      return run(event, () => owners.conversation.addComposerAttachments(target, attachments));
    }),
  );
  ipcMain.handle(desktopIpc.removeComposerAttachment, (event, rawAttachmentId: unknown) => {
    const target = windows.targetForSender(event.sender);
    return run(event, () =>
      owners.conversation.removeComposerAttachment(
        target,
        expectNonEmptyString(rawAttachmentId, "attachmentId"),
      ),
    );
  });
  ipcMain.handle(
    desktopIpc.editQueuedComposerMessage,
    (event, rawMessageId: unknown, rawCurrentDraft: unknown) => {
      const target = windows.targetForSender(event.sender);
      return run(event, () =>
        owners.conversation.editQueuedComposerMessage(
          target,
          expectNonEmptyString(rawMessageId, "messageId"),
          expectOptionalString(rawCurrentDraft, "currentDraft"),
        ),
      );
    },
  );
  ipcMain.handle(desktopIpc.cancelQueuedComposerEdit, (event) => {
    const target = windows.targetForSender(event.sender);
    return run(event, () => owners.conversation.cancelQueuedComposerEdit(target));
  });
  ipcMain.handle(desktopIpc.removeQueuedComposerMessage, (event, rawMessageId: unknown) => {
    const target = windows.targetForSender(event.sender);
    return run(event, () =>
      owners.conversation.removeQueuedComposerMessage(
        target,
        expectNonEmptyString(rawMessageId, "messageId"),
      ),
    );
  });
  ipcMain.handle(desktopIpc.steerQueuedComposerMessage, (event, rawMessageId: unknown) => {
    const target = windows.targetForSender(event.sender);
    return run(event, () =>
      owners.conversation.steerQueuedComposerMessage(
        target,
        expectNonEmptyString(rawMessageId, "messageId"),
      ),
    );
  });
  handleMainFrame(
    desktopIpc.persistComposerDraft,
    (raw) => {
      const input = expectRecord(raw, "composer draft");
      return {
        target: expectSessionTarget(input.target),
        draft: expectString(input.draft, "draft"),
      };
    },
    async ({ target, draft }, { event, window }) => {
      const state = await owners.state.getStateForView(windows.viewForWindow(window));
      if (
        !state.workspaces.some(
          (workspace) =>
            workspace.id === target.workspaceId &&
            workspace.sessions.some((session) => session.id === target.sessionId),
        )
      ) {
        throw new Error("The draft's task is unavailable");
      }
      await windows.withComposerDraftPersistOrigin(event.sender, () =>
        owners.conversation.updateComposerDraft(target, draft),
      );
    },
  );
  handleMainFrame(
    desktopIpc.pendingComposerDraftFlushed,
    (raw) => {
      if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 1)
        throw new TypeError("requestId must be a positive integer");
      return raw;
    },
    (requestId, { contents }) => owners.composerDraftFlush.acknowledge(contents, requestId),
  );
  ipcMain.handle(desktopIpc.updateComposerDraft, (event, rawDraft: unknown, rawTarget: unknown) => {
    // A debounced write can arrive after the window selected another task, so it names its own.
    const target = expectSessionTarget(rawTarget);
    return run(event, () =>
      windows.withComposerDraftPersistOrigin(event.sender, () =>
        owners.conversation.updateComposerDraft(target, expectString(rawDraft, "composerDraft")),
      ),
    );
  });
  ipcMain.handle(desktopIpc.submitComposer, (event, rawText: unknown, rawOptions: unknown) => {
    const target = windows.targetForSender(event.sender);
    const text = expectString(rawText, "text");
    const options = expectOptionalDeliverOptions(rawOptions);
    // Ordinary prompts, skills and prompt templates target a captured session and may await
    // the entire turn. Keep that wait outside the window queue so selection and other windows
    // stay usable. Local and extension commands can change selection (for example an
    // extension creating a child session), so retain their serialized sender-view context.
    const dispatch = owners.conversation.composerSubmitNeedsSenderView(target, text)
      ? run
      : immediate;
    return dispatch(event, () => owners.conversation.submitComposer(target, text, options));
  });
  // Card buttons carry extension-authored data, so only the app's own frame may send them.
  handleMainFrame(
    desktopIpc.runExtensionAction,
    expectExtensionActionRequest,
    async ({ target, action }, { event }) => {
      // Main may have switched threads before the renderer redrew; never act on another one.
      const requireCardThread = () => {
        const selected = windows.targetForSender(event.sender);
        if (
          selected?.workspaceId !== target.workspaceId ||
          selected.sessionId !== target.sessionId
        ) {
          throw new Error("Return to the card's thread to use its buttons");
        }
      };
      requireCardThread();
      // A switch drops the composer's debounced draft, so save it first. Outside the queue:
      // the save itself goes through it.
      const saveDraftBeforeSwitch = () =>
        owners.composerDraftFlush.flush([senderWindow(windows, event)]);
      const host: AppOperationHost = {
        workspacePath: (workspaceId) => owners.workspace.getWorkspacePath(workspaceId),
        openExternal: capabilities.openExternal,
        // Like a typed extension command, it may change selection, so it keeps the window's queue,
        // and checks the thread again once its turn in that queue comes.
        runExtensionCommand: async (sessionRef, command) => {
          await saveDraftBeforeSwitch();
          await run(event, async () => {
            requireCardThread();
            return owners.conversation.runExtensionCommand(sessionRef, command);
          });
        },
        workspaces: () => owners.workspace.getWorkspaceRecords(),
        selectThread: async (resolve) => {
          await saveDraftBeforeSwitch();
          const state = await run(event, async () => {
            requireCardThread();
            return owners.conversation.selectSession(resolve());
          });
          if (state.lastError) throw new Error(state.lastError);
        },
      };
      try {
        return (await runExtensionAction(host, target, action)) ?? null;
      } catch (error) {
        await run(event, async () =>
          owners.conversation.reportExtensionActionFailure(target, error),
        );
        return null;
      }
    },
  );

  ipcMain.handle(desktopIpc.getTurnStats, (event, rawTarget: unknown) => {
    windows.windowForSender(event.sender);
    return owners.conversation.getTurnStats(expectSessionTarget(rawTarget));
  });
  ipcMain.handle(desktopIpc.getSessionContext, async (event, rawTarget: unknown) => {
    windows.windowForSender(event.sender);
    const details = await owners.conversation.getSessionContext(expectSessionTarget(rawTarget));
    return capabilities.sessionContext.redact(details);
  });
  ipcMain.handle(desktopIpc.exportSessionContext, async (event, rawTarget: unknown) => {
    const window = windows.windowForSender(event.sender);
    const details = await owners.conversation.getSessionContext(expectSessionTarget(rawTarget));
    const json = JSON.stringify(capabilities.sessionContext.redact(details), null, 2);
    return capabilities.sessionContext.save(window, `${json}\n`);
  });
  ipcMain.handle(desktopIpc.compactSessionInBackground, (event, rawTarget: unknown) => {
    windows.windowForSender(event.sender);
    return owners.conversation.compactSessionInBackground(expectSessionTarget(rawTarget));
  });
  ipcMain.handle(desktopIpc.getSessionTree, (event, rawTarget: unknown) => {
    windows.windowForSender(event.sender);
    return owners.conversation.getSessionTree(expectSessionTarget(rawTarget));
  });
  ipcMain.handle(
    desktopIpc.navigateSessionTree,
    (event, rawTarget: unknown, rawTargetId: unknown, rawOptions: unknown) => {
      const window = senderWindow(windows, event);
      const target = expectSessionTarget(rawTarget);
      const targetId = expectNonEmptyString(rawTargetId, "targetId");
      const options = expectNavigateSessionTreeOptions(rawOptions);
      return windows.runStateResultAction(window, () =>
        owners.conversation.navigateSessionTree(target, targetId, options),
      );
    },
  );

  registerWorkspaceFileIpc(windows, owners.workspace, capabilities);
  ipcMain.handle(desktopIpc.toggleWindowMaximize, (event) => {
    const window = senderWindow(windows, event);
    if (window.isMaximized()) {
      window.unmaximize();
    } else {
      window.maximize();
    }
  });
  ipcMain.on(desktopIpc.minimizeWindow, (event) => {
    senderWindow(windows, event).minimize();
  });
  ipcMain.on(desktopIpc.closeWindow, (event) => {
    senderWindow(windows, event).close();
  });
}

/**
 * The terminal and worktrees are developer tools (issue #4), and built-in packages the user can
 * switch off (issue #75): refused when either says no, whatever the renderer shows.
 */
function requireDeveloperMode(capabilities: DesktopIpcCapabilities): void {
  if (!capabilities.appFeatures().developerMode) {
    throw new Error("Réservé au mode développeur (configuration de l'agence).");
  }
}

type BuiltinState = { isBuiltinPackageEnabled(id: BuiltinPackageId): boolean };

function requireBuiltin(
  capabilities: DesktopIpcCapabilities,
  state: BuiltinState,
  id: BuiltinPackageId,
): void {
  requireDeveloperMode(capabilities);
  if (!state.isBuiltinPackageEnabled(id))
    throw new Error("Ce paquet est désactivé (Réglages > Paquets).");
}

function registerTerminalIpc(
  windows: WindowOwner,
  capabilities: DesktopIpcCapabilities,
  state: BuiltinState,
): void {
  ipcMain.handle(
    desktopIpc.terminalEnsurePanel,
    (event, rawWorkspaceId: unknown, rawScopeId: unknown, rawSize: unknown) => {
      requireBuiltin(capabilities, state, "terminal");
      return capabilities
        .terminal()
        .ensurePanel(
          windows.windowForSender(event.sender).webContents,
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectNonEmptyString(rawScopeId, "terminalScopeId"),
          expectTerminalSize(rawSize),
        );
    },
  );
  ipcMain.handle(
    desktopIpc.terminalCreateSession,
    (event, rawWorkspaceId: unknown, rawScopeId: unknown, rawSize: unknown) => {
      requireBuiltin(capabilities, state, "terminal");
      return capabilities
        .terminal()
        .createSession(
          windows.windowForSender(event.sender).webContents,
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectNonEmptyString(rawScopeId, "terminalScopeId"),
          expectTerminalSize(rawSize),
        );
    },
  );
  ipcMain.handle(
    desktopIpc.terminalSetActiveSession,
    (event, rawWorkspaceId: unknown, rawScopeId: unknown, rawTerminalId: unknown) =>
      capabilities
        .terminal()
        .setActiveSession(
          windows.windowForSender(event.sender).webContents,
          expectNonEmptyString(rawWorkspaceId, "workspaceId"),
          expectNonEmptyString(rawScopeId, "terminalScopeId"),
          expectNonEmptyString(rawTerminalId, "terminalId"),
        ),
  );
  ipcMain.handle(desktopIpc.terminalWrite, (event, rawTerminalId: unknown, rawData: unknown) => {
    capabilities
      .optionalTerminal()
      ?.write(
        windows.windowForSender(event.sender).webContents,
        expectNonEmptyString(rawTerminalId, "terminalId"),
        expectString(rawData, "data"),
      );
  });
  ipcMain.handle(desktopIpc.terminalResize, (event, rawTerminalId: unknown, rawSize: unknown) => {
    capabilities
      .optionalTerminal()
      ?.resize(
        windows.windowForSender(event.sender).webContents,
        expectNonEmptyString(rawTerminalId, "terminalId"),
        expectTerminalSize(rawSize),
      );
  });
  ipcMain.handle(
    desktopIpc.terminalRestartSession,
    (event, rawTerminalId: unknown, rawSize: unknown) =>
      capabilities
        .terminal()
        .restart(
          windows.windowForSender(event.sender).webContents,
          expectNonEmptyString(rawTerminalId, "terminalId"),
          expectTerminalSize(rawSize),
        ),
  );
  ipcMain.handle(desktopIpc.terminalCloseSession, (event, rawTerminalId: unknown) =>
    capabilities
      .terminal()
      .close(
        windows.windowForSender(event.sender).webContents,
        expectNonEmptyString(rawTerminalId, "terminalId"),
      ),
  );
  ipcMain.handle(
    desktopIpc.terminalSetTitle,
    (event, rawTerminalId: unknown, rawTitle: unknown) => {
      capabilities
        .optionalTerminal()
        ?.setTitle(
          windows.windowForSender(event.sender).webContents,
          expectNonEmptyString(rawTerminalId, "terminalId"),
          expectString(rawTitle, "title"),
        );
    },
  );
  ipcMain.on(desktopIpc.terminalSetFocused, (event, rawFocused: unknown) => {
    const window = windows.windowForSender(event.sender);
    capabilities.setTerminalFocused(window.webContents.id, expectBoolean(rawFocused, "focused"));
  });
  ipcMain.on(desktopIpc.sidePanelSetFocused, (event, rawFocused: unknown) => {
    const window = windows.windowForSender(event.sender);
    capabilities.setSidePanelFocused(window.webContents.id, expectBoolean(rawFocused, "focused"));
  });
  ipcMain.on(desktopIpc.shortcutCapture, (event, rawActive: unknown) => {
    const window = windows.windowForSender(event.sender);
    capabilities.setShortcutCapture(window.webContents.id, expectBoolean(rawActive, "active"));
  });
}

function registerWorkspaceFileIpc(
  windows: WindowOwner,
  workspace: WorkspaceOwner,
  capabilities: DesktopIpcCapabilities,
): void {
  ipcMain.handle(
    desktopIpc.listWorkspaceFiles,
    async (event, rawWorkspaceId: unknown, rawOptions: unknown) => {
      windows.windowForSender(event.sender);
      const workspacePath = workspace.getWorkspacePath(
        expectNonEmptyString(rawWorkspaceId, "workspaceId"),
      );
      if (!workspacePath) {
        return [];
      }
      const options = expectWorkspaceFileListOptions(rawOptions);
      return capabilities.listWorkspaceFiles(workspacePath, options);
    },
  );
  ipcMain.handle(
    desktopIpc.readWorkspaceFile,
    async (event, rawWorkspaceId: unknown, rawFilePath: unknown) => {
      windows.windowForSender(event.sender);
      const workspaceId = expectNonEmptyString(rawWorkspaceId, "workspaceId");
      const workspacePath = workspace.getWorkspacePath(workspaceId);
      if (!workspacePath) {
        throw new Error(`Unknown workspace: ${workspaceId}`);
      }
      return capabilities.readWorkspaceFile(workspacePath, expectString(rawFilePath, "filePath"));
    },
  );
  ipcMain.handle(
    desktopIpc.revealWorkspaceFile,
    async (event, rawWorkspaceId: unknown, rawFilePath: unknown) => {
      windows.windowForSender(event.sender);
      const workspaceId = expectNonEmptyString(rawWorkspaceId, "workspaceId");
      const workspacePath = workspace.getWorkspacePath(workspaceId);
      if (!workspacePath) {
        throw new Error(`Unknown workspace: ${workspaceId}`);
      }
      await capabilities.revealWorkspaceFile(workspacePath, expectString(rawFilePath, "filePath"));
    },
  );
  ipcMain.handle(desktopIpc.getChangedFiles, async (event, rawWorkspaceId: unknown) => {
    windows.windowForSender(event.sender);
    const workspacePath = workspace.getWorkspacePath(
      expectNonEmptyString(rawWorkspaceId, "workspaceId"),
    );
    if (!workspacePath) {
      return {
        state: "unavailable",
        error: {
          code: "workspace-unavailable",
          message: "Changed files are unavailable because this workspace could not be found.",
        },
      } satisfies ChangedFilesResult;
    }
    return capabilities.getChangedFiles(workspacePath);
  });
  ipcMain.handle(
    desktopIpc.getFileDiff,
    async (event, rawWorkspaceId: unknown, rawFilePath: unknown) => {
      windows.windowForSender(event.sender);
      const workspacePath = workspace.getWorkspacePath(
        expectNonEmptyString(rawWorkspaceId, "workspaceId"),
      );
      return workspacePath
        ? capabilities.getFileDiff(workspacePath, expectString(rawFilePath, "filePath"))
        : "";
    },
  );
  ipcMain.handle(
    desktopIpc.stageFile,
    async (event, rawWorkspaceId: unknown, rawFilePath: unknown, rawStagingSourcePath: unknown) => {
      windows.windowForSender(event.sender);
      const workspaceId = expectNonEmptyString(rawWorkspaceId, "workspaceId");
      const workspacePath = workspace.getWorkspacePath(workspaceId);
      if (!workspacePath) {
        throw new Error(`Unknown workspace: ${workspaceId}`);
      }
      await capabilities.stageFile(workspacePath, expectString(rawFilePath, "filePath"), {
        sourcePath: expectOptionalString(rawStagingSourcePath, "stagingSourcePath"),
      });
    },
  );
}

async function openOwnedFileInFinder(
  resolvedPath: string | undefined,
  requestedPath: string,
  kind: "skill" | "extension",
): Promise<void> {
  if (!resolvedPath) {
    throw new Error(`Unknown ${kind}: ${requestedPath}`);
  }
  await shell.openPath(path.dirname(resolvedPath));
}

/** A query from the Activity screen: known string fields only, bounded. */
function expectAuditQuery(raw: unknown): AuditQuery {
  if (typeof raw !== "object" || raw === null) return {};
  const record = raw as Record<string, unknown>;
  const text = (key: string) => {
    const value = record[key];
    return typeof value === "string" && value.length > 0 && value.length <= 200 ? value : undefined;
  };
  const limit = record.limit;
  const query: Record<string, unknown> = {};
  for (const key of ["from", "to", "sessionId", "tool", "type", "decision", "decidedBy"]) {
    const value = text(key);
    if (value !== undefined) query[key] = value;
  }
  if (typeof limit === "number" && Number.isInteger(limit) && limit > 0 && limit <= 5000) {
    query.limit = limit;
  }
  return query as AuditQuery;
}

function expectProfileId(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{16}$/.test(value)) {
    throw new Error("Invalid browser profile");
  }
  return value;
}

/** A site name as the sign-ins screen lists it: a host name or an address, nothing else. */
function isSiteName(value: unknown): value is string {
  return typeof value === "string" && value.length <= 253 && /^[a-z0-9.:[\]_-]+$/i.test(value);
}

/** The browser panel's rectangle, in the window's coordinates (issue #28); null hides the page. */
function expectBrowserBounds(value: unknown): BrowserBounds | null {
  if (value === null) return null;
  if (typeof value !== "object") throw new Error("Invalid browser bounds");
  const raw = value as Record<string, unknown>;
  const numbers = ["x", "y", "width", "height"].map((key) => raw[key]);
  if (
    !numbers.every(
      (entry) =>
        typeof entry === "number" && Number.isFinite(entry) && entry >= 0 && entry < 100_000,
    )
  ) {
    throw new Error("Invalid browser bounds");
  }
  const [x, y, width, height] = numbers as number[];
  return { x: x!, y: y!, width: width!, height: height! };
}
