import { createPackageCapabilities } from "./jarvis/package-capabilities";
import {
  detachedWindowsPath,
  readDetachedWindows,
  writeDetachedWindows,
  type DetachedWindowBounds,
  type DetachedWindowRecord,
} from "./jarvis/detached-windows";
import { PackageStore } from "./jarvis/package-store";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  Menu,
  nativeImage,
  nativeTheme,
  net,
  Notification,
  protocol,
  safeStorage,
  shell,
  type MenuItemConstructorOptions,
  type MessageBoxOptions,
} from "electron";
import {
  McpCallError,
  PI_VERSION,
  callGlobalMcpTool,
  createSideConversation,
  isValidHttpBaseUrl,
  type McpSecretOptions,
  type McpStdioLaunch,
} from "@jarvis/pi-sdk-driver";
import { existsSync, mkdirSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import type {
  AgentToolResult,
  ExtensionContext,
  ExtensionToolContext,
} from "@earendil-works/pi-coding-agent";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { augmentPosixPath } from "../scripts/augment-path.cjs";
import { DEFAULT_NETWORK_POLICY, NetworkGateway } from "./jarvis/network-gateway";
import { jarvisSystemInstructions } from "./jarvis/system-prompt";
import { setupJarvisAgentDir } from "./jarvis/agent-dir";
import { applyDefaultModel, createModelAllowList, parseModelRef } from "./jarvis/model-policy";
import { syncManagedLlmProvider } from "./jarvis/llm-provider";
import {
  ManagedSettings,
  parseCompactionThreshold,
  recognitionFor,
} from "./jarvis/managed-settings";
import { InternetTraceLog } from "./jarvis/internet-traces";
import { VaultService } from "./jarvis/vault-service";
import {
  loadLocalDevConfig,
  networkPolicyFromConfig,
  jarvisMode,
  localUser,
} from "./jarvis/local-config";
import { CONFIG_SCHEMA_FILE, installConfigSchema } from "./jarvis/config-schema";
import { SecretGrants } from "./jarvis/secret-grants";
import { AuthSession } from "./jarvis/auth-session";
import { createRequestAuthExtension } from "./jarvis/request-auth";
import { TurnLog } from "./jarvis/turn-log";
import { SideConversations } from "./jarvis/side-conversations";
import { AuditLog, DEFAULT_AUDIT_CONFIG, toolTarget } from "./jarvis/audit-log";
import { AssistantStore, packageAssistantDirs, summarizeAssistant } from "./jarvis/assistants";
import {
  AssistantWorkshop,
  parseEditedAssistant,
  trialSystemPrompt,
} from "./jarvis/assistant-workshop";
import { ProjectAssistants } from "./jarvis/assistant-projects";
import { parseLaunchMode, waitUntilIdle } from "./jarvis/launch-mode";
import { BackgroundTasks } from "./jarvis/background-tasks";
import { resolveLaunchPath } from "./jarvis/user-daemon";
import { MissionService } from "./jarvis/missions";
import {
  InitClient,
  initNetworkPolicy,
  nextInitDelay,
  readInitServerConfig,
  startupFieldsChanged,
} from "./jarvis/init-server";
import { WatchService } from "./jarvis/watches";
import { createWatchesExtension, parseWatchInput } from "./jarvis/watches-extension";
import { WatchRepairs } from "./jarvis/watch-repairs";
import { MAX_WATCH_REPAIRS } from "../contracts/watches";
import { NotebookService } from "./jarvis/notebooks";
import {
  MissionError,
  missionApprovalText,
  missionNeedsApproval,
  parseMissionInput,
  type MissionDefinition,
  type MissionInput,
  type MissionRun,
} from "../contracts/missions";
import { assertScheduledTaskSchedule } from "../contracts/scheduled-tasks";
import { createAssistantsExtension } from "./jarvis/assistants-extension";
import { runTeam, teamProgressText, teamResultText, type TeamHost } from "./jarvis/team";
import type { AssistantDefinition } from "../contracts/assistants";
import { ApprovalModes } from "./jarvis/approval-modes";
import { createApprovalsExtension } from "./jarvis/approvals-extension";
import { createToolPolicyExtension } from "./jarvis/tool-policy-extension";
import { floorVerdict } from "./jarvis/approvals";
import { createObjectiveExtension } from "./jarvis/objective";
import { parseMaxDepth, SubagentReporter, subagentDepth } from "./jarvis/subagents";
import { pinCommandScripts, samePins } from "./jarvis/mission-pins";
import {
  exposesPrivateFolder,
  findSandboxLauncher,
  mcpLaunchPaths,
  proxyEnv,
  sandboxArgv,
  sandboxPolicy,
  sandboxStatus,
  type SandboxConfig,
} from "./jarvis/sandbox";
import { createSandboxExtension } from "./jarvis/sandbox-extension";
import { AgentBrowser, agentBrowserSession } from "./jarvis/agent-browser";
import { BrowserConnections } from "./jarvis/browser-connections";
import { redactDeep } from "./jarvis/redact-deep";
import { createBrowserExtension } from "./jarvis/browser-extension";
import { createHostCommandExtension } from "./jarvis/host-command";
import { DRAWIO_SCHEME, DrawioEditor } from "./jarvis/drawio-editor";
import { createDrawioExtension } from "./jarvis/drawio-extension";
import { createOfficeExtension } from "./jarvis/office-extension";
import { OfficeEditor } from "./jarvis/office-editor";
import { OFFICE_EXTENSIONS, OFFICE_SCHEME } from "./jarvis/office-paths";
import {
  convertArgv,
  convertedPath,
  findOfficeSuite,
  OfficeError,
  OFFICE_SYSTEM_READ,
  officeEnv,
  officeProfile,
  resolveOfficeInput,
  type OfficeFormat,
} from "./jarvis/office-suite";
import { liteLlmRoute, parseLiteLlmKeyInfo, parseLiteLlmModelInfo } from "./jarvis/litellm";
import { SandboxProxy } from "./jarvis/sandbox-proxy";
import { DictationService } from "./jarvis/dictation-service";
import { OcrCache, recognizeText } from "./jarvis/ocr";
import { createOcrExtension, type OcrDriver } from "./jarvis/ocr-extension";
import { pdfRasterizer } from "./jarvis/pdf-pages";
import { SpeechService } from "./jarvis/speech";
import { MailService } from "./jarvis/mail-service";
import { createMailExtension } from "./jarvis/mail-extension";
import type { DictationProtocol } from "../contracts/dictation";
import { hostAllowed, restrictionOf } from "./jarvis/assistant-limits";
import { reviewAction } from "./jarvis/reviewer";
import { isApprovalMode, type ApprovalsConfig } from "../contracts/approvals";
import { detectDesktopTools } from "./jarvis/desktop-tools";
import { McpCatalog } from "./jarvis/mcp-catalog";
import { EncryptedTextBackend, McpSecretBindings, moveMcpJsonSecrets } from "./jarvis/mcp-secrets";
import { takeReleaseNotice } from "./jarvis/release-notice";
import { buildUsageReport } from "./jarvis/usage-report";
import { runCommand, validateCommand } from "./jarvis/run-command";
import type { AuthState } from "../contracts/auth";
import { EncryptedCredentialStore, moveModelsJsonKeys } from "./jarvis/encrypted-credential-store";
import {
  createSafeStorageCipher,
  looksLikeSecret,
  type SecretCipher,
  type SecretVault,
} from "./jarvis/secret-vault";
import { DEFAULT_APPROVALS, type ManagedConfigBundle } from "./jarvis/managed-config";
import { mainLocale, mainT, setMainLocale } from "./i18n/main-messages";
import { sshEffectiveOptions, sshFirstHop } from "./remote/ssh-config";
import { TEST_ONLY_CIPHER } from "./jarvis/vault-service";
import { createSecretsExtension, type SecretUseRequest } from "./jarvis/secrets-extension";
import type { SecretGrantAnswer } from "../contracts/vault";
import {
  checkLocalConfigText,
  localConfigPath,
  readLocalConfigText,
  saveLocalConfigText,
} from "./jarvis/config-editor";
import type { AppConfigState, InitServerView } from "../contracts/app-config";
import type { DesktopUser } from "../contracts/user";
import type { NetworkActivityEvent } from "../contracts/network";
import { DesktopAppStore } from "./application/app-store";
import { TOOL_IMAGE_SCHEME } from "../contracts/tool-output-images";
import { WindowOwner } from "./windows/window-owner";
import { PendingComposerDraftFlusher } from "./windows/pending-draft-flush";
import { windowChromeArguments, windowChromeOptions } from "./windows/window-chrome";
import { TurnCheckpointStore } from "./workbench/checkpoint-store";
import {
  DesktopExtensionViewOwner,
  DESKTOP_EXTENSION_SCHEME,
} from "./extensions/extension-view-owner";
import { performExtensionViewHostAction } from "./extensions/extension-view-actions";
import { extensionFrameDocument } from "./extensions/extension-frame-document";
import { ReviewOwner } from "./workbench/review-owner";
import { registerDesktopIpc } from "./ipc/register-desktop-ipc";
import {
  createOrchestrationRuntimeExtension,
  createOrchestrationRuntimeTools,
  type OrchestrationRuntimeBridge,
} from "./orchestration/orchestration-runtime";
import {
  createScheduledTaskRuntimeExtension,
  createScheduledTaskRuntimeTools,
  type ScheduledTaskRuntimeBridge,
} from "./scheduled-tasks/scheduled-task-runtime";
import { getChangedFiles, getFileDiff, stageFile } from "./platform/files/app-store-diff";
import { listWorkspaceFiles, readWorkspaceFile } from "./platform/files/app-store-files";
import { resolveExistingWorkspacePath } from "./platform/files/workspace-paths";
import { MAIN_DEV_RELOAD_MARKER } from "./dev-reload-main-probe";
import { NotificationManager } from "./platform/notification-manager";
import { NotificationPermissionService } from "./platform/notification-permission";
import { checkForUpdate, initUpdateChecker, openReleasesPage } from "./platform/update-checker";
import {
  channelOf,
  detectInstallTarget,
  GITHUB_UPDATE_HOSTS,
  UPDATE_PUBLIC_KEY,
  updatePlatform,
  updateSources,
  type InstallTarget,
  type UpdateNetwork,
  type UpdateOffer,
} from "./platform/app-update";
import { AppUpdateService } from "./platform/app-update-service";
import { RELEASES_PAGE_URL } from "./platform/release-source";
import {
  prepareWindowsForkUpdate,
  applyPreparedWindowsUpdate,
  acknowledgeUpdateStartup,
} from "./platform/windows-fork-update";
import { ThemeManager } from "./platform/theme-manager";
import { EditorService } from "./platform/editors/editor-service";
import { windowBackgroundFor } from "../contracts/theme";
import { TerminalService } from "./platform/terminal-service";
import type { DesktopAppState, DesktopAppViewState } from "../contracts/desktop-state";
import {
  desktopCommands,
  desktopIpc,
  uiLocaleArgumentPrefix,
  getDesktopCommandFromShortcut,
  isSinglePressCommand,
  isCloseFocusedSurfaceShortcut,
  getSidePanelTabCommand,
  platformShortcutModifier,
  type CustomProviderProbeInput,
  type CustomProviderModelDetails,
  type ProviderBudget,
  type CustomProviderProbeResult,
} from "../contracts/ipc";
import {
  chordAccelerator,
  effectiveShortcuts,
  type CustomizableShortcutCommand,
} from "../contracts/shortcuts";
import {
  assertComposerImageBytes,
  assertComposerImageFileSizes,
  assertComposerImagePixels,
  SUPPORTED_COMPOSER_IMAGE_TYPES,
} from "../contracts/composer-attachments";
import type {
  ComposerAttachment,
  ComposerFileAttachment,
  ComposerImageAttachment,
} from "../contracts/desktop-state";
import type { SessionDriverEvent } from "@jarvis/session-driver";
import type { GenerateThreadTitleOptions } from "@jarvis/pi-sdk-driver";
import type { SessionRef, WorkspaceRef } from "@jarvis/session-driver";

protocol.registerSchemesAsPrivileged([
  {
    scheme: DESKTOP_EXTENSION_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
  { scheme: TOOL_IMAGE_SCHEME, privileges: { standard: true, secure: true } },
  // The embedded draw.io editor's own files (issue #29), served without any network.
  { scheme: DRAWIO_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  // The office suite's editors and converter (issue #81), served without any network.
  {
    scheme: OFFICE_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

// Jarvis never runs as root (issue #11). Tests in root containers opt out explicitly.
if (process.getuid?.() === 0 && process.env.JARVIS_ALLOW_ROOT_FOR_TESTS !== "1") {
  const message =
    "Jarvis ne doit pas être lancé en root ni avec sudo. Relancez-le depuis votre session utilisateur.";
  console.error(`jarvis: ${message}`);
  dialog.showErrorBox("Jarvis", message);
  app.exit(1);
  process.exit(1);
}

// Windowless modes (D8, issue #37): the systemd --user timer runs `--daemon --run-due`, the
// session autostart runs `--background`. The single-instance lock below is the lock shared with
// the open application: when Jarvis is already running, it runs the due tasks itself.
let launchMode = parseLaunchMode(process.argv);

// Set once the settings and the trace log exist (issue #42).
let recordInternetTrace: ((event: NetworkActivityEvent) => void) | undefined;

// Network gateway first: every outgoing connection of the main process and of Chromium goes
// through it. Intranet only by default; each attempt is shown to the user (AGENTS.md, issue #40).
const networkGateway = new NetworkGateway(DEFAULT_NETWORK_POLICY, broadcastNetworkActivity);
networkGateway.installNodeGuard();
app.on("session-created", (session) => {
  networkGateway.installChromiumGuard(session);
  // Chromium downloads spellcheck dictionaries from Google, outside webRequest: turning the
  // checker off comes too late for the first one, so the languages and the address go too.
  session.setSpellCheckerDictionaryDownloadURL("http://127.0.0.1:9/");
  session.setSpellCheckerLanguages([]);
  session.setSpellCheckerEnabled(false);
});

function broadcastNetworkActivity(event: NetworkActivityEvent): void {
  recordInternetTrace?.(event);
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(desktopIpc.networkActivity, event);
  }
}

const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);
const appTestMode = resolveAppTestMode(process.env.PI_APP_TEST_MODE);
const windowTestMode = appTestMode ?? "foreground";
// Tests de la dictée (#46) : un micro simulé par Chromium, lisant un fichier WAV s'il est donné.
const fakeMicrophone = appTestMode ? process.env.JARVIS_TEST_FAKE_MICROPHONE : undefined;
if (fakeMicrophone) {
  app.commandLine.appendSwitch("use-fake-device-for-media-stream");
  app.commandLine.appendSwitch("use-fake-ui-for-media-stream");
  if (fakeMicrophone !== "1") {
    app.commandLine.appendSwitch("use-file-for-fake-audio-capture", fakeMicrophone);
  }
}
const devReloadMarkersEnabled = process.env.PI_APP_DEV_RELOAD_MARKERS === "1";
const TURN_CAPTURE_BACKSTOP_MS = 10_000;
let store: DesktopAppStore;
let missionService: MissionService | undefined;
let watchService: WatchService | undefined;
const watchRepairs = new WatchRepairs();
function requireWatches(): WatchService {
  if (!watchService) throw new Error("Watches are not ready yet.");
  return watchService;
}
function requireMissions(): MissionService {
  if (!missionService) throw new Error("Missions are not ready yet.");
  return missionService;
}
let extensionViewOwner: DesktopExtensionViewOwner | undefined;
let windowOwner: WindowOwner;
const themeManager = new ThemeManager();
const editorService = new EditorService();
let mainWindow: BrowserWindow | null = null;
let notificationManager: NotificationManager | undefined;
let notificationPermissionService: NotificationPermissionService | undefined;
let terminalService: TerminalService | undefined;
let integratedTerminalShell = "";
let applicationRelaunchRequested = false;

function requestApplicationRelaunch(): void {
  if (applicationRelaunchRequested) {
    return;
  }
  applicationRelaunchRequested = true;
  app.relaunch();
  app.quit();
}

interface OrchestrationRuntimeToolTestInput {
  readonly toolName: string;
  readonly toolCallId?: string;
  readonly sessionRef: SessionRef;
  readonly params: unknown;
}

interface ScheduledTaskRuntimeToolTestInput {
  readonly toolName: string;
  readonly toolCallId?: string;
  readonly sessionRef: SessionRef;
  readonly params: unknown;
}

function createStoreBackedScheduledTaskRuntimeBridge(): ScheduledTaskRuntimeBridge {
  return {
    createScheduledTask: async (ctx, input) => {
      await store.initialize();
      return store.createScheduledTaskToolResult(sessionRefFromExtensionContext(ctx), input);
    },
    listScheduledTasks: async () => {
      await store.initialize();
      return store.listScheduledTasksToolResult();
    },
    updateScheduledTask: async (_ctx, input) => {
      await store.initialize();
      return store.updateScheduledTaskToolResult(input);
    },
  };
}

async function runScheduledTaskRuntimeToolForTest(
  bridge: ScheduledTaskRuntimeBridge,
  input: ScheduledTaskRuntimeToolTestInput,
): Promise<AgentToolResult<unknown>> {
  await store.initialize();
  const tool = createScheduledTaskRuntimeTools(bridge, () => input.sessionRef.workspaceId).find(
    (entry) => entry.name === input.toolName,
  );
  if (!tool) {
    throw new Error(`Unknown scheduled-task runtime tool: ${input.toolName}`);
  }
  return tool.execute(
    input.toolCallId ?? `test-${input.toolName}`,
    input.params,
    undefined,
    undefined,
    createTestExtensionContext(input.sessionRef),
  );
}

let stopNotifications: (() => void) | undefined;
let stopUpdateChecker: (() => void) | undefined;
let stopPruningTerminals: (() => void) | undefined;
let retainedTerminalWorkspacePathSignature = "";
const terminalFocusedWebContentsIds = new Set<number>();
const sidePanelFocusedWebContentsIds = new Set<number>();
/** Windows where Settings › Shortcuts is recording a chord (issue #85). */
const shortcutCaptureWebContentsIds = new Set<number>();
const surfaceCloseShortcutIds = new Set<number>();
// "flushing" while quit saves drafts and the store; "done" once quit may proceed.
let quitFlush: "idle" | "flushing" | "done" = "idle";

const SUPPORTED_IMAGE_TYPES = SUPPORTED_COMPOSER_IMAGE_TYPES;
const SUPPORTED_IMAGE_MIME_TYPES = new Set<string>(
  SUPPORTED_IMAGE_TYPES.map((type) => type.mimeType),
);
const NEW_WINDOW_MENU_ITEM_ID = "file.new-window";

function createStoreBackedOrchestrationRuntimeBridge(): OrchestrationRuntimeBridge {
  return {
    archiveChildThreads: async (ctx, threadIds) => {
      await store.initialize();
      return store.archiveChildThreadsToolResult(sessionRefFromExtensionContext(ctx), threadIds);
    },
    createChildThread: async (ctx, input) => {
      await store.initialize();
      const parent = sessionRefFromExtensionContext(ctx);
      // Sub-agents (issue #88): the agency limits how deep they nest.
      const max = parseMaxDepth(managedSettings.getString("subagents.maxDepth"));
      if (subagentDepth(store.subagentChildren(), parent) + 1 > max) {
        throw new Error(mainT("subagents.tooDeep", { max }));
      }
      return store.createChildThreadToolResult(parent, input);
    },
    listThreads: async (ctx, input) => {
      await store.initialize();
      return store.listThreadsToolResult(sessionRefFromExtensionContext(ctx), input.workspace);
    },
    readThread: async (ctx, threadId) => {
      await store.initialize();
      return store.readThreadToolResult(sessionRefFromExtensionContext(ctx), threadId);
    },
    sendMessageToThread: async (ctx, input) => {
      await store.initialize();
      return store.sendMessageToThreadToolResult(sessionRefFromExtensionContext(ctx), input);
    },
  };
}

function sessionRefFromExtensionContext(ctx: ExtensionContext): SessionRef {
  const sessionId = ctx.sessionManager.getSessionId();
  const rawCwd = ctx.sessionManager.getCwd?.() ?? ctx.cwd;
  const cwd = rawCwd.startsWith("ssh://") ? rawCwd : path.resolve(rawCwd);
  const sessionRef = store.findSessionRefByCwdAndSessionId(cwd, sessionId);
  if (!sessionRef) {
    throw new Error(`Unable to resolve orchestration session for ${cwd}:${sessionId}`);
  }
  return sessionRef;
}

async function runOrchestrationRuntimeToolForTest(
  bridge: OrchestrationRuntimeBridge,
  input: OrchestrationRuntimeToolTestInput,
): Promise<AgentToolResult<unknown>> {
  await store.initialize();
  const tool = createOrchestrationRuntimeTools(bridge).find(
    (entry) => entry.name === input.toolName,
  );
  if (!tool) {
    throw new Error(`Unknown orchestration runtime tool: ${input.toolName}`);
  }
  return tool.execute(
    input.toolCallId ?? `test-${input.toolName}`,
    input.params,
    undefined,
    undefined,
    createTestExtensionContext(input.sessionRef),
  );
}

function createTestExtensionContext(sessionRef: SessionRef): ExtensionToolContext {
  return createDesktopToolContext(sessionRef);
}

/** The built-in tools only use session identity; no remote runtime objects cross IPC. */
function createDesktopToolContext(sessionRef: SessionRef): ExtensionToolContext {
  const workspace = store
    .snapshot()
    .workspaces.find(
      (entry) =>
        entry.id === sessionRef.workspaceId &&
        entry.sessions.some((session) => session.id === sessionRef.sessionId),
    );
  if (!workspace) {
    throw new Error(`Unknown desktop session: ${sessionRef.workspaceId}:${sessionRef.sessionId}`);
  }

  return {
    hasUI: false,
    mode: "json",
    cwd: workspace.path,
    sessionManager: {
      getSessionId: () => sessionRef.sessionId,
      getCwd: () => workspace.path,
    } as ExtensionContext["sessionManager"],
    ui: {} as ExtensionContext["ui"],
    modelRegistry: {} as ExtensionContext["modelRegistry"],
    scopedModels: [],
    model: undefined,
    signal: undefined,
    isIdle: () => true,
    isProjectTrusted: () => true,
    abort: () => undefined,
    hasPendingMessages: () => false,
    shutdown: () => undefined,
    getContextUsage: () => undefined,
    compact: () => undefined,
    getSystemPrompt: () => "",
    tools: [],
    executeTool: () =>
      Promise.reject(new Error("Nested tool calls are not available through this context")),
  };
}
const OPEN_FOLDER_MENU_ITEM_ID = "file.open-folder";
const CHECK_FOR_UPDATES_MENU_ITEM_ID = "app.check-for-updates";
const QUIT_FLUSH_TIMEOUT_MS = 5_000;
// Part of the quit budget above: renderers get this long to send their debounced drafts.
const DRAFT_FLUSH_TIMEOUT_MS = 2_000;
const composerDraftFlusher = new PendingComposerDraftFlusher(DRAFT_FLUSH_TIMEOUT_MS);
// Windows whose draft was flushed and whose close is now allowed through.
const windowsClosingAfterDraftFlush = new WeakSet<BrowserWindow>();

function getTerminalService(): TerminalService {
  if (!terminalService) {
    terminalService = new TerminalService({
      getWorkspacePath: (workspaceId) => store.getWorkspacePath(workspaceId),
      getIntegratedTerminalShell: () => integratedTerminalShell,
      isPackaged: app.isPackaged,
    });
  }
  return terminalService;
}

// Resolve the bundled application icon. In dev the repo's `resources/icon.png`
// sits two levels up from the compiled `out/main/main.js`; in a packaged build
// it is copied to `process.resourcesPath` via `extraResources` in
// electron-builder.yml. On macOS packaged builds the window/dock icon already
// comes from `icon.icns` in the app bundle, so we only need the PNG for dev
// and for Linux/Windows window chrome.
const appIconPath = app.isPackaged
  ? path.join(process.resourcesPath, "icon.png")
  : path.join(__dirname, "..", "..", "resources", "icon.png");
const appIcon = nativeImage.createFromPath(appIconPath);

function parseExternalWebUrl(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : null;
  } catch {
    return null;
  }
}

function appRendererUrl(): string {
  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    return process.env.ELECTRON_RENDERER_URL;
  }
  const indexPath = path.join(__dirname, "..", "renderer", "index.html");
  return pathToFileURL(indexPath).toString();
}

function isInAppNavigationUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const appUrl = new URL(appRendererUrl());
    return parsed.href === appUrl.href || (isDev && parsed.origin === appUrl.origin);
  } catch {
    return false;
  }
}

function openExternalWebUrl(url: string): boolean {
  const parsed = parseExternalWebUrl(url);
  if (!parsed) {
    return false;
  }
  void shell.openExternal(parsed.toString()).catch((error) => {
    console.error(`Failed to open external URL: ${parsed.toString()}`, error);
  });
  return true;
}

/** MCP sign-in pages: any https URL, or http only on this machine (a local OAuth server). */
function openMcpSignInUrl(url: string): void {
  const parsed = parseExternalWebUrl(url);
  const loopback =
    parsed?.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname.toLowerCase());
  if (!parsed || (parsed.protocol !== "https:" && !loopback)) {
    // Sign-in URLs carry state and codes in their query, so logs name the origin at most.
    console.error(
      `Refusing to open an MCP sign-in URL${parsed ? ` on ${parsed.origin}` : " that is not http or https"}`,
    );
    showMcpSignInUrl(url, "Jarvis opens only https links, or http links on this computer.");
    return;
  }
  shell.openExternal(parsed.toString()).catch((error: unknown) => {
    console.error(`Failed to open an MCP sign-in URL on ${parsed.origin}`, error);
    showMcpSignInUrl(parsed.toString(), mainT("dialog.mcpLink.browserFailed"));
  });
}

/** When the browser cannot be opened, the link is shown so the person can copy it. */
function showMcpSignInUrl(url: string, reason: string): void {
  const window = mainWindow && canPublishToWindow(mainWindow) ? mainWindow : undefined;
  const options: MessageBoxOptions = {
    type: "warning",
    title: "Jarvis",
    message: mainT("dialog.mcpLink.message"),
    detail: mainT("dialog.mcpLink.detail", { reason, url }),
    buttons: [mainT("dialog.mcpLink.copy"), mainT("dialog.close")],
    defaultId: 0,
    cancelId: 1,
  };
  (window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options))
    .then(async ({ response }) => {
      if (response === 0) await clipboard.writeText(url);
    })
    .catch((error: unknown) => {
      console.error("Failed to show the MCP sign-in link", error);
    });
}

async function openExternalLink(url: string): Promise<void> {
  const parsed = parseExternalWebUrl(url);
  if (!parsed) {
    throw new Error(`Refusing to open unsupported URL: ${url}`);
  }
  await shell.openExternal(parsed.toString());
}

function dispatchCloseFocusedSurface(window: BrowserWindow, event: Electron.Event): void {
  event.preventDefault();
  const webContentsId = window.webContents.id;
  surfaceCloseShortcutIds.add(webContentsId);
  setImmediate(() => {
    surfaceCloseShortcutIds.delete(webContentsId);
  });
  window.webContents.send(desktopIpc.appCommand, desktopCommands.closeFocusedSurface);
}

// The native window colour matches the renderer's theme, so load, reload and
// resize never flash another theme's colour.
function currentWindowBackground(): string {
  return windowBackgroundFor(
    store?.snapshot().themePresetId ?? "jarvis",
    themeManager.getResolvedTheme(),
    store?.snapshot().appearance.settings,
  );
}

// Windows created transparent keep their glass until the next launch.
const opaqueAppWindows = new Set<BrowserWindow>();

function refreshWindowBackgrounds(): void {
  if (!store) return;
  const color = currentWindowBackground();
  for (const window of opaqueAppWindows) {
    if (!window.isDestroyed()) window.setBackgroundColor(color);
  }
}

function createWindow(): BrowserWindow {
  const backgroundTestMode = windowTestMode === "background";
  const enableTransparency = store ? store.snapshot().enableTransparency : false;
  const window = new BrowserWindow({
    width: 1480,
    height: 980,
    minWidth: 560,
    minHeight: 600,
    transparent: enableTransparency,
    vibrancy: process.platform === "darwin" && enableTransparency ? "under-window" : undefined,
    ...windowChromeOptions(process.platform),
    backgroundColor: enableTransparency ? "#00000000" : currentWindowBackground(),
    show: false,
    icon: appIcon,
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // Keep hidden test windows responsive so Playwright exercises the same UI flows.
      backgroundThrottling: !backgroundTestMode,
      additionalArguments: [
        ...windowChromeArguments(process.platform),
        ...(process.env.JARVIS_UI_LOCALE
          ? [`${uiLocaleArgumentPrefix}${process.env.JARVIS_UI_LOCALE}`]
          : []),
      ],
    },
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (!isInAppNavigationUrl(url)) {
      openExternalWebUrl(url);
    }
    return { action: "deny" };
  });
  window.webContents.on("will-frame-navigate", (event) => {
    if (event.isMainFrame) return;
    try {
      const url = new URL(event.url);
      if (
        url.protocol !== `${DESKTOP_EXTENSION_SCHEME}:` ||
        url.pathname !== "/" ||
        url.search ||
        url.hash
      )
        throw new Error("Unexpected frame navigation");
      if (!extensionViewOwner) throw new Error("Extension host unavailable");
      extensionViewOwner.getConnectionContext(url.hostname, window.webContents.id);
    } catch {
      event.preventDefault();
    }
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (isInAppNavigationUrl(url)) {
      return;
    }
    event.preventDefault();
    openExternalWebUrl(url);
  });

  window.on("close", (event) => {
    if (surfaceCloseShortcutIds.has(window.webContents.id)) {
      event.preventDefault();
      surfaceCloseShortcutIds.delete(window.webContents.id);
      return;
    }
    // Quit flushes every window's draft and then the store before it closes any window. A
    // close during that flush would drop this window's draft, and closing the last window
    // would re-enter quit and skip the store flush, so quit closes it once the flush ends.
    if (quitFlush === "flushing") {
      event.preventDefault();
      return;
    }
    if (quitFlush === "done" || windowsClosingAfterDraftFlush.delete(window)) return;
    // Otherwise hold this close until the renderer sends its debounced draft, since closing
    // the window would discard it.
    event.preventDefault();
    void composerDraftFlusher
      .flush([window])
      .finally(() => {
        if (window.isDestroyed()) return;
        windowsClosingAfterDraftFlush.add(window);
        window.close();
      })
      .catch((error: unknown) => {
        console.error("[main] Closing the window after its draft flush failed", error);
      });
  });
  window.once("ready-to-show", () => {
    if (!backgroundTestMode) {
      window.show();
    }
    void acknowledgeUpdateStartup().catch((error: unknown) =>
      console.error("Update health acknowledgement failed", error),
    );
  });
  window.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") {
      return;
    }
    // Settings is recording a new shortcut: the chord goes to the page, not to its old command.
    if (shortcutCaptureWebContentsIds.has(window.webContents.id)) {
      return;
    }

    // Side panel tab chords act from the terminal and extension views too. The
    // key is not consumed: that would also swallow the modifier's keyup, leaving
    // the tab hints up, and on Windows and Linux it would let the Alt release
    // open the hidden menu bar. The page takes no default action for these keys,
    // and the renderer's own handling of the same keydown is idempotent.
    const sidePanelTabCommand = getSidePanelTabCommand(process.platform, input);
    if (sidePanelTabCommand) {
      if (!input.isAutoRepeat) window.webContents.send(desktopIpc.appCommand, sidePanelTabCommand);
      return;
    }

    const lowerKey = input.key.toLowerCase();
    const platformModifier = platformShortcutModifier(process.platform, input);
    const command = getDesktopCommandFromShortcut(
      {
        modifier: platformModifier,
        alt: input.alt,
        shift: input.shift,
        key: input.key,
        code: input.code,
      },
      store?.snapshot().shortcuts,
    );
    const webContentsId = window.webContents.id;
    const terminalFocused = terminalFocusedWebContentsIds.has(webContentsId);
    const closeFocusedSurface =
      isCloseFocusedSurfaceShortcut({
        meta: input.meta,
        control: input.control,
        alt: input.alt,
        shift: input.shift,
        key: input.key,
        code: input.code,
        platform: process.platform,
      }) &&
      (terminalFocused || sidePanelFocusedWebContentsIds.has(webContentsId));
    if (terminalFocused) {
      // Control chords belong to the shell, so only macOS Command chords open
      // a palette or act on the thread from the terminal. New Tab stays with the
      // terminal, which opens another shell.
      if (
        process.platform === "darwin" &&
        isSinglePressCommand(command) &&
        command !== desktopCommands.newSidePanelTab
      ) {
        event.preventDefault();
        if (!input.isAutoRepeat) window.webContents.send(desktopIpc.appCommand, command);
      } else if (command === desktopCommands.toggleSidePanel) {
        event.preventDefault();
        window.webContents.send(desktopIpc.appCommand, command);
      } else if (closeFocusedSurface) {
        dispatchCloseFocusedSurface(window, event);
      }
      return;
    }
    if (closeFocusedSurface) {
      dispatchCloseFocusedSurface(window, event);
      return;
    }
    if (platformModifier && input.shift && lowerKey === "n") {
      event.preventDefault();
      createAppWindow(windowOwner.viewForWindow(window));
      return;
    }

    if (platformModifier && !input.shift && lowerKey === "o") {
      event.preventDefault();
      void pickWorkspaceViaDialog(window).catch((error: unknown) => {
        console.error("[main] pickWorkspaceViaDialog failed", error);
      });
      return;
    }

    if (command) {
      event.preventDefault();
      // Holding a palette chord would open and close it at the repeat rate.
      if (isSinglePressCommand(command) && input.isAutoRepeat) {
        return;
      }
      window.webContents.send(desktopIpc.appCommand, command);
    }
  });

  if (isDev) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL as string).catch((error: unknown) => {
      console.error("[main] loadURL failed", error);
    });
    if (process.env.PI_APP_OPEN_DEVTOOLS !== "0") {
      window.webContents.openDevTools({ mode: "detach" });
    }
  } else {
    void window.loadURL(appRendererUrl()).catch((error: unknown) => {
      console.error("[main] loadURL failed", error);
    });
  }

  if (!enableTransparency) {
    opaqueAppWindows.add(window);
    window.once("closed", () => opaqueAppWindows.delete(window));
  }

  return window;
}

function createAppWindow(
  sourceView?: DesktopAppViewState,
  bounds?: DetachedWindowBounds,
): BrowserWindow {
  const window = createWindow();
  if (bounds) window.setBounds(bounds);
  const webContentsId = window.webContents.id;
  windowOwner.add(window, sourceView);
  themeManager.trackWindow(window);

  window.once("closed", () => {
    windowOwner.remove(window);
    terminalFocusedWebContentsIds.delete(webContentsId);
    sidePanelFocusedWebContentsIds.delete(webContentsId);
    shortcutCaptureWebContentsIds.delete(webContentsId);
    surfaceCloseShortcutIds.delete(webContentsId);
    terminalService?.disposeWebContents(webContentsId);
    void store
      .cancelPendingDialogsWithoutVisibleWindow((sessionRef) =>
        windowOwner.isSessionVisibleInAnotherWindow(sessionRef),
      )
      .catch((error: unknown) => {
        console.error("[main] cancelPendingDialogsWithoutVisibleWindow failed", error);
      });
    if (windowOwner.size() === 0) {
      terminalService?.dispose();
      terminalService = undefined;
    }
  });

  return window;
}

/** Threads opened in a window of their own (issue #86), saved so they come back at the next start. */
const detachedWindows = new Map<BrowserWindow, DetachedWindowRecord>();
const detachedWindowsFile = (): string => detachedWindowsPath(app.getPath("userData"));

function saveDetachedWindows(): void {
  void writeDetachedWindows(detachedWindowsFile(), [...detachedWindows.values()]).catch(
    (error: unknown) => {
      console.error("[main] saving detached windows failed", error);
    },
  );
}

function openDetachedWindow(
  target: { readonly workspaceId: string; readonly sessionId: string },
  bounds?: DetachedWindowBounds,
): BrowserWindow {
  const window = createAppWindow(
    {
      selectedWorkspaceId: target.workspaceId,
      selectedSessionId: target.sessionId,
      activeView: "threads",
    },
    bounds,
  );
  detachedWindows.set(window, { workspaceId: target.workspaceId, sessionId: target.sessionId });
  // The window keeps the thread it shows when it closes, and its place on screen.
  window.on("close", () => {
    if (!detachedWindows.has(window) || window.isDestroyed()) return;
    const view = windowOwner.viewForWindow(window);
    detachedWindows.set(window, {
      workspaceId: view.selectedWorkspaceId ?? target.workspaceId,
      sessionId: view.selectedSessionId ?? target.sessionId,
      bounds: window.getNormalBounds(),
    });
    saveDetachedWindows();
  });
  window.once("closed", () => {
    // Quitting keeps the list for the next start; closing the window forgets it.
    if (quitFlush === "idle") {
      detachedWindows.delete(window);
      saveDetachedWindows();
    }
  });
  saveDetachedWindows();
  return window;
}

function restoreDetachedWindows(): void {
  const state = store.snapshot();
  for (const record of readDetachedWindows(detachedWindowsFile())) {
    const exists = state.workspaces.some(
      (workspace) =>
        workspace.id === record.workspaceId &&
        workspace.sessions.some((session) => session.id === record.sessionId),
    );
    if (exists) openDetachedWindow(record, record.bounds);
  }
  saveDetachedWindows();
}

function canPublishToWindow(window: BrowserWindow): boolean {
  return (
    !window.isDestroyed() && !window.webContents.isDestroyed() && !window.webContents.isCrashed()
  );
}

function resolveAppTestMode(value: string | undefined): "foreground" | "background" | undefined {
  return value === "foreground" || value === "background" ? value : undefined;
}

function resolveDialogWindow(parentWindow?: BrowserWindow | null): BrowserWindow | undefined {
  return windowOwner.resolveDialogWindow(parentWindow);
}

async function stateForWindow(window?: BrowserWindow | null): Promise<DesktopAppState> {
  return windowOwner.stateForWindow(window);
}

function runWindowScopedForWindow(
  window: BrowserWindow | null | undefined,
  action: () => Promise<DesktopAppState>,
  options: { readonly forceActiveWindow?: boolean } = {},
): Promise<DesktopAppState> {
  return windowOwner.runStateAction(window, action, options);
}

async function pickWorkspacePathViaDialog(
  parentWindow?: BrowserWindow | null,
): Promise<string | undefined> {
  const window = resolveDialogWindow(parentWindow);
  const result = window
    ? await dialog.showOpenDialog(window, {
        properties: ["openDirectory"],
        title: mainT("dialog.openFolder.title"),
      })
    : await dialog.showOpenDialog({
        properties: ["openDirectory"],
        title: mainT("dialog.openFolder.title"),
      });
  if (result.canceled || result.filePaths.length === 0) {
    return undefined;
  }
  return result.filePaths[0] as string;
}

async function addPickedWorkspace(
  window: BrowserWindow | null | undefined,
  workspacePath: string,
): Promise<DesktopAppState> {
  const nextState = await store.addWorkspace(workspacePath);
  if (!nextState.selectedWorkspaceId) {
    return nextState;
  }
  const newThreadState =
    nextState.activeView === "new-thread" ? nextState : await store.setActiveView("new-thread");
  if (window) {
    window.webContents.send(desktopIpc.workspacePicked, nextState.selectedWorkspaceId);
  }
  return newThreadState;
}

async function pickWorkspaceViaDialog(
  parentWindow?: BrowserWindow | null,
): Promise<DesktopAppState> {
  const window = resolveDialogWindow(parentWindow);
  const workspacePath = await pickWorkspacePathViaDialog(window);
  if (!workspacePath) {
    return stateForWindow(window);
  }
  return runWindowScopedForWindow(window, () => addPickedWorkspace(window, workspacePath));
}

let updateInProgress = false;
async function runManualUpdateCheck(): Promise<void> {
  if (process.platform !== "win32" || !app.isPackaged) {
    await runAppUpdateCheck();
    return;
  }
  if (updateInProgress) return;
  updateInProgress = true;
  const window = mainWindow && canPublishToWindow(mainWindow) ? mainWindow : undefined;
  const showDialog = (options: MessageBoxOptions) =>
    window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options);

  try {
    const result = await checkForUpdate((url) => networkGateway.checkUrl(url));

    if (result.status === "update-available") {
      // The manual menu path always confirms with a dialog — a notification may
      // be silently suppressed if the OS permission is denied.
      const choice = await showDialog({
        type: "info",
        title: "Jarvis",
        message: mainT("update.available.message", { latest: result.latestVersion }),
        detail: mainT("update.available.detail", { current: result.currentVersion }),
        buttons: [
          process.platform === "win32" && app.isPackaged
            ? mainT("update.prepare")
            : mainT("update.download"),
          mainT("dialog.later"),
        ],
        defaultId: 0,
        cancelId: 1,
      });
      if (choice.response === 0) {
        if (process.platform !== "win32" || !app.isPackaged)
          await openReleasesPage(result.releaseUrl);
        else {
          const plan = await prepareWindowsForkUpdate(result.latestVersion);
          const choice = await showDialog({
            type: "info",
            title: mainT("update.ready.title"),
            message: mainT("update.ready.message", { latest: result.latestVersion }),
            detail: mainT("update.ready.detail"),
            buttons: [mainT("update.install"), mainT("dialog.later")],
            defaultId: 1,
            cancelId: 1,
          });
          if (choice.response === 0) {
            const state = await store.getState();
            if (state.workspaces.some((w) => w.sessions.some((s) => s.status === "running")))
              throw new Error("A thread is running. Finish it before restarting for an update.");
            if (
              state.scheduledTasks.some(
                (task) =>
                  task.status === "active" &&
                  task.nextRunAt &&
                  Date.parse(task.nextRunAt) < Date.now() + 120000,
              )
            )
              throw new Error(
                "A scheduled task is due shortly. Let it finish or pause it before updating.",
              );
            await composerDraftFlusher.flush(windowOwner.allWindows());
            await store.flushPersistence();
            await applyPreparedWindowsUpdate(plan);
          }
        }
      }
      return;
    }

    if (result.status === "up-to-date") {
      await showDialog({
        type: "info",
        title: "Jarvis",
        message: mainT("update.upToDate"),
        detail: mainT("update.upToDate.detail", { current: result.currentVersion }),
        buttons: [mainT("dialog.ok")],
      });
      return;
    }

    await showDialog({
      type: "warning",
      title: "Jarvis",
      message: mainT("update.checkFailed"),
      detail: result.message,
      buttons: [mainT("dialog.ok")],
    });
  } catch (error) {
    console.error("jarvis: manual update check failed:", error);
    await showDialog({
      type: "warning",
      title: "Jarvis",
      message: mainT("update.checkFailed"),
      detail: error instanceof Error ? error.message : String(error),
      buttons: [mainT("dialog.ok")],
    }).catch(() => undefined);
  } finally {
    updateInProgress = false;
  }
}

/** The menu shows the user's own shortcut (issue #85); none when they removed it. */
function menuAccelerator(command: CustomizableShortcutCommand): string | undefined {
  const chord = effectiveShortcuts(store?.snapshot().shortcuts)[command][0];
  return chord ? chordAccelerator(chord) : undefined;
}

function installApplicationMenu(): void {
  const editMenu: MenuItemConstructorOptions = {
    label: mainT("menu.edit"),
    submenu: [
      { role: "undo", label: mainT("menu.undo") },
      { role: "redo", label: mainT("menu.redo") },
      { type: "separator" },
      { role: "cut", label: mainT("menu.cut") },
      { role: "copy", label: mainT("menu.copy") },
      { role: "paste", label: mainT("menu.paste") },
      { role: "selectAll", label: mainT("menu.selectAll") },
    ],
  };
  const zoomItems: MenuItemConstructorOptions[] = [
    { role: "resetZoom", label: mainT("menu.resetZoom") },
    { role: "zoomIn", label: mainT("menu.zoomIn") },
    { role: "zoomOut", label: mainT("menu.zoomOut") },
    { type: "separator" },
    { role: "togglefullscreen", label: mainT("menu.fullscreen") },
  ];
  if (process.platform !== "darwin") {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { label: mainT("menu.file"), submenu: [{ role: "quit", label: mainT("menu.quit") }] },
        editMenu,
        {
          label: mainT("menu.view"),
          submenu: [
            { role: "reload", label: mainT("menu.reload") },
            { role: "forceReload", label: mainT("menu.forceReload") },
            { role: "toggleDevTools", label: mainT("menu.devTools") },
            { type: "separator" },
            ...zoomItems,
          ],
        },
        {
          label: mainT("menu.help"),
          submenu: [
            {
              id: CHECK_FOR_UPDATES_MENU_ITEM_ID,
              label: mainT("menu.checkForUpdates"),
              click: () => {
                void runManualUpdateCheck().catch(console.error);
              },
            },
          ],
        },
      ]),
    );
    return;
  }

  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: "about" },
        { type: "separator" },
        {
          id: CHECK_FOR_UPDATES_MENU_ITEM_ID,
          label: mainT("menu.checkForUpdates"),
          click: () => {
            void runManualUpdateCheck().catch((error: unknown) => {
              console.error("[main] runManualUpdateCheck failed", error);
            });
          },
        },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit", label: mainT("menu.quit") },
      ],
    },
    {
      label: mainT("menu.file"),
      submenu: [
        {
          label: mainT("menu.newThread"),
          accelerator: menuAccelerator(desktopCommands.openNewThread),
          click: () => {
            const window = BrowserWindow.getFocusedWindow() ?? mainWindow;
            window?.webContents.send(desktopIpc.appCommand, desktopCommands.openNewThread);
          },
        },
        {
          id: NEW_WINDOW_MENU_ITEM_ID,
          label: mainT("menu.newWindow"),
          accelerator: "CommandOrControl+Shift+N",
          click: () => {
            createAppWindow(windowOwner.foregroundView());
          },
        },
        { type: "separator" },
        {
          id: OPEN_FOLDER_MENU_ITEM_ID,
          label: mainT("menu.openFolder"),
          accelerator: "Command+O",
          click: () => {
            void pickWorkspaceViaDialog(mainWindow).catch((error: unknown) => {
              console.error("[main] pickWorkspaceViaDialog failed", error);
            });
          },
        },
        { type: "separator" },
        { role: "close", label: mainT("menu.closeWindow") },
      ],
    },
    editMenu,
    {
      label: mainT("menu.view"),
      submenu: [
        // Cmd+R toggles Review and Shift+Cmd+R renames the thread, so neither
        // reload has a shortcut.
        {
          label: mainT("menu.reload"),
          click: () => BrowserWindow.getFocusedWindow()?.webContents.reload(),
        },
        {
          label: mainT("menu.forceReload"),
          click: () => BrowserWindow.getFocusedWindow()?.webContents.reloadIgnoringCache(),
        },
        { role: "toggleDevTools", label: mainT("menu.devTools") },
        { type: "separator" },
        ...zoomItems,
      ],
    },
    { role: "windowMenu" },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Ensure npm (and other Homebrew/npm-global binaries) are available even when
// Jarvis is launched via Finder/Dock (which hands the process a minimal PATH).
// POSIX-only; on Windows the PATH is left untouched (see augmentPosixPath).
// Tests that need an exact PATH (no gh, say, on a Mac runner whose Homebrew has one) opt out.
const augmentedPath = augmentPosixPath();
if (augmentedPath.changed && !(appTestMode && process.env.PI_APP_TEST_EXACT_PATH === "1")) {
  process.env.PATH = augmentedPath.path;
}

app.setName("Jarvis");

const configuredUserDataDir = process.env.PI_APP_USER_DATA_DIR?.trim() || app.getPath("userData");
app.setPath("userData", configuredUserDataDir);

// Jarvis's own agent folder (issue #2): Pi and its child processes read PI_CODING_AGENT_DIR.
// Pi's pi.dev attribution headers are stripped by the driver (jarvis-provider-attribution).
const agentDirSetup = setupJarvisAgentDir({ userDataDir: configuredUserDataDir });
if (agentDirSetup.imported.length > 0) {
  console.log(
    `jarvis: configuration de Pi importée dans ${agentDirSetup.agentDir} : ${agentDirSetup.imported.join(", ")}`,
  );
}

// Development configuration (issue #3): ignored by stable production builds.
// The configuration schema sits next to jarvis-config.json for editor completion; only the schema
// is ever replaced, never the user's configuration.
try {
  installConfigSchema({
    sourcePath: app.isPackaged
      ? path.join(process.resourcesPath, CONFIG_SCHEMA_FILE)
      : path.join(__dirname, "..", "..", "resources", CONFIG_SCHEMA_FILE),
    userDataDir: configuredUserDataDir,
  });
} catch (error) {
  console.warn("[jarvis] configuration schema not installed:", error);
}
const localConfig = loadLocalDevConfig({
  userDataDir: configuredUserDataDir,
  packaged: app.isPackaged,
  version: app.getVersion(),
});
// Initialization call (issue #100, docs/api-initialisation.md): with a `server` block in
// jarvis-config.json, the agency's signed configuration replaces the local file. Startup uses the
// last valid envelope; the server is asked once the app is ready, then every 6 hours.
const initSetup = readInitServerConfig(localConfigPath(configuredUserDataDir));
const initClient: InitClient | undefined =
  initSetup.status === "loaded"
    ? new InitClient({
        server: initSetup.server,
        directory: configuredUserDataDir,
        // Chromium's network stack (the agency's internal CA), after the gateway's decision.
        fetch: async (url, init) => {
          const decision = await networkGateway.checkUrl(url);
          if (!decision.allowed) throw new Error(`Accès réseau refusé : ${decision.reason}`);
          return net.fetch(url, init);
        },
        accessToken: (): string | undefined => authSession?.currentAccessToken(),
        refreshAccessToken: () => authSession?.refreshAccessToken() ?? Promise.resolve(),
      })
    : undefined;
const initCache = initClient?.readCache();
/** The server refused this user (403): Jarvis stays locked with its message. */
let initDenial = initClient?.readDenial();
/** No valid configuration from the server: intranet only, until it answers. */
let initRestricted = initClient !== undefined && (!initCache || initCache.expired);
let initLastSuccessAt: string | undefined;
let initError: string | undefined = initSetup.status === "invalid" ? initSetup.error : undefined;
let initRestartRequired = false;
// An expired configuration still frames Jarvis (locks, identity) while the network is restricted.
let agencyConfig: ManagedConfigBundle | undefined = initClient
  ? initCache?.bundle
  : localConfig.status === "loaded"
    ? localConfig.config
    : undefined;

// In-app update (issue #35): GitHub when the network gateway lets Jarvis reach it, otherwise the
// agency's update server; signed manifest, verified download, replacement at restart.
const appUpdateNetwork: UpdateNetwork = {
  guard: (url) => networkGateway.checkUrl(url),
  fetchText: async (url, maxBytes) => {
    const response = await net.fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`HTTP ${response.status} (${new URL(url).hostname})`);
    const text = await response.text();
    if (text.length > maxBytes) throw new Error("réponse trop longue");
    return text;
  },
  fetchStream: async (url) => {
    const response = await net.fetch(url, { signal: AbortSignal.timeout(30 * 60_000) });
    if (!response.ok || !response.body) {
      throw new Error(`téléchargement impossible : HTTP ${response.status}`);
    }
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    return {
      async *[Symbol.asyncIterator]() {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) return;
            yield value;
          }
        } finally {
          await reader.cancel().catch(() => undefined);
        }
      },
    };
  },
};

/** Why Jarvis should not restart now, or undefined. */
async function updateBusyReason(): Promise<string | undefined> {
  const state = await store.getState();
  if (state.workspaces.some((w) => w.sessions.some((s) => s.status === "running"))) {
    return mainT("update.busy.thread");
  }
  if (
    state.scheduledTasks.some(
      (task) =>
        task.status === "active" &&
        task.nextRunAt &&
        Date.parse(task.nextRunAt) < Date.now() + 120_000,
    )
  ) {
    return mainT("update.busy.task");
  }
  return undefined;
}

function updateReleasePage(offer: UpdateOffer): string {
  return `${RELEASES_PAGE_URL}/tag/${offer.channel === "nightly" ? "nightly" : `v${offer.version}`}`;
}

function updateDialog(options: MessageBoxOptions) {
  const window = mainWindow && canPublishToWindow(mainWindow) ? mainWindow : undefined;
  return window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options);
}

// Tests of an unpackaged app: a test key, a simulated installation and no relaunch.
const updateTestMode = !app.isPackaged;
const appUpdates = new AppUpdateService({
  currentVersion: app.getVersion(),
  channel: agencyConfig?.updates?.channel ?? channelOf(app.getVersion()),
  platform:
    updateTestMode && process.env.JARVIS_UPDATE_TEST_PLATFORM === "linux-x64"
      ? "linux-x64"
      : updatePlatform(),
  publicKeys:
    updateTestMode && process.env.JARVIS_UPDATE_TEST_PUBLIC_KEY
      ? [process.env.JARVIS_UPDATE_TEST_PUBLIC_KEY]
      : [UPDATE_PUBLIC_KEY],
  network: appUpdateNetwork,
  target: async (): Promise<InstallTarget> =>
    updateTestMode && process.env.JARVIS_UPDATE_TEST_INSTALL_ROOT
      ? { kind: "extracted", root: process.env.JARVIS_UPDATE_TEST_INSTALL_ROOT }
      : detectInstallTarget({
          platform: process.platform,
          packaged: app.isPackaged,
          execPath: process.execPath,
          appImage: process.env.APPIMAGE,
        }),
  // No silent call: GitHub is tried only when the gateway already allows it.
  sources: () =>
    updateSources({
      channel: agencyConfig?.updates?.channel ?? channelOf(app.getVersion()),
      internet: GITHUB_UPDATE_HOSTS.every(
        (host) => networkGateway.decide({ host, port: 443, addresses: [] }).allowed,
      ),
      ...(agencyConfig?.updates?.server ? { server: agencyConfig.updates.server } : {}),
    }),
  busyReason: updateBusyReason,
  beforeRestart: async () => {
    await composerDraftFlusher.flush(windowOwner.allWindows());
    await store.flushPersistence();
  },
  restart: (program) => {
    if (!(updateTestMode && process.env.JARVIS_UPDATE_TEST_NO_RELAUNCH === "1")) {
      app.relaunch({ execPath: program, args: process.argv.slice(1) });
    }
    app.quit();
  },
  openPage: (offer) =>
    offer.source.kind === "github"
      ? openReleasesPage(updateReleasePage(offer))
      : updateDialog({
          type: "info",
          title: "Jarvis",
          message: mainT("update.available.message", { latest: offer.version }),
          detail: mainT("update.manual.server"),
          buttons: [mainT("dialog.ok")],
        }).then(() => undefined),
  notifyAvailable: (offer) => {
    if (!Notification.isSupported()) return;
    const notification = new Notification({
      title: mainT("update.notification.title"),
      body: mainT("update.notification.body", {
        latest: offer.version,
        current: app.getVersion(),
      }),
    });
    notification.on("click", () => {
      void promptAppUpdate().catch((error: unknown) => {
        console.error("[update] prompt failed", error);
      });
    });
    notification.show();
  },
  warnForced: async (offer) => {
    // The warning closes by itself: a forced update does not wait for an answer.
    await updateDialog({
      type: "warning",
      title: "Jarvis",
      message: mainT("update.forced.message", { latest: offer.version }),
      detail: mainT("update.forced.detail"),
      buttons: [mainT("update.restartNow")],
      signal: AbortSignal.timeout(60_000),
    }).catch(() => undefined);
  },
  log: (message) => console.warn(`[update] ${message}`),
});
appUpdates.onChange((state) => {
  // The first check can finish before any window exists; windows read the state when they load.
  const owner = windowOwner as WindowOwner | undefined;
  if (!owner) return;
  for (const window of owner.allWindows()) {
    if (canPublishToWindow(window)) window.webContents.send(desktopIpc.appUpdateChanged, state);
  }
});

/** Offers the update found: notes, « Mettre à jour et redémarrer » / « Plus tard ». */
async function promptAppUpdate(): Promise<void> {
  const state = appUpdates.getState();
  if (state.status !== "available" && state.status !== "ready") return;
  const notes = (state.notes ?? "").trim();
  const choice = await updateDialog({
    type: "info",
    title: "Jarvis",
    message: mainT("update.available.message", { latest: state.version ?? "" }),
    detail: [
      mainT("update.available.detail", { current: state.currentVersion }),
      notes.length > 1500 ? `${notes.slice(0, 1500)}…` : notes,
    ]
      .filter(Boolean)
      .join("\n\n"),
    buttons: [
      state.canInstall ? mainT("update.installRestart") : mainT("update.download"),
      mainT("dialog.later"),
    ],
    defaultId: 0,
    cancelId: 1,
  });
  if (choice.response !== 0) return;
  const after = await appUpdates.install();
  if (after.error && (after.status === "error" || after.status === "ready")) {
    await updateDialog({
      type: "warning",
      title: "Jarvis",
      message: mainT("update.installFailed"),
      detail: after.error,
      buttons: [mainT("dialog.ok")],
    });
  }
}

/** « Rechercher une mise à jour » (menu). */
async function runAppUpdateCheck(): Promise<void> {
  const state = await appUpdates.check();
  switch (state.status) {
    case "available":
    case "ready":
      await promptAppUpdate();
      return;
    case "up-to-date":
      await updateDialog({
        type: "info",
        title: "Jarvis",
        message: mainT("update.upToDate"),
        detail: mainT("update.upToDate.detail", { current: state.currentVersion }),
        buttons: [mainT("dialog.ok")],
      });
      return;
    case "no-source":
      await updateDialog({
        type: "info",
        title: "Jarvis",
        message: mainT("update.noSource"),
        detail: mainT("update.noSource.detail"),
        buttons: [mainT("dialog.ok")],
      });
      return;
    case "error":
      await updateDialog({
        type: "warning",
        title: "Jarvis",
        message: mainT("update.checkFailed"),
        detail: state.error ?? "",
        buttons: [mainT("dialog.ok")],
      });
      return;
    default:
      return;
  }
}
// Local mode (issue #62): without identity providers, whoever uses this computer sets everything,
// in stable versions too. In managed mode (`auth.providers` in the configuration), the user signs
// in through OIDC (issue #16) and the roles come from there.
// Tests of an ordinary user's session (issue #32) set JARVIS_TEST_USER_ROLE=user (unpackaged only).
const deviceUser: DesktopUser | undefined =
  jarvisMode(agencyConfig) === "local"
    ? localUser(undefined, app.isPackaged || process.env.JARVIS_TEST_USER_ROLE !== "user")
    : undefined;
/** The system keyring's cipher, or undefined without one (or before the app is ready). */
function keyringCipher(): SecretCipher | undefined {
  try {
    return !app.isPackaged && process.env.JARVIS_VAULT_TEST_CIPHER === "1"
      ? TEST_ONLY_CIPHER
      : createSafeStorageCipher(safeStorage);
  } catch {
    return undefined;
  }
}
const authSession: AuthSession | undefined = agencyConfig?.auth
  ? new AuthSession({
      providers: agencyConfig.auth.providers,
      storePath: path.join(configuredUserDataDir, "auth-session.enc"),
      cipher: keyringCipher,
      // Chromium's network stack: the system's certificate authorities (an agency's internal CA)
      // and proxy, after the network gateway's decision, which the user is told about.
      fetch: async (url, init) => {
        const decision = await networkGateway.checkUrl(url);
        if (!decision.allowed) throw new Error(`Accès réseau refusé : ${decision.reason}`);
        return net.fetch(url, init);
      },
      openBrowser: async (url) => {
        // Tests of an unpackaged app drive the provider's page themselves.
        if (!app.isPackaged && process.env.JARVIS_OIDC_TEST_CAPTURE === "1") {
          (globalThis as { __jarvisAuthUrl?: string }).__jarvisAuthUrl = url;
          return;
        }
        await shell.openExternal(url);
      },
      onChange: (state) => {
        broadcastAuthState();
        // A signed-in user may get a configuration of their own (bundle by role, issue #100).
        if (state.status === "signed-in" && initClient && app.isReady()) scheduleInitRefresh(0);
      },
    })
  : undefined;
function broadcastAuthState(): void {
  const state = authCapability.state();
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(desktopIpc.authStateChanged, state);
  }
}
function currentUser(): DesktopUser | undefined {
  return authSession ? authSession.currentUser() : deviceUser;
}
const authCapability = {
  state: (): AuthState =>
    // Refused by the agency's server (403): locked, with its message and no way to sign in.
    initDenial
      ? { required: true, providers: [], status: "signed-out", error: initDenial }
      : (authSession?.state() ?? {
          required: false,
          providers: [],
          status: deviceUser ? "signed-in" : "signed-out",
          ...(deviceUser ? { user: deviceUser } : {}),
        }),
  signIn: (providerId: string) =>
    authSession ? authSession.signIn(providerId) : Promise.reject(new Error("Aucun fournisseur")),
  cancel: () => authSession?.cancel(),
  signOut: () =>
    authSession ? authSession.signOut() : Promise.reject(new Error("Aucun fournisseur")),
};
// Managed settings (issue #41): the agency's values, defaults and locks, then the user's choices.
const managedSettings = new ManagedSettings(
  agencyConfig?.settings ?? {},
  path.join(configuredUserDataDir, "jarvis-settings.json"),
  (key) => {
    if (key.startsWith("network.") || key === "traces.internet.upload") applyNetworkPolicy();
    if (key === "tasks.runWhenClosed") backgroundTasks.sync().catch(console.error);
    auditLog.record({
      type: "setting-changed",
      target: key,
      decidedBy: "user",
      detail: String(managedSettings.get(key).value),
    });
  },
);
// Scheduled tasks while Jarvis is closed (D8, issue #37): a systemd --user timer under $HOME.
// Only a packaged Linux build has a stable launcher; tests point HOME elsewhere explicitly.
const integrationTestHome = !app.isPackaged ? process.env.JARVIS_TEST_INTEGRATION_HOME : undefined;
const backgroundTasks = new BackgroundTasks({
  supported: process.platform === "linux" && (app.isPackaged || integrationTestHome !== undefined),
  homeDir: integrationTestHome ?? homedir(),
  enabled: () => managedSettings.getBoolean("tasks.runWhenClosed"),
  launchPath: () => resolveLaunchPath(),
  ...(integrationTestHome
    ? {
        env: { ...process.env, XDG_CONFIG_HOME: path.join(integrationTestHome, ".config") },
        // Test containers run as root, which the startup check already allows for tests.
        ...(process.env.JARVIS_ALLOW_ROOT_FOR_TESTS === "1" ? { uid: 1000 } : {}),
      }
    : {}),
});
// Internet traces (issue #42): kept 48 h on this computer; when their upload is required and has
// not succeeded for 48 h, the harness is in fault and Internet is cut (local and intranet only).
// Vault (issue #13): opened on first use, after the app is ready (safeStorage needs it).
const secretGrants = new SecretGrants(path.join(configuredUserDataDir, "secret-grants.json"));
const vaultService = new VaultService({
  userDataDir: configuredUserDataDir,
  grants: secretGrants,
  safeStorage: () => safeStorage,
  useTestCipher: !app.isPackaged && process.env.JARVIS_VAULT_TEST_CIPHER === "1",
});
const packageStore = new PackageStore({
  agentDir: agentDirSetup.agentDir,
  jarvisVersion: app.getVersion(),
  catalogs: () => [
    app.isPackaged
      ? path.join(process.resourcesPath, "catalog")
      : path.join(app.getAppPath(), "build", "catalog"),
    ...managedSettings.getList("packages.catalogs"),
  ],
  checkUrl: (url) => networkGateway.checkUrl(url),
});
packageStore.clean().catch((error: unknown) => {
  console.error("jarvis: nettoyage des paquets en attente impossible", error);
});
const internetTraces = new InternetTraceLog(
  path.join(configuredUserDataDir, "traces", "internet.jsonl"),
  path.join(configuredUserDataDir, "traces", "upload-state.json"),
);
function traceUploadRequired(): boolean {
  return (
    managedSettings.getBoolean("network.internet") &&
    managedSettings.getBoolean("traces.internet.upload")
  );
}
let inTraceFault = false;
function applyNetworkPolicy(): void {
  const fault = traceUploadRequired() && internetTraces.isInFault();
  if (fault && !inTraceFault) {
    broadcastNetworkActivity({
      id: Date.now(),
      at: new Date().toISOString(),
      source: "node",
      host: agencyConfig?.traces?.url ? new URL(agencyConfig.traces.url).hostname : "traces",
      allowed: false,
      reason: "Traces non envoyées depuis plus de 48 h : Internet coupé jusqu'au prochain envoi",
    });
  }
  inTraceFault = fault;
  const open = !fault && !initRestricted;
  const policy = networkPolicyFromConfig(
    agencyConfig,
    managedSettings.getBoolean("network.internet") && open,
    open ? managedSettings.getList("network.hosts") : [],
  );
  networkGateway.setPolicy(
    initSetup.status === "loaded"
      ? initNetworkPolicy(policy, initSetup.server.url, initRestricted)
      : policy,
  );
}
recordInternetTrace = (event) => {
  const internetReachable =
    managedSettings.getBoolean("network.internet") ||
    managedSettings.getList("network.hosts").length > 0;
  if (!internetReachable) return;
  try {
    internetTraces.record(event);
  } catch (error) {
    console.error("jarvis: trace Internet non enregistrée", error);
  }
};
try {
  internetTraces.prune();
} catch (error) {
  console.error("jarvis: purge des traces Internet impossible", error);
}
async function uploadInternetTraces(): Promise<void> {
  if (traceUploadRequired()) {
    const url = agencyConfig?.traces?.url;
    if (url) {
      try {
        await internetTraces.upload(async (traces) => {
          const response = await fetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ traces }),
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
        });
      } catch (error) {
        console.error("jarvis: envoi des traces Internet impossible", error);
      }
    }
  }
  applyNetworkPolicy();
}
setInterval(() => void uploadInternetTraces().catch(console.error), 15 * 60 * 1000).unref();
setTimeout(() => void uploadInternetTraces().catch(console.error), 30 * 1000).unref();
applyNetworkPolicy();
try {
  // The agency's model gateway (LiteLLM, issue #7), written before Pi reads models.json.
  syncManagedLlmProvider(agentDirSetup.agentDir, agencyConfig?.llm);
} catch (error) {
  console.error("jarvis: fournisseur de modèles de l'agence non appliqué", error);
}
const modelAllowed = createModelAllowList(agencyConfig?.models?.allowed);

// Assistants (decision D25, issue #92): those shipped with Jarvis, then the user's own.
const assistantStore = new AssistantStore(
  app.isPackaged
    ? path.join(process.resourcesPath, "assistants")
    : path.join(__dirname, "..", "..", "resources", "assistants"),
  path.join(configuredUserDataDir, "assistants"),
  // Assistants brought by packages switched on everywhere (A3, issue #94).
  () => packageAssistantDirs(path.join(agentDirSetup.agentDir, "settings.json")),
  // Assistants provided by the agency's configuration, locked (issue #44).
  () => agencyConfig?.assistants ?? [],
);
const assistantWorkshop = new AssistantWorkshop(assistantStore);
const projectAssistants = new ProjectAssistants(
  path.join(configuredUserDataDir, "assistant-projects.json"),
);
/** A trial (A3): the first answer of an assistant version, in a tool-less side conversation. */
async function runAssistantTrial(raw: unknown, request: string) {
  let assistant: AssistantDefinition;
  try {
    assistant = parseEditedAssistant(raw);
  } catch (error) {
    return { text: "", error: error instanceof Error ? error.message : String(error) };
  }
  const wanted = assistant.technical.model ? parseModelRef(assistant.technical.model) : undefined;
  const model =
    wanted && modelAllowed(wanted.provider, wanted.model)
      ? { provider: wanted.provider, modelId: wanted.model }
      : undefined;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180_000);
  try {
    const conversation = await createSideConversation({
      agentDir: agentDirSetup.agentDir,
      cwd: sideConversationDir(),
      systemPrompt: trialSystemPrompt(assistant),
      ...(model ? { model } : {}),
      ...(reviewerCredentialStore ? { credentialStore: reviewerCredentialStore } : {}),
    });
    try {
      return { text: await conversation.ask(request, controller.signal) };
    } finally {
      conversation.dispose();
    }
  } catch (error) {
    return { text: "", error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}
/** A question to the model in a tool-less side conversation, with the assistant's model if allowed. */
async function askWithoutTools(systemPrompt: string, prompt: string, assistantId: string) {
  const assistant = assistantStore.list().find((entry) => entry.id === assistantId);
  const wanted = assistant?.technical.model ? parseModelRef(assistant.technical.model) : undefined;
  const model =
    wanted && modelAllowed(wanted.provider, wanted.model)
      ? { provider: wanted.provider, modelId: wanted.model }
      : undefined;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180_000);
  try {
    const conversation = await createSideConversation({
      agentDir: agentDirSetup.agentDir,
      cwd: sideConversationDir(),
      systemPrompt,
      ...(model ? { model } : {}),
      ...(reviewerCredentialStore ? { credentialStore: reviewerCredentialStore } : {}),
    });
    try {
      return await conversation.ask(prompt, controller.signal);
    } finally {
      conversation.dispose();
    }
  } finally {
    clearTimeout(timer);
  }
}
/**
 * The team's final review (A7, issue #98): a tool-less side conversation, with the reviewer's
 * model of automatic approval (#54) when one is set and allowed, else the default model.
 */
async function askTeamReviewer(systemPrompt: string, prompt: string, signal?: AbortSignal) {
  const configured = approvalsConfig().reviewer.model;
  const wanted = configured ? parseModelRef(configured) : undefined;
  const model =
    wanted && modelAllowed(wanted.provider, wanted.model)
      ? { provider: wanted.provider, modelId: wanted.model }
      : undefined;
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 180_000);
  try {
    const conversation = await createSideConversation({
      agentDir: agentDirSetup.agentDir,
      cwd: sideConversationDir(),
      systemPrompt,
      ...(model ? { model } : {}),
      ...(reviewerCredentialStore ? { credentialStore: reviewerCredentialStore } : {}),
    });
    try {
      return await conversation.ask(prompt, controller.signal);
    } finally {
      conversation.dispose();
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
/** Team mode (A7): each subtask is a child thread of the asking thread. */
const teamHost: TeamHost = {
  startChild: (parent, input) => store.startTeamChildThread(parent, input),
  sendToThread: (ref, text) => store.sendMissionMessage(ref, text),
  threadStatus: (ref) => store.missionThreadStatus(ref),
  lastReply: (ref) => store.missionLastReply(ref),
  threadUsage: async (ref) => ({
    costUsd: (await store.getTurnStats(ref)).reduce((sum, turn) => sum + turn.costUsd, 0),
  }),
  ask: askTeamReviewer,
};
// Notebooks of lessons (A5, issue #96): the user's own, on this computer.
const notebookService = new NotebookService(path.join(configuredUserDataDir, "notebook.json"), {
  ask: askWithoutTools,
  // `[secret:nom]` is how the vault masks a value; a lesson keeps the agent's reference form.
  redactSecrets: (text) =>
    vaultService.redact(text).replace(/\[secret:([^\]]+)\]/g, "{{secret:$1}}"),
  autoAccept: () => managedSettings.getBoolean("assistants.lessons.autoAccept"),
  promote: (assistantId, text) => {
    assistantStore.reload();
    const assistant = assistantStore.get(assistantId);
    if (!assistant) throw new Error("Unknown assistant.");
    const saved = assistantWorkshop.save({
      ...assistant,
      business: {
        ...assistant.business,
        instructions: `${assistant.business.instructions.trimEnd()}\n- ${text}`,
      },
    });
    auditLog.record({ type: "assistant-saved", target: `${saved.id}@${saved.version}` });
    return Promise.resolve(saved.version);
  },
});
/** Assistant active in each Pi session, as the extension last read it (composer selector). */
const activeAssistants = new Map<string, string>();
const assistantDisplayName = (assistant: AssistantDefinition) =>
  typeof assistant.name === "string"
    ? assistant.name
    : mainLocale() === "fr"
      ? assistant.name.fr
      : (assistant.name.en ?? assistant.name.fr);
try {
  applyDefaultModel({
    agentDir: agentDirSetup.agentDir,
    defaultModel: agencyConfig?.models?.default,
    isAllowed: modelAllowed,
  });
} catch (error) {
  console.error("jarvis: modèle par défaut non appliqué", error);
}
if (localConfig.status === "invalid") {
  console.error(
    `jarvis: configuration locale ignorée (${localConfig.path}) : ${localConfig.error}`,
  );
  app
    .whenReady()
    .then(() =>
      dialog.showMessageBox({
        type: "warning",
        title: "Jarvis",
        message: mainT("dialog.localConfigInvalid"),
        detail: `${localConfig.path}\n\n${localConfig.error}`,
      }),
    )
    .catch((error: unknown) => console.error("[main] local config warning failed", error));
}

// Audit log (issue #31): off unless the agency's configuration turns it on.
const auditLog = new AuditLog({
  directory: path.join(configuredUserDataDir, "audit"),
  config: agencyConfig?.audit ?? DEFAULT_AUDIT_CONFIG,
  redact: (text) => vaultService.redact(text),
  onProblem: (problem, detail) => {
    console.error(`[jarvis] audit ${problem}: ${detail}`);
    if (problem === "chain-broken") {
      auditLog.record({ type: "audit-chain-broken", detail });
    }
    if (!Notification.isSupported()) return;
    new Notification({
      title: "Jarvis",
      body: mainT(problem === "chain-broken" ? "audit.chainBroken" : "audit.writeFailed"),
    }).show();
  },
});
const auditToolStarts = new Map<string, number>();
function auditSessionEvent(event: SessionDriverEvent): void {
  if (!auditLog.enabled) return;
  const base = {
    sessionId: event.sessionRef.sessionId,
    workspace: event.sessionRef.workspaceId,
  };
  if (event.type === "toolStarted") {
    auditToolStarts.set(event.callId, Date.now());
    auditLog.record({
      ...base,
      type: "tool-call",
      step: "started",
      callId: event.callId,
      tool: event.toolName,
      target: toolTarget(event.toolName, event.input),
      decidedBy: "automatic",
      ...(event.input === undefined ? {} : { args: event.input }),
    });
  } else if (event.type === "toolFinished") {
    const startedAt = auditToolStarts.get(event.callId);
    auditToolStarts.delete(event.callId);
    auditLog.record({
      ...base,
      type: "tool-call",
      step: "finished",
      callId: event.callId,
      success: event.success,
      ...(startedAt === undefined ? {} : { durationMs: Date.now() - startedAt }),
    });
  }
}

// Command sandbox (issue #55): Landlock + seccomp through jarvis-sandbox, network only through
// the proxy below. Required in the packaged app unless the agency says otherwise; preferred in
// development (an unpackaged build may set JARVIS_SANDBOX_MODE).
function sandboxConfig(): SandboxConfig {
  const base = sandboxBaseConfig();
  // The folders the user opened in Settings; checked again here, where they are used.
  const opened = (key: "sandbox.readPaths" | "sandbox.writePaths") =>
    managedSettings
      .getList(key)
      .filter((entry) => !exposesPrivateFolder(entry, { userData: configuredUserDataDir }));
  return {
    ...base,
    readPaths: [...base.readPaths, ...opened("sandbox.readPaths")],
    writePaths: [...base.writePaths, ...opened("sandbox.writePaths")],
  };
}
function sandboxBaseConfig(): SandboxConfig {
  const configured = agencyConfig?.sandbox;
  if (configured) return configured;
  const testMode = process.env.JARVIS_SANDBOX_MODE;
  const mode =
    !app.isPackaged && (testMode === "off" || testMode === "preferred" || testMode === "required")
      ? testMode
      : app.isPackaged
        ? "required"
        : "preferred";
  return { mode, readPaths: [], writePaths: [] };
}
const sandboxLauncher = findSandboxLauncher({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appRoot: app.getAppPath(),
  ...(process.env.JARVIS_SANDBOX_BIN ? { override: process.env.JARVIS_SANDBOX_BIN } : {}),
});
const execFileAsync = promisify(execFile);
/** What the launcher reports about this kernel; read once at startup, before any session. */
let sandboxProbe: { landlock: number; network: boolean } | undefined;
async function probeSandbox(): Promise<void> {
  if (!sandboxLauncher) return;
  try {
    const { stdout } = await execFileAsync(sandboxLauncher, ["--probe"], { timeout: 5000 });
    sandboxProbe = JSON.parse(stdout) as { landlock: number; network: boolean };
  } catch (error) {
    console.error("[jarvis] sandbox probe failed", error);
  }
}
const sandboxProxy = new SandboxProxy(networkGateway);

/** Ce que la passerelle refuse en plus pour un assistant qui limite ses hôtes (issue #99). */
function assistantNetworkLimit(assistant: AssistantDefinition, hosts: readonly string[]) {
  return {
    allows: (host: string) => hostAllowed(host, hosts),
    get reason() {
      return mainT("assistants.networkLimit", { name: assistantDisplayName(assistant) });
    },
  };
}

/** Proxies du bac à sable restreints aux hôtes d'un assistant, démarrés à la première commande. */
const restrictedProxies = new Map<string, SandboxProxy>();
function restrictedProxyPort(
  assistant: AssistantDefinition,
  hosts: readonly string[],
): Promise<number> {
  const key = `${assistant.id}\n${[...hosts].sort().join(",")}`;
  let proxy = restrictedProxies.get(key);
  if (!proxy) {
    proxy = new SandboxProxy(networkGateway, assistantNetworkLimit(assistant, hosts));
    restrictedProxies.set(key, proxy);
  }
  return proxy.start();
}

/** Hôte refusé par l'assistant actif : noté et signalé comme toute tentative d'accès réseau. */
function refuseAssistantHost(host: string, assistant: AssistantDefinition) {
  const hosts = assistant.technical.network ?? [];
  networkGateway.check(
    "chromium",
    { host, port: undefined, addresses: [] },
    assistantNetworkLimit(assistant, hosts),
  );
}

/** Dictée (issue #46) : réglée quand un point d'accès et un modèle sont donnés. */
function dictationSettings() {
  const protocol: DictationProtocol =
    managedSettings.getString("voice.transcription.protocol") === "realtime"
      ? "realtime"
      : "transcriptions";
  return {
    enabled: managedSettings.getBoolean("voice.dictation"),
    url: managedSettings.getString("voice.transcription.url"),
    protocol,
    model: managedSettings.getString("voice.transcription.model"),
    language: managedSettings.getString("voice.transcription.language"),
    secret: managedSettings.getString("voice.transcription.secret"),
  };
}
const dictationService = new DictationService({
  availability: () => {
    const settings = dictationSettings();
    return {
      available: settings.enabled && settings.url !== "" && settings.model !== "",
      protocol: settings.protocol,
    };
  },
  config: async () => {
    const { url, protocol, model, language, secret } = dictationSettings();
    const apiKey = secret ? (await vaultService.opened())?.value(secret) : undefined;
    if (secret && !apiKey) throw new Error(mainT("dictation.secretMissing", { name: secret }));
    return { url, protocol, model, language, ...(apiKey ? { apiKey } : {}) };
  },
  failed: (detail) => mainT("dictation.failed", { detail }),
});

/** Reconnaissance de texte (issue #45) : réglée quand un point d'accès et un modèle sont donnés. */
function ocrSettings() {
  return {
    url: managedSettings.getString("ocr.url"),
    protocol: (managedSettings.getString("ocr.protocol") === "mistral" ? "mistral" : "chat") as
      "chat" | "mistral",
    model: managedSettings.getString("ocr.model"),
    prompt: managedSettings.getString("ocr.prompt"),
    secret: managedSettings.getString("ocr.secret"),
  };
}
const ocrCache = new OcrCache();
const rasterizePdf = pdfRasterizer({
  wrap: (argv, folder) => sandboxWrap(argv, [folder]),
  unavailable: () => mainT("ocr.pdfUnavailable"),
});
const ocrDriver: OcrDriver = {
  available: () => {
    const settings = ocrSettings();
    return settings.url !== "" && settings.model !== "";
  },
  automatic: () => managedSettings.getBoolean("ocr.automatic"),
  folders: () => {
    const config = sandboxConfig();
    return [...config.readPaths, ...config.writePaths];
  },
  recognize: (document, signal) =>
    ocrCache.get(document, async () => {
      const { url, protocol, model, prompt, secret } = ocrSettings();
      const apiKey = secret ? (await vaultService.opened())?.value(secret) : undefined;
      if (secret && !apiKey) throw new Error(mainT("dictation.secretMissing", { name: secret }));
      try {
        return await recognizeText(
          { url, protocol, model, prompt, ...(apiKey ? { apiKey } : {}) },
          document,
          { rasterize: rasterizePdf, ...(signal ? { signal } : {}) },
        );
      } catch (error) {
        throw new Error(
          mainT("ocr.failed", { detail: error instanceof Error ? error.message : String(error) }),
        );
      }
    }),
};

/** Lecture à voix haute (issue #47) : sans adresse propre, le service de la dictée. */
function speechSettings() {
  const ownUrl = managedSettings.getString("voice.speech.url");
  return {
    enabled: managedSettings.getBoolean("voice.speech"),
    url: ownUrl || managedSettings.getString("voice.transcription.url"),
    model: managedSettings.getString("voice.speech.model"),
    voice: managedSettings.getString("voice.speech.voice"),
    speed: Number(managedSettings.getString("voice.speech.speed")) || 1,
    secret:
      managedSettings.getString("voice.speech.secret") ||
      (ownUrl ? "" : managedSettings.getString("voice.transcription.secret")),
  };
}
/** Messagerie et agenda (issue #51) : serveurs dans les réglages, mot de passe dans le coffre. */
const mailService = new MailService({
  settings: () => ({
    imap: managedSettings.getString("mail.imap"),
    smtp: managedSettings.getString("mail.smtp"),
    caldav: managedSettings.getString("mail.caldav"),
    username: managedSettings.getString("mail.username"),
    address: managedSettings.getString("mail.address"),
    secret: managedSettings.getString("mail.secret"),
  }),
  secret: async (name) => (await vaultService.opened())?.value(name),
  t: (key, values) => mainT(key, values),
});
const speechService = new SpeechService({
  available: () => {
    const settings = speechSettings();
    return settings.enabled && settings.url !== "" && settings.model !== "";
  },
  config: async () => {
    const { url, model, voice, speed, secret } = speechSettings();
    const apiKey = secret ? (await vaultService.opened())?.value(secret) : undefined;
    if (secret && !apiKey) throw new Error(mainT("dictation.secretMissing", { name: secret }));
    return { url, model, voice, speed, ...(apiKey ? { apiKey } : {}) };
  },
  failed: (detail) => mainT("speech.failed", { detail }),
});

// Built-in browser the agent drives (issue #28): shown in the side panel, behind the gateway.
const agentBrowser = new AgentBrowser({
  onState: (state) => broadcastToWindows(desktopIpc.browserState, state),
  onActivity: (activity) => broadcastToWindows(desktopIpc.browserActivity, activity),
});
// Its sign-ins (issue #80): imported from the user's browsers at their request, site by site.
const browserConnections = new BrowserConnections({
  session: agentBrowserSession,
  registryPath: path.join(configuredUserDataDir, "browser-connections.json"),
  scratch: path.join(configuredUserDataDir, "browser-import"),
  home: homedir(),
  onChange: (detail) =>
    auditLog.record({
      type: "setting-changed",
      target: "browser.connections",
      decidedBy: "user",
      detail,
    }),
});
// Embedded draw.io editor (issue #29): offline, shown in the side panel.
const drawioEditor = new DrawioEditor({
  root: app.isPackaged
    ? path.join(process.resourcesPath, "drawio")
    : path.join(app.getAppPath(), "vendor", "drawio"),
  preload: path.join(__dirname, "..", "preload", "drawio-preload.js"),
  locale: () => mainLocale(),
  onState: (state) => broadcastToWindows(desktopIpc.drawioState, state),
});
// Embedded office suite, ONLYOFFICE editors working offline (issue #81): shown in the side panel.
const officeEditor = new OfficeEditor({
  root: app.isPackaged
    ? path.join(process.resourcesPath, "onlyoffice")
    : path.join(app.getAppPath(), "vendor", "onlyoffice"),
  templates: app.isPackaged
    ? path.join(process.resourcesPath, "office-templates")
    : path.join(app.getAppPath(), "resources", "office-templates"),
  preload: path.join(__dirname, "..", "preload", "office-preload.js"),
  locale: () => mainLocale(),
  userName: () => currentUser()?.displayName || "Jarvis",
  onState: (state) => broadcastToWindows(desktopIpc.officeEditorState, state),
});
function broadcastToWindows(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload);
  }
}
function sandboxReady(): boolean {
  return sandboxLauncher !== undefined && (sandboxProbe?.landlock ?? 0) > 0;
}
/** The argv that runs a command in the sandbox for these folders, or the argv itself. */
function sandboxWrap(
  argv: readonly string[],
  folders: readonly string[],
  keepEnv: readonly string[] = [],
  readPaths: readonly string[] = [],
): readonly string[] {
  const config = sandboxConfig();
  if (config.mode === "off") return argv;
  if (!sandboxLauncher || !sandboxReady()) {
    if (config.mode === "required") throw new Error(mainT("sandbox.unavailable"));
    console.warn("[jarvis] sandbox unavailable: running without it (preferred mode)");
    return argv;
  }
  const base = sandboxPolicy({ config, folders, proxyPort: sandboxProxy.port || undefined });
  const policy = { ...base, read: [...base.read, ...readPaths], keepEnv };
  return sandboxArgv(sandboxLauncher, policy, argv);
}

/** Stdio MCP servers run in the sandbox too, in their own folder (issue #55). */
function wrapMcpStdio(server: McpStdioLaunch): { command: string; args: string[] } {
  const paths = mcpLaunchPaths(server.command, server.args, (path) => {
    try {
      const stats = statSync(path);
      return stats.isDirectory() ? "directory" : stats.isFile() ? "file" : undefined;
    } catch {
      return undefined;
    }
  });
  const [command, ...args] = sandboxWrap(
    [server.command, ...server.args],
    [server.cwd, ...paths.write],
    server.envNames,
    paths.read,
  );
  return { command: command!, args };
}

/**
 * Automations (issue #84): a command runs on the computer only if the agency allows commands
 * outside the sandbox and the floor rules (elevation, Jarvis's own files) let it through.
 */
function assertMissionCommand(input: Pick<MissionInput, "action">, cwd: string): void {
  if (input.action?.kind !== "command") return;
  if (!managedSettings.getBoolean("sandbox.hostCommands")) {
    throw new MissionError(mainT("missions.command.hostOff"));
  }
  const verdict = floorVerdict(
    "bash",
    { command: input.action.command },
    { jarvisDir: configuredUserDataDir, cwd, writtenFiles: new Set(), looksLikeSecret },
  );
  if (verdict.kind === "deny") {
    throw new MissionError(mainT("missions.command.denied", { reason: verdict.reason }));
  }
}

/** The user approves a new or changed trigger or action, shown in full (issue #84). */
async function approveMission(
  window: BrowserWindow,
  input: MissionInput,
  folder: string,
): Promise<boolean> {
  const { response } = await dialog.showMessageBox(window, {
    type: "question",
    title: "Jarvis",
    message: mainT("missions.approve.message"),
    detail: mainT("missions.approve.detail", {
      title: input.title,
      folder,
      text: missionApprovalText(input),
    }),
    buttons: [mainT("missions.approve.cancel"), mainT("missions.approve.confirm")],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  return response === 1;
}

/** A mission's script (in the sandbox) or command (on the computer), with the trigger's data. */
async function runMissionAction(
  mission: MissionDefinition,
  run: MissionRun,
): Promise<{ exitCode: number | null; output: string }> {
  const action = mission.action;
  if (!action || action.kind === "prompt") throw new MissionError("no action");
  const workspace = (await store.getState()).workspaces.find(
    (entry) => entry.id === mission.workspaceId,
  );
  if (!workspace) throw new MissionError("unknown folder");
  assertMissionCommand(mission, workspace.path);
  if (action.kind === "command") {
    const pins = await pinCommandScripts(action.command, workspace.path);
    if (!samePins(mission.pins, pins)) throw new MissionError(mainT("missions.command.changed"));
  }
  auditLog.assertWritable();
  const vault = await vaultService.opened().catch(() => undefined);
  const env = {
    JARVIS_MISSION: mission.title,
    JARVIS_TRIGGER: run.cause,
    ...(run.file ? { JARVIS_FILE: run.file } : {}),
    ...(run.event ? { JARVIS_EVENT: run.event } : {}),
  };
  const command = action.kind === "script" ? action.script : action.command;
  const result = await runCommand({
    command,
    cwd: workspace.path,
    timeoutMs: 10 * 60_000,
    env,
    redact: (text) => (vault ? vault.redact(text) : text),
    ...(action.kind === "script"
      ? { wrap: (argv: readonly string[]) => sandboxWrap(argv, [workspace.path], Object.keys(env)) }
      : {}),
  });
  return { exitCode: result.exitCode, output: result.output };
}

/** The MCP trigger's call: a global server, with the vault's secrets and the sandbox. */
async function pollMissionMcp(trigger: {
  server: string;
  tool: string;
  arguments?: Readonly<Record<string, unknown>>;
}): Promise<string> {
  const resolveSecret = mcpSecretOptions()?.resolveSecret;
  try {
    return await callGlobalMcpTool({
      agentDir: agentDirSetup.agentDir,
      server: trigger.server,
      tool: trigger.tool,
      ...(trigger.arguments ? { arguments: trigger.arguments } : {}),
      ...(resolveSecret ? { resolveSecret } : {}),
      wrapStdio: wrapMcpStdio,
    });
  } catch (error) {
    if (error instanceof McpCallError && error.code === "unknown-server") {
      throw new MissionError(mainT("missions.mcp.unknownServer", { server: trigger.server }));
    }
    if (error instanceof McpCallError && error.code === "tool-error") {
      throw new MissionError(mainT("missions.mcp.toolError", { message: error.message }));
    }
    throw error;
  }
}

/** The office suite to use (issue #30): the user's or agency's choice, else the one installed. */
function officeSuite() {
  return findOfficeSuite({ configured: managedSettings.getString("office.path") });
}

/** Converts a document of the discussion's folder with LibreOffice, in the sandbox (issue #30). */
async function convertOfficeDocument(cwd: string, document: string, format: OfficeFormat) {
  const suite = await officeSuite();
  if (!suite) throw new OfficeError(mainT("office.unavailable"));
  const input = await resolveOfficeInput(cwd, document);
  const profile = officeProfile();
  mkdirSync(profile, { recursive: true });
  // The suite's own installation is read, wherever it is (a suite under $HOME included).
  const installation = path.dirname(path.dirname(realpathSync(suite.program)));
  const [command, ...args] = sandboxWrap(
    convertArgv({ program: suite.program, input, format, profile }),
    [cwd, profile],
    [],
    [installation, ...OFFICE_SYSTEM_READ.filter((entry) => existsSync(entry))],
  );
  try {
    await execFileAsync(command!, args, {
      timeout: 180_000,
      env: { ...process.env, ...officeEnv(profile) },
    });
  } catch (error) {
    console.error("[jarvis] office conversion", error);
    throw new OfficeError(mainT("office.failed", { path: document }));
  }
  const output = convertedPath(input, format);
  if (!existsSync(output)) throw new OfficeError(mainT("office.failed", { path: document }));
  return output;
}
const sandboxExtension = createSandboxExtension({
  config: sandboxConfig,
  launcher: () => sandboxLauncher,
  available: sandboxReady,
  proxyPort: () => sandboxProxy.port || undefined,
  labels: () => ({ unavailable: mainT("sandbox.unavailable"), refused: mainT("sandbox.refused") }),
  restriction: async (sessionId, cwd) => {
    const assistantId = activeAssistants.get(sessionId);
    const assistant = assistantId ? assistantStore.get(assistantId) : undefined;
    if (!assistant) return undefined;
    const restriction = restrictionOf(assistant, { cwd, granted: sandboxConfig().writePaths });
    if (!restriction) return undefined;
    const name = assistantDisplayName(assistant);
    return {
      ...(restriction.folders ? { folders: restriction.folders } : {}),
      ...(restriction.network
        ? { proxyPort: await restrictedProxyPort(assistant, restriction.network) }
        : {}),
      unconfinable: mainT("assistants.unconfinable", { name, tool: "bash" }),
    };
  },
  onRefused: (refusal) =>
    auditLog.record({
      type: "sandbox-denied",
      sessionId: refusal.sessionId,
      tool: refusal.tool,
      decision: "denied",
      decidedBy: "rule",
      reason: refusal.reason,
    }),
  onUnsandboxed: (refusal) =>
    auditLog.record({
      type: "sandbox-denied",
      sessionId: refusal.sessionId,
      tool: refusal.tool,
      decision: "allowed",
      decidedBy: "rule",
      reason: `preferred: ${refusal.reason}`,
    }),
});

/** The provider credentials, for the reviewer's model calls (issue #54); set once the app is ready. */
let reviewerCredentialStore: EncryptedCredentialStore | undefined;
// Approvals (issue #53): floor rules, then each discussion's mode, before every tool. In an
// unpackaged build a test harness may change the default mode (JARVIS_APPROVAL_DEFAULT_MODE).
function approvalsConfig(): ApprovalsConfig {
  const agency = agencyConfig?.approvals ?? DEFAULT_APPROVALS;
  const testDefault = process.env.JARVIS_APPROVAL_DEFAULT_MODE;
  const config =
    !app.isPackaged && !agencyConfig?.approvals && isApprovalMode(testDefault)
      ? { ...agency, defaultMode: testDefault }
      : agency;
  // Full access is offered to administrators only (issue #32), unless it is the agency's default.
  if (currentUser()?.isAdmin === true || config.defaultMode === "full") return config;
  return { ...config, offeredModes: config.offeredModes.filter((mode) => mode !== "full") };
}
const approvalModes = new ApprovalModes(
  path.join(configuredUserDataDir, "approval-modes.json"),
  approvalsConfig,
);
const approvalsExtension = createApprovalsExtension({
  mode: (sessionId) => approvalModes.get(sessionId),
  hostCommands: () => managedSettings.getBoolean("sandbox.hostCommands"),
  // Write tools reach what the command sandbox lets commands write (issue #85 follow-up).
  writableFolders: () => sandboxConfig().writePaths,
  watchRepairs: {
    approve: (toolCallId, repair) => watchRepairs.approve(toolCallId, repair),
    use: async (sessionId, tool, command, cwd) =>
      (await watchService?.useRepair(sessionId, tool, command, cwd)) ?? false,
    summary: (repair, input) =>
      mainT(
        repair.tool === "host_command" ? "approval.watchRepair.host" : "approval.watchRepair.bash",
        {
          command: repair.command,
          cwd: repair.cwd,
          hours: String(Math.round(parseWatchInput(input, repair.cwd).durationMs / 360_000) / 10),
          times: String(MAX_WATCH_REPAIRS),
        },
      ),
  },
  config: approvalsConfig,
  jarvisDir: configuredUserDataDir,
  looksLikeSecret,
  timeoutMs:
    !app.isPackaged && Number(process.env.JARVIS_APPROVAL_TIMEOUT_MS) > 0
      ? Number(process.env.JARVIS_APPROVAL_TIMEOUT_MS)
      : 5 * 60_000,
  labels: () => ({
    title: (tool, summary, reason) => mainT("approval.title", { tool, summary, reason }),
    once: mainT("approval.once"),
    duringWatch: mainT("approval.duringWatch"),
    alwaysTool: mainT("approval.alwaysTool"),
    alwaysCommand: mainT("approval.alwaysCommand"),
    deny: mainT("approval.deny"),
    denied: mainT("approval.denied"),
    noAnswer: mainT("approval.noAnswer"),
    nobody: mainT("approval.nobody"),
    reviewerUnsure: (reason) => mainT("reviewer.unsure", { reason }),
    reviewerFailed: mainT("reviewer.failed"),
    reviewerDenied: (reason) => mainT("reviewer.denied", { reason }),
    reviewerAllowed: (reason) => mainT("reviewer.allowed", { reason }),
    allowAnyway: mainT("reviewer.allowAnyway"),
    reviewerBlocked: mainT("reviewer.blocked"),
    reviewerSuspended: mainT("reviewer.suspended"),
  }),
  looksLikeSecretArgs: looksLikeSecret,
  // The reviewer (issue #54): a tool-less model session, through the gateway like any model call.
  reviewer: () => {
    const config = approvalsConfig().reviewer;
    if (!config.enabled) return undefined;
    return {
      observe: config.observe,
      review: (input, sessionModel) =>
        reviewAction(
          input,
          async (system, prompt, signal) => {
            const configured = config.model ? parseModelRef(config.model) : undefined;
            const model = configured
              ? { provider: configured.provider, modelId: configured.model }
              : sessionModel;
            const conversation = await createSideConversation({
              agentDir: agentDirSetup.agentDir,
              cwd: sideConversationDir(),
              systemPrompt: system,
              ...(model ? { model } : {}),
              ...(reviewerCredentialStore ? { credentialStore: reviewerCredentialStore } : {}),
            });
            try {
              return await conversation.ask(prompt, signal);
            } finally {
              conversation.dispose();
            }
          },
          config.timeoutMs,
        ),
    };
  },
  audit: (entry) =>
    auditLog.record({
      type: "approval",
      sessionId: entry.sessionId,
      tool: entry.tool,
      decision: entry.decision,
      decidedBy: entry.decidedBy,
      ...(entry.reason ? { reason: entry.reason } : {}),
      ...(entry.observed ? { step: "observed" } : {}),
    }),
});

// Secrets in tools (issue #14): the user allows each use once, for a discussion or for a project.
const SECRET_ANSWERS: readonly SecretGrantAnswer[] = ["deny", "once", "session", "project"];
async function askSecretUse(request: SecretUseRequest): Promise<SecretGrantAnswer> {
  const testAnswer = process.env.JARVIS_SECRET_GRANT_TEST_ANSWER;
  if (!app.isPackaged && SECRET_ANSWERS.includes(testAnswer as SecretGrantAnswer)) {
    return testAnswer as SecretGrantAnswer;
  }
  const options: Electron.MessageBoxOptions = {
    type: "question",
    title: "Jarvis",
    message: mainT("secret.message", { secret: request.secret }),
    detail: mainT("secret.detail", { tool: request.toolName, project: request.projectPath }),
    buttons: [
      mainT("secret.deny"),
      mainT("secret.once"),
      mainT("secret.session"),
      mainT("secret.project"),
    ],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  const { response } = window
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options);
  return SECRET_ANSWERS[response] ?? "deny";
}
const secretsExtension = createSecretsExtension({
  vault: () => vaultService.opened(),
  grants: secretGrants,
  ask: askSecretUse,
  // A project's permissions cover all its folders (decision D10).
  projectKey: (cwd) => {
    const project = store?.projectForPath(cwd);
    return project ? `projet:${project.id}` : cwd;
  },
  // Each access, by name only, in the audit log (issue #31); refused in fail-closed when it
  // cannot be written.
  beforeAccess: () => auditLog.assertWritable(),
  onAccess: (access) =>
    auditLog.record({
      type: "secret-access",
      sessionId: access.sessionId,
      tool: access.toolName,
      target: access.secret,
      decision: access.decision,
      decidedBy: access.decidedBy,
      ...(access.reason ? { reason: access.reason } : {}),
    }),
});

// Provider credentials (issue #15): encrypted by the system keyring in auth.json.enc instead of
// Pi's plain auth.json, which is imported once and removed. Without a secure keyring, Pi keeps
// its plain file and the reason is logged.
function providerCredentialStore(): EncryptedCredentialStore | undefined {
  const cipher = keyringCipher();
  if (!cipher) {
    console.warn("[jarvis] no secure keyring: provider credentials stay in auth.json");
    return undefined;
  }
  return new EncryptedCredentialStore({
    encryptedPath: path.join(agentDirSetup.agentDir, "auth.json.enc"),
    legacyPath: path.join(agentDirSetup.agentDir, "auth.json"),
    cipher,
  });
}

// MCP credentials (issue #15): OAuth tokens encrypted in mcp-auth.json.enc, plain keys of the
// global mcp.json moved into the vault and bound to their server. Without a keyring, Pi keeps
// its plain files and the reason is logged.
// One instance: it caches the bindings, and the agency's catalogue adds to them (issue #34).
let mcpBindings: McpSecretBindings | undefined;
function mcpSecretBindings(cipher: SecretCipher): McpSecretBindings {
  mcpBindings ??= new McpSecretBindings(
    path.join(configuredUserDataDir, "mcp-secrets.enc"),
    cipher,
  );
  return mcpBindings;
}

function mcpSecretOptions(): McpSecretOptions | undefined {
  const cipher = keyringCipher();
  if (!cipher) {
    console.warn("[jarvis] no secure keyring: MCP credentials stay in mcp-auth.json");
    return undefined;
  }
  const bindings = mcpSecretBindings(cipher);
  let vault: SecretVault | undefined;
  return {
    credentialsBackend: new EncryptedTextBackend({
      encryptedPath: path.join(agentDirSetup.agentDir, "mcp-auth.json.enc"),
      legacyPath: path.join(agentDirSetup.agentDir, "mcp-auth.json"),
      cipher,
    }),
    // Before each session's MCP extension: open the vault and move any key typed in mcp.json.
    ready: async () => {
      vault = await vaultService.opened();
      if (!vault) return;
      const moved = await moveMcpJsonSecrets({
        mcpJsonPath: path.join(agentDirSetup.agentDir, "mcp.json"),
        vault,
        bindings,
      }).catch((error: unknown) => {
        console.error("[jarvis] mcp.json keys not moved", error);
        return [];
      });
      if (moved.length > 0)
        console.info(`[jarvis] MCP keys moved to the vault: ${moved.join(", ")}`);
    },
    resolveSecret: (name, server) =>
      bindings.allows(name, server) ? vault?.value(name) : undefined,
  };
}

/** Working directory of side conversations (issue #21): private and empty, never read. */
function sideConversationDir(): string {
  const dir = path.join(configuredUserDataDir, "side-conversations");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

// Settings › Application (issue #43): the local configuration, editable in development builds by an
// administrator. A saved file applies at the next start.
let appConfigSaved = false;
const appConfigEditable = () =>
  localConfig.status !== "production" && currentUser()?.isAdmin === true;
function appConfigState(): AppConfigState {
  const editable = appConfigEditable();
  const file = editable ? readLocalConfigText(configuredUserDataDir) : { text: "", exists: false };
  return {
    editable,
    path: localConfigPath(configuredUserDataDir),
    ...file,
    status: localConfig.status,
    ...(localConfig.status === "invalid" ? { error: localConfig.error } : {}),
    restartRequired: appConfigSaved || initRestartRequired,
    ...(initSetup.status !== "absent" ? { server: initServerView() } : {}),
  };
}
const appConfigCapability = {
  state: appConfigState,
  check: checkLocalConfigText,
  save(text: string): AppConfigState {
    if (!appConfigEditable()) throw new Error("La configuration est fournie par l'agence.");
    saveLocalConfigText(configuredUserDataDir, text);
    appConfigSaved = true;
    return appConfigState();
  },
  restart(): void {
    app.relaunch();
    app.quit();
  },
};

// Initialization call (issue #100): asked once the app is ready, then every 6 hours, sooner after
// a failure (1 minute, doubling) and at each sign-in.
let initTimer: NodeJS.Timeout | undefined;
let initFailures = 0;
let initRefreshing = false;
let initRestrictedNotified = false;
function initServerView(): InitServerView {
  if (initSetup.status === "invalid") return { status: "invalid", error: initSetup.error };
  const url = initSetup.status === "loaded" ? initSetup.server.url : undefined;
  const status: InitServerView["status"] = initDenial
    ? "denied"
    : initRestricted
      ? "restricted"
      : initLastSuccessAt
        ? "ok"
        : initError
          ? "stale"
          : "pending";
  return {
    status,
    ...(url ? { url } : {}),
    ...(agencyConfig && initClient
      ? { issuedAt: agencyConfig.issuedAt, expiresAt: agencyConfig.expiresAt }
      : {}),
    ...(initLastSuccessAt ? { lastSuccessAt: initLastSuccessAt } : {}),
    ...(initDenial ? { error: initDenial } : initError ? { error: initError } : {}),
  };
}
function scheduleInitRefresh(delayMs: number): void {
  if (!initClient) return;
  clearTimeout(initTimer);
  initTimer = setTimeout(() => {
    refreshInitConfig().catch((error: unknown) => console.error("[init] refresh failed", error));
  }, delayMs);
  initTimer.unref();
}
async function refreshInitConfig(): Promise<void> {
  if (!initClient || initRefreshing) return;
  initRefreshing = true;
  const deniedBefore = initDenial;
  try {
    const outcome = await initClient.refresh();
    if (outcome.kind === "failed") {
      initFailures += 1;
      initError = outcome.error;
      console.warn(`[init] configuration de l'agence non reçue : ${outcome.error}`);
    } else {
      initFailures = 0;
      initError = undefined;
      if (outcome.kind === "denied") {
        initDenial = outcome.message;
      } else {
        initDenial = undefined;
        initLastSuccessAt = new Date().toISOString();
        if (outcome.kind === "updated") applyInitBundle(outcome.bundle);
      }
    }
    if (initRestricted && !initRestrictedNotified) {
      initRestrictedNotified = true;
      broadcastNetworkActivity({
        id: Date.now(),
        at: new Date().toISOString(),
        source: "node",
        host: initSetup.status === "loaded" ? new URL(initSetup.server.url).host : "init",
        allowed: false,
        reason: mainT("init.restricted"),
      });
    }
    if (initDenial !== deniedBefore) broadcastAuthState();
  } finally {
    initRefreshing = false;
    scheduleInitRefresh(nextInitDelay(initFailures));
  }
}
function applyInitBundle(bundle: ManagedConfigBundle): void {
  const changed = startupFieldsChanged(agencyConfig, bundle);
  agencyConfig = bundle;
  initRestricted = false;
  initRestrictedNotified = false;
  // Applied at once: settings and locks, network, assistants, prompt, approvals, features.
  managedSettings.setAgency(bundle.settings ?? {});
  assistantStore.reload();
  applyNetworkPolicy();
  auditLog.record({
    type: "setting-changed",
    target: "agency-configuration",
    decidedBy: "automatic",
    detail: bundle.issuedAt,
  });
  if (changed.length === 0) return;
  // Read at startup only (gateway to the models, identity, sandbox...): a restart is offered.
  initRestartRequired = true;
  console.log(`[init] redémarrage nécessaire pour : ${changed.join(", ")}`);
  if (Notification.isSupported()) {
    new Notification({ title: "Jarvis", body: mainT("init.restartRequired") }).show();
  }
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  // app.quit() before ready can leave a windowless macOS process alive.
  // Duplicate instances have no store or windows, so exit immediately.
  app.exit(0);
}

app.on("second-instance", () => {
  const window = windowOwner.foreground();
  if (!window) {
    // Started without a window: a launch by the user opens one, and Jarvis then stays open.
    if (launchMode !== "window" && app.isReady()) {
      launchMode = "window";
      createAppWindow();
    }
    return;
  }
  if (window.isMinimized()) {
    window.restore();
  }
  window.show();
  window.focus();
});

app
  .whenReady()
  .then(async () => {
    if (!hasSingleInstanceLock) {
      return;
    }

    // On macOS, packaged builds already render the dock icon from `icon.icns`
    // in the app bundle. In dev we override the generic Electron dock icon with
    // the real PNG so the running app looks right end-to-end.
    if (process.platform === "darwin" && !app.isPackaged) {
      app.dock?.setIcon(appIcon);
    }

    let generateThreadTitleOverride:
      | ((
          workspace: WorkspaceRef,
          options: GenerateThreadTitleOptions,
        ) => Promise<string | null | undefined>)
      | undefined;
    let deferredThreadTitle:
      | {
          resolve: (title: string | null) => void;
          reject: (error: Error) => void;
        }
      | undefined;
    const orchestrationRuntimeBridge = createStoreBackedOrchestrationRuntimeBridge();
    const scheduledTaskRuntimeBridge = createStoreBackedScheduledTaskRuntimeBridge();
    const checkpoints = new TurnCheckpointStore(configuredUserDataDir);
    const extensionViews: DesktopExtensionViewOwner = new DesktopExtensionViewOwner({
      frameDocument: extensionFrameDocument,
      hostAssets: {
        "frame-bridge.js": {
          body: await readFile(
            createRequire(__filename).resolve("@jarvis/extension-ui/frame-bridge"),
            "utf8",
          ),
          contentType: "text/javascript; charset=utf-8",
        },
      },
      onHostAction: (context) =>
        performExtensionViewHostAction(
          {
            store,
            windows: windowOwner,
            views: extensionViews,
            openExternal: openExternalLink,
            saveComposerDraft: (window) => composerDraftFlusher.flush([window]),
          },
          context,
        ),
      onDiagnostic: (target, source, message) =>
        console.error("[extension-view]", target.sessionId, source, message),
    });
    extensionViewOwner = extensionViews;
    protocol.handle(DESKTOP_EXTENSION_SCHEME, (request) =>
      extensionViews.assetResponse(request.url),
    );
    // Reopen the previous OIDC session; the sign-in screen follows its state as it changes.
    authSession?.restore().catch((error: unknown) => console.error("[jarvis] OIDC restore", error));
    const credentialStore = providerCredentialStore();
    reviewerCredentialStore = credentialStore;
    await Promise.all([
      probeSandbox(),
      sandboxProxy
        .start()
        .then((port) => {
          // Packages that run a network program (git) send it through the same gateway.
          process.env.JARVIS_NETWORK_PROXY = `http://127.0.0.1:${port}`;
        })
        .catch((error: unknown) => console.error("[jarvis] sandbox proxy", error)),
    ]);
    const mcpSecrets = {
      ...(mcpSecretOptions() ?? {}),
      wrapStdio: wrapMcpStdio,
    };
    if (credentialStore) {
      // Keys typed into models.json (custom endpoints, the agency gateway) move to the store.
      await moveModelsJsonKeys(path.join(agentDirSetup.agentDir, "models.json"), credentialStore)
        .then((moved) => {
          if (moved.length > 0)
            console.info(`[jarvis] keys moved to the keyring: ${moved.join(", ")}`);
        })
        .catch((error: unknown) => console.error("[jarvis] models.json keys not moved", error));
    }
    const driverOptions: NonNullable<
      ConstructorParameters<typeof DesktopAppStore>[0]["driverOptions"]
    > = {
      onTurnCaptureBoundary: (boundary, signal) => checkpoints.recordBoundary(boundary, signal),
      // The store bounds each capture from when it starts; this only stops a stuck boundary,
      // including one waiting behind another run's capture in the same checkout.
      turnCaptureTimeoutMs: TURN_CAPTURE_BACKSTOP_MS,
      desktopExtensions: {
        onChanged: (runtime) => extensionViews.replaceRuntime(runtime),
        onInvalidated: ({ target, generation }) =>
          extensionViews.invalidateRuntime(target, generation),
      },
      openUrl: openMcpSignInUrl,
      ...(mcpSecrets ? { mcpSecrets } : {}),
      // Jarvis's own instructions (French answers by default), issue #10.
      appendSystemPrompt: () =>
        jarvisSystemInstructions(agencyConfig?.systemPrompt, vaultService.knownNames()),
      // Background compaction past 400k tokens by default, or the user's or agency's threshold.
      compactionThreshold: () =>
        parseCompactionThreshold(managedSettings.getString("context.compactionThreshold")),
      // Models the agency allows (issue #4); every model when the configuration lists none.
      isModelAllowed: modelAllowed,
      ...(credentialStore ? { credentialStore } : {}),
      // Secrets in tools (issue #14): always loaded, never listed, so masking cannot be turned off.
      hiddenExtensions: [
        // Objective mode (issue #84): the reviewer decides when the discussion may stop.
        {
          name: "jarvis-objective",
          factory: createObjectiveExtension({ t: mainT, review: askTeamReviewer }),
        },
        // The active assistant's sheets applied to the session (decision D25, issue #92).
        {
          name: "jarvis-assistants",
          factory: createAssistantsExtension({
            projects: projectAssistants,
            assistants: () => {
              assistantStore.reload();
              return assistantStore.list();
            },
            isModelAllowed: modelAllowed,
            t: mainT,
            displayName: assistantDisplayName,
            recognition: (assistantId) =>
              recognitionFor(
                assistantId,
                managedSettings.getString("assistants.recognition"),
                managedSettings.getList("assistants.recognitionByAssistant"),
              ),
            saveDraft: (raw) => assistantWorkshop.saveDraft(raw),
            notebook: (assistantId) => notebookService.promptSection(assistantId),
            runTeam: (ctx, plan, run) =>
              runTeam(plan, sessionRefFromExtensionContext(ctx), teamHost, {
                key: run.key,
                name: (id) => {
                  const assistant = assistantStore.get(id);
                  return assistant ? assistantDisplayName(assistant) : id;
                },
                titles: (index, name) =>
                  mainT("team.childTitle", { name, n: index + 1, total: plan.subtasks.length }),
                onProgress: run.onProgress,
                ...(run.signal ? { signal: run.signal } : {}),
              }),
            teamProgress: (state) => teamProgressText(state, mainT),
            teamResult: teamResultText,
            grantedFolders: () => sandboxConfig().writePaths,
            onNetworkRefused: (host, assistant) => refuseAssistantHost(host, assistant),
            limitBrowser: (allows) => agentBrowser.limitAgent(allows),
            onActive: (sessionId, assistantId) => {
              if (assistantId) activeAssistants.set(sessionId, assistantId);
              else activeAssistants.delete(sessionId);
            },
            onChanged: (sessionId, assistant) =>
              auditLog.record({
                type: "assistant-changed",
                sessionId,
                target: assistant ? `${assistant.id}@${assistant.version}` : "jarvis",
              }),
          }),
        },
        // Commands on the computer itself, each approved by the user (issue #79).
        {
          name: "jarvis-host-command",
          factory: createHostCommandExtension({
            enabled: () => managedSettings.getBoolean("sandbox.hostCommands"),
            extraEnv: () => proxyEnv(sandboxProxy.port || undefined),
          }),
        },
        // Tools the agency has not validated are withdrawn, then refused (issue #33).
        {
          name: "jarvis-tool-policy",
          factory: createToolPolicyExtension({
            allowed: () => agencyConfig?.tools?.allowed,
            refusal: (tool) => mainT("tools.notValidated", { tool }),
            audit: (sessionId, tool) =>
              auditLog.record({
                type: "approval",
                sessionId,
                tool,
                decision: "denied",
                decidedBy: "rule",
                reason: "tools.allowed",
              }),
          }),
        },
        // First: an action is approved before a secret is asked for (issue #53).
        { name: "jarvis-approvals", factory: approvalsExtension },
        { name: "jarvis-secrets", factory: secretsExtension },
        // Last: bash runs in the sandbox with the secrets already resolved (issue #55).
        { name: "jarvis-sandbox", factory: sandboxExtension },
        // The signed-in user's token and configured headers on agency calls (issue #18).
        {
          name: "jarvis-request-auth",
          factory: createRequestAuthExtension({
            rules: () => agencyConfig?.auth?.destinations ?? [],
            accessToken: () => authSession?.currentAccessToken(),
            user: () => currentUser(),
          }),
        },
      ],
      builtinExtensions: [
        {
          name: "jarvis-office",
          displayName: "Office suite",
          description: "Lets pi open, edit and convert Word, Excel and PowerPoint documents",
          factory: createOfficeExtension({
            convert: convertOfficeDocument,
            editor: {
              open: (path) => officeEditor.open(path),
              read: () => officeEditor.read(),
              run: (code) => officeEditor.run(code),
              export: (format) => officeEditor.export(format),
              reveal: () => broadcastToWindows(desktopIpc.officeEditorReveal, null),
            },
          }),
        },
        {
          name: "jarvis-ocr",
          displayName: "Text recognition (OCR)",
          description:
            "Lets pi read the text of images and scanned PDFs, and gives the text of images to models without vision",
          factory: createOcrExtension(ocrDriver),
        },
        {
          name: "jarvis-drawio",
          displayName: "Diagrams (draw.io)",
          description: "Lets pi open its draw.io diagrams in the editor and export them",
          factory: createDrawioExtension({
            open: (path) => drawioEditor.open(path),
            export: (format) => drawioEditor.export(format),
            reveal: () => broadcastToWindows(desktopIpc.drawioReveal, null),
          }),
        },
        {
          name: "jarvis-mail",
          displayName: "Mail and calendar",
          description:
            "Lets pi search and read emails, save drafts, and send or book after approval",
          factory: createMailExtension(mailService),
        },
        {
          name: "jarvis-browser",
          displayName: "Built-in browser",
          description: "Lets pi open, read and act on web pages in Jarvis's browser",
          factory: createBrowserExtension(agentBrowser),
        },
        {
          name: "jarvis-thread-orchestration",
          displayName: "Thread orchestration",
          description: "Lets pi start, read and message other Jarvis threads",
          factory: createOrchestrationRuntimeExtension(orchestrationRuntimeBridge),
        },
        {
          name: "jarvis-scheduled-tasks",
          displayName: "Scheduled tasks",
          description: "Lets pi create and update local Jarvis scheduled tasks",
          factory: createScheduledTaskRuntimeExtension(scheduledTaskRuntimeBridge, (ctx) => {
            try {
              return sessionRefFromExtensionContext(ctx).workspaceId;
            } catch {
              return undefined;
            }
          }),
        },
        {
          name: "jarvis-watches",
          displayName: "Watches",
          description: "Lets pi follow a long job on its own and react to events",
          factory: createWatchesExtension({
            service: requireWatches,
            threadRef: sessionRefFromExtensionContext,
            approvedRepair: (toolCallId) => watchRepairs.take(toolCallId),
          }),
        },
      ],
    };
    store = new DesktopAppStore({
      remoteToolBridge: {
        definitions: [
          ...createOrchestrationRuntimeTools(orchestrationRuntimeBridge),
          ...createScheduledTaskRuntimeTools(scheduledTaskRuntimeBridge, () => undefined),
        ].map(({ name, label, description, parameters }) => ({
          name,
          label,
          description,
          parameters: parameters as unknown,
        })),
        execute: async ({ sessionRef, toolName, toolCallId, params }) => {
          const tools = [
            ...createOrchestrationRuntimeTools(orchestrationRuntimeBridge),
            ...createScheduledTaskRuntimeTools(
              scheduledTaskRuntimeBridge,
              () => sessionRef.workspaceId,
            ),
          ];
          const tool = tools.find((entry) => entry.name === toolName);
          if (!tool) throw new Error(`Unsupported remote desktop tool: ${toolName}`);
          return tool.execute(
            toolCallId,
            params,
            undefined,
            undefined,
            createDesktopToolContext(sessionRef),
          );
        },
      },
      userDataDir: configuredUserDataDir,
      initialWorkspacePaths: resolveInitialWorkspacePaths(),
      getWindow: () => mainWindow,
      shouldKeepSessionDialogs: (sessionRef) =>
        windowOwner?.isSessionVisibleInAnotherWindow(sessionRef) ?? false,
      driverOptions,
      generateThreadTitleOverride: async (workspace, options) =>
        generateThreadTitleOverride?.(workspace, options),
    });
    protocol.handle(TOOL_IMAGE_SCHEME, (request) => store.transcriptImageResponse(request.url));
    windowOwner = new WindowOwner(store, {
      onActiveWindowChanged: (window) => {
        mainWindow = window;
        notificationManager?.trackWindow(window);
        notificationPermissionService?.trackWindow(window);
      },
    });
    await store.initialize();
    themeManager.setMode(store.snapshot().themeMode);
    integratedTerminalShell = (await store.getState()).integratedTerminalShell;
    nativeTheme.on("updated", refreshWindowBackgrounds);
    let paintedWindowBackground = currentWindowBackground();
    stopPruningTerminals = store.subscribe((state) => {
      integratedTerminalShell = state.integratedTerminalShell;
      const windowBackground = windowBackgroundFor(
        state.themePresetId,
        themeManager.getResolvedTheme(),
        state.appearance.settings,
      );
      if (windowBackground !== paintedWindowBackground) {
        paintedWindowBackground = windowBackground;
        refreshWindowBackgrounds();
      }
      const workspacePaths = state.workspaces.map((workspace) => workspace.path);
      const workspacePathSignature = workspacePaths.join("\0");
      if (workspacePathSignature !== retainedTerminalWorkspacePathSignature) {
        retainedTerminalWorkspacePathSignature = workspacePathSignature;
        terminalService?.retainWorkspacePaths(workspacePaths);
      }
    });
    installApplicationMenu();
    if (process.env.PI_APP_TEST_MODE) {
      Object.assign(globalThis, {
        __PI_APP_TEST_HOOKS: {
          emitSessionEvent: (event: SessionDriverEvent) => store.emitTestSessionEvent(event),
          handleWindowActivation: () => {
            if (mainWindow) {
              windowOwner.activate(mainWindow);
            }
          },
          promptForText: (message: string, placeholder?: string, allowEmpty?: boolean) =>
            promptForText(mainWindow, message, placeholder ?? "", allowEmpty ?? false),
          runOrchestrationRuntimeTool: (input: OrchestrationRuntimeToolTestInput) =>
            runOrchestrationRuntimeToolForTest(orchestrationRuntimeBridge, input),
          runScheduledTaskRuntimeTool: (input: ScheduledTaskRuntimeToolTestInput) =>
            runScheduledTaskRuntimeToolForTest(scheduledTaskRuntimeBridge, input),
          fireDueScheduledTasks: (nowIso?: string) =>
            store.fireDueScheduledTasks(nowIso ? new Date(nowIso) : undefined),
          setDeferredThreadTitleMode: () => {
            generateThreadTitleOverride = () =>
              new Promise<string | null>((resolve, reject) => {
                deferredThreadTitle = { resolve, reject };
              });
          },
          hasDeferredThreadTitle: () => Boolean(deferredThreadTitle),
          resolveDeferredThreadTitle: (title: string) => {
            if (!deferredThreadTitle) {
              throw new Error("Deferred thread-title request is unavailable");
            }
            const pending = deferredThreadTitle;
            deferredThreadTitle = undefined;
            pending.resolve(title);
          },
          rejectDeferredThreadTitle: () => {
            if (!deferredThreadTitle) {
              throw new Error("Deferred thread-title request is unavailable");
            }
            const pending = deferredThreadTitle;
            deferredThreadTitle = undefined;
            pending.reject(new Error("Deferred thread-title rejected by test"));
          },
        },
      });
    }
    notificationPermissionService = new NotificationPermissionService(() => mainWindow);
    notificationPermissionService.subscribe((status) => {
      for (const window of windowOwner.allWindows()) {
        if (canPublishToWindow(window)) {
          window.webContents.send(desktopIpc.notificationPermissionStatusChanged, status);
        }
      }
    });
    // Turn log (issue #52): starts, ends and failures of the agent's turns, never their content.
    const turnLog = new TurnLog(path.join(configuredUserDataDir, "logs", "turns.log"));
    store.subscribeToSessionEvents((event) => {
      turnLog.record(event);
      auditSessionEvent(event);
    });
    auditLog.start();
    notificationManager = new NotificationManager(
      store,
      () => mainWindow,
      notificationPermissionService,
      async (sessionRef) => {
        const window = windowOwner.foreground();
        await runWindowScopedForWindow(window, () => store.selectSession(sessionRef), {
          forceActiveWindow: true,
        });
      },
    );
    stopNotifications = notificationManager.start();
    // Sub-agents (issue #88): a finished child's report goes to its parent, which never waits.
    const subagentReporter = new SubagentReporter(
      path.join(configuredUserDataDir, "subagent-reports.json"),
      {
        children: () => store.subagentChildren(),
        lastReply: (ref) => store.missionLastReply(ref),
        deliver: (parent, text) => store.sendMissionMessage(parent, text),
      },
    );
    store.subscribe(() => void subagentReporter.tick().catch(console.error));
    // Missions (A4, issue #95): while Jarvis is open; runs are ordinary background threads.
    const missionStore = store;
    missionService = new MissionService(path.join(configuredUserDataDir, "missions.json"), {
      startThread: (workspaceId, title, text) =>
        missionStore.startMissionThread(workspaceId, title, text),
      sendToThread: (ref, text) => missionStore.sendMissionMessage(ref, text),
      threadStatus: (ref) => missionStore.missionThreadStatus(ref),
      lastReply: (ref) => missionStore.missionLastReply(ref),
      threadUsage: async (ref) => {
        const turns = await missionStore.getTurnStats(ref);
        return {
          costUsd: turns.reduce((sum, turn) => sum + turn.costUsd, 0),
          tokens: turns.reduce((sum, turn) => sum + turn.tokens.input + turn.tokens.output, 0),
        };
      },
      hasAssistant: (id) => assistantStore.list().some((assistant) => assistant.id === id),
      runAction: runMissionAction,
      pollMcp: pollMissionMcp,
      recordRun: (mission, run) =>
        auditLog.record({
          type: "mission-run",
          step: run.status === "running" ? "started" : "finished",
          workspace: mission.workspaceId,
          target: `${mission.title} (${run.cause})`,
          ...(run.sessionId ? { sessionId: run.sessionId } : {}),
          ...(run.status === "running" ? {} : { success: run.status === "done" }),
          ...(run.error ? { detail: run.error } : {}),
        }),
    });
    missionService.onReaction((mission, run) => {
      notebookService.reflect(mission, run).catch((error: unknown) => {
        console.error("[notebook] reflection failed", error);
      });
    });
    notebookService.onChange(() => {
      for (const window of windowOwner.allWindows()) {
        if (canPublishToWindow(window)) window.webContents.send(desktopIpc.notebookChanged);
      }
    });
    missionService.onChange(() => {
      for (const window of windowOwner.allWindows()) {
        if (canPublishToWindow(window)) window.webContents.send(desktopIpc.missionsChanged);
      }
    });
    // Watches: the agent follows its own long jobs, while Jarvis is open.
    watchService = new WatchService(
      path.join(configuredUserDataDir, "watches.json"),
      {
        sendToThread: (ref, text) => missionStore.sendMissionMessage(ref, text),
        threadStatus: (ref) => missionStore.missionThreadStatus(ref),
        onEvent: (event, watch, detail) =>
          auditLog.record({
            type: `watch-${event}`,
            sessionId: watch.sessionId,
            target: watch.id,
            // Only why it ended: titles and paths are content.
            ...(event === "ended" ? { reason: detail } : {}),
          }),
      },
      undefined,
      watchRepairs,
    );
    watchService.onChange(() => {
      for (const window of windowOwner.allWindows()) {
        if (canPublishToWindow(window)) window.webContents.send(desktopIpc.watchesChanged);
      }
    });
    void watchService.start().catch((error: unknown) => {
      console.error("[watches] start failed", error);
    });
    void notebookService.start().catch((error: unknown) => {
      console.error("[notebook] start failed", error);
    });
    const missionsStarted = missionService.start().catch((error: unknown) => {
      console.error("[missions] start failed", error);
    });
    if (launchMode === "run-due") {
      // A one-shot run neither checks for updates nor asks anything.
    } else if (!isDev && (process.platform !== "win32" || !app.isPackaged)) {
      if (agencyConfig?.updates?.autoCheck !== false) stopUpdateChecker = appUpdates.start();
    } else if (!isDev) {
      stopUpdateChecker = initUpdateChecker({
        // Without permission for the update source, no attempt is made (no silent call).
        shouldRun: () =>
          networkGateway.decide({ host: "api.github.com", port: 443, addresses: [] }).allowed,
        guard: (url) => networkGateway.checkUrl(url),
      });
    }

    registerDesktopIpc({
      windows: windowOwner,
      owners: {
        state: store,
        workbench: store,
        extensionViews,
        review: new ReviewOwner({
          checkpoints,
          userDataDir: app.getPath("userData"),
          resolveCheckoutPath: (checkoutId) => store.getWorkspacePath(checkoutId),
          validateTask: (target) =>
            store
              .snapshot()
              .workspaces.some(
                (workspace) =>
                  workspace.id === target.workspaceId &&
                  workspace.sessions.some((session) => session.id === target.sessionId),
              ),
        }),
        workspace: store,
        conversation: store,
        orchestration: store,
        scheduledTasks: store,
        settings: store,
        composerDraftFlush: composerDraftFlusher,
      },
      capabilities: {
        networkActivity: () => networkGateway.recentActivity(),
        sshNetworkCheck: async (alias) => {
          const hop = sshFirstHop(await sshEffectiveOptions(alias));
          if (!hop.host) throw new Error(mainT("sshConfig.noHost", { alias }));
          const decision = await networkGateway.checkHost("ssh", hop.host, hop.port);
          // An unknown name fails in ssh too, with its own clearer message.
          if (!decision.allowed && decision.resolved)
            throw new Error(
              mainT("sshConfig.blocked", { host: hop.host, reason: decision.reason }),
            );
        },
        currentUser,
        auth: authCapability,
        managedSettings,
        packages: createPackageCapabilities({
          store: packageStore,
          workspaces: () =>
            (store?.snapshot().workspaces ?? []).filter(({ path }) => path.startsWith("/")),
          setActive: (workspaceId, path, scope, active) =>
            store.setPackageActive(workspaceId, path, scope, active),
          chooseTitle: (kind) =>
            mainT(kind === "folder" ? "packages.chooseFolder" : "packages.chooseArchive"),
          suggested: () => agencyConfig?.tools?.suggested ?? [],
          mcpCatalog: new McpCatalog({
            catalog: () => agencyConfig?.mcpServers ?? [],
            installedNames: async () => {
              const first = (await store.getState()).workspaces[0];
              if (!first) return [];
              return (await store.listMcpServers(first.id)).servers
                .filter((server) => server.scope === "global")
                .map((server) => server.name);
            },
            hasSecret: async (name) => (await vaultService.opened())?.has(name) ?? false,
            storeSecret: async (name, value) => {
              await vaultService.set(name, value);
            },
            bindSecret: (binding) => {
              const cipher = keyringCipher();
              if (!cipher) throw new Error(mainT("mcpCatalog.noKeyring"));
              mcpSecretBindings(cipher).add(binding);
            },
            addServer: async (server) => {
              const first = (await store.getState()).workspaces[0];
              if (!first) throw new Error(mainT("mcpCatalog.noWorkspace"));
              const next = await store.addMcpServer(first.id, server);
              if (next.lastError) throw new Error(next.lastError);
            },
            removeServer: async (name) => {
              const first = (await store.getState()).workspaces[0];
              if (!first) throw new Error(mainT("mcpCatalog.noWorkspace"));
              const next = await store.removeMcpServer(first.id, name);
              if (next.lastError) throw new Error(next.lastError);
            },
          }),
        }),
        vault: vaultService,
        appConfig: appConfigCapability,
        // Without an agency configuration (development builds), every tool stays available.
        runProposedCommand: async (window, workspaceId, rawCommand) => {
          const command = validateCommand(rawCommand);
          auditLog.assertWritable();
          const state = await store.getState();
          const workspace = state.workspaces.find((entry) => entry.id === workspaceId);
          if (!workspace) throw new Error("Dossier inconnu.");
          if (process.env.JARVIS_RUN_COMMAND_TEST_CONFIRM !== "1" || app.isPackaged) {
            const { response } = await dialog.showMessageBox(window, {
              type: "question",
              title: "Jarvis",
              message: mainT("runCommand.message"),
              detail: mainT("runCommand.detail", { cwd: workspace.path, command }),
              buttons: [mainT("runCommand.cancel"), mainT("runCommand.run")],
              defaultId: 0,
              cancelId: 0,
              noLink: true,
            });
            if (response !== 1) {
              auditLog.record({
                type: "command-run",
                workspace: workspaceId,
                target: toolTarget("bash", { command }),
                decision: "denied",
                decidedBy: "user",
              });
              return { status: "declined" };
            }
          }
          auditLog.record({
            type: "command-run",
            step: "started",
            workspace: workspaceId,
            target: toolTarget("bash", { command }),
            decision: "allowed",
            decidedBy: "user",
            args: { command },
          });
          const vault = await vaultService.opened().catch(() => undefined);
          const run = await runCommand({
            command,
            cwd: workspace.path,
            timeoutMs: 120_000,
            redact: (text) => (vault ? vault.redact(text) : text),
            wrap: (argv) => sandboxWrap(argv, [workspace.path]),
          });
          auditLog.record({
            type: "command-run",
            step: "finished",
            workspace: workspaceId,
            target: toolTarget("bash", { command }),
            success: run.exitCode === 0,
            detail: `exit ${run.exitCode ?? "?"}`,
          });
          return { status: "ran", ...run };
        },
        sideConversations: new SideConversations(
          (systemPrompt) =>
            createSideConversation({
              agentDir: agentDirSetup.agentDir,
              // No tools: the folder is never read; a private, empty working directory.
              cwd: sideConversationDir(),
              systemPrompt,
              ...(credentialStore ? { credentialStore } : {}),
            }),
          () => jarvisSystemInstructions(agencyConfig?.systemPrompt),
        ),
        appFeatures: () => ({
          developerMode: agencyConfig?.features.developerMode ?? true,
          ...(agencyConfig?.tools?.allowed ? { toolsAllowed: agencyConfig.tools.allowed } : {}),
          ...(agencyConfig?.tools?.suggested.length || agencyConfig?.mcpServers?.length
            ? { toolsSuggested: true }
            : {}),
        }),
        // The office row follows the suite Jarvis will use, the user's choice included (#30).
        desktopTools: async () => {
          const [tools, suite] = await Promise.all([detectDesktopTools(), officeSuite()]);
          return tools.map((tool) =>
            tool.id === "office"
              ? suite
                ? { id: "office", state: "available", program: suite.program }
                : { id: "office", state: "missing" }
              : tool,
          );
        },
        chooseSandboxFolder: async (window) => {
          const result = await dialog.showOpenDialog(window, {
            title: mainT("sandbox.chooseFolder"),
            properties: ["openDirectory"],
          });
          const chosen = result.canceled ? undefined : result.filePaths[0];
          if (!chosen) return null;
          if (exposesPrivateFolder(chosen, { userData: configuredUserDataDir })) {
            throw new Error(mainT("sandbox.privateFolder", { path: chosen }));
          }
          return chosen;
        },
        dictation: dictationService,
        speech: speechService,
        mail: mailService,
        backgroundTasks,
        chooseOfficeProgram: async (window) => {
          const result = await dialog.showOpenDialog(window, {
            title: mainT("office.choose"),
            properties: ["openFile"],
          });
          const chosen = result.canceled ? undefined : result.filePaths[0];
          if (!chosen) return null;
          if (!(await findOfficeSuite({ configured: chosen }))) {
            throw new Error(mainT("office.notExecutable", { path: chosen }));
          }
          return chosen;
        },
        drawio: {
          state: () => drawioEditor.state(),
          export: (format) => drawioEditor.export(format),
          setBounds: (window, bounds) => drawioEditor.setBounds(window, bounds),
        },
        officeEditor: {
          state: () => officeEditor.state(),
          export: (format) => officeEditor.export(format),
          openChosen: async (window) => {
            const result = await dialog.showOpenDialog(window, {
              title: mainT("officeEditor.choose"),
              properties: ["openFile"],
              filters: [{ name: mainT("officeEditor.documents"), extensions: OFFICE_EXTENSIONS }],
            });
            const chosen = result.canceled ? undefined : result.filePaths[0];
            return chosen ? officeEditor.open(chosen) : null;
          },
          setBounds: (window, bounds) => officeEditor.setBounds(window, bounds),
        },
        sessionContext: {
          redact: (details) => redactDeep(details, (text) => vaultService.redact(text)),
          save: async (window, json) => {
            const result = await dialog.showSaveDialog(window, {
              title: mainT("context.export"),
              defaultPath: path.join(app.getPath("documents"), "jarvis-context.json"),
              filters: [{ name: "JSON", extensions: ["json"] }],
            });
            if (result.canceled || !result.filePath) return null;
            await writeFile(result.filePath, json, { mode: 0o600 });
            return result.filePath;
          },
        },
        browser: {
          state: () => agentBrowser.state(),
          open: (url) => agentBrowser.open(url, "user"),
          navigate: (action) => agentBrowser.navigate(action),
          setBounds: (window, bounds) => agentBrowser.setBounds(window, bounds),
          connections: () => browserConnections.list(),
          profiles: () => browserConnections.profiles(),
          profileSites: (profileId) => browserConnections.profileSites(profileId),
          import: (profileId, domains) => browserConnections.import(profileId, domains),
          revoke: (domain) => browserConnections.revoke(domain),
        },
        sandboxStatus: () =>
          sandboxStatus(sandboxConfig().mode, sandboxLauncher ? sandboxProbe : undefined),
        assistants: (sessionId) => {
          assistantStore.reload();
          const activeId = sessionId ? activeAssistants.get(sessionId) : undefined;
          return {
            assistants: assistantStore.list().map(summarizeAssistant),
            ...(activeId ? { activeId } : {}),
            errors: assistantStore.loadErrors(),
          };
        },
        missions: {
          state: () => requireMissions().state(),
          save: async (window, id, raw) => {
            const input = parseMissionInput(raw, (value) => assertScheduledTaskSchedule(value));
            const { workspaces } = await store.getState();
            const workspace = workspaces.find((entry) => entry.id === input.workspaceId);
            if (!workspace) throw new MissionError("unknown folder");
            assertMissionCommand(input, workspace.path);
            const previous = id
              ? requireMissions()
                  .state()
                  .missions.find((mission) => mission.id === id)
              : undefined;
            if (id && !previous) throw new MissionError("unknown mission");
            const pins =
              input.action?.kind === "command"
                ? await pinCommandScripts(input.action.command, workspace.path)
                : undefined;
            const scriptsChanged = pins !== undefined && !samePins(previous?.pins, pins);
            if (missionNeedsApproval(previous, input) || scriptsChanged) {
              auditLog.assertWritable();
              const approved = await approveMission(window, input, workspace.path);
              auditLog.record({
                type: "mission-approved",
                workspace: input.workspaceId,
                target: input.title,
                decision: approved ? "allowed" : "denied",
                decidedBy: "user",
                detail: input.action?.kind ?? "prompt",
              });
              if (!approved) throw new MissionError(mainT("missions.approve.declined"));
            }
            return id
              ? requireMissions().update(id, input, pins)
              : requireMissions().create(input, pins);
          },
          setStatus: (id, status) => requireMissions().setStatus(id, status),
          remove: (id) => requireMissions().remove(id),
          run: (id) => requireMissions().runNow(id),
          react: (reaction) => requireMissions().react(reaction),
          chooseFolder: async (window) => {
            const result = await dialog.showOpenDialog(window, {
              title: mainT("missions.folder.title"),
              properties: ["openDirectory"],
            });
            return result.canceled ? null : (result.filePaths[0] ?? null);
          },
        },
        watches: {
          list: () => requireWatches().list(),
          stop: (id) => requireWatches().stopByUser(id),
        },
        notebooks: {
          state: () => notebookService.state(),
          update: (update) => notebookService.update(update),
          add: async (assistantId, text) => {
            if (!assistantStore.list().some((assistant) => assistant.id === assistantId)) {
              throw new Error("Unknown assistant.");
            }
            return notebookService.add(assistantId, text);
          },
          merge: (assistantId) => notebookService.merge(assistantId),
        },
        assistantWorkshop: {
          state: () => assistantWorkshop.state(),
          history: (id) => assistantWorkshop.history(id),
          version: (id, version) => assistantWorkshop.version(id, version),
          save: (definition) => {
            const saved = assistantWorkshop.save(definition);
            auditLog.record({
              type: "assistant-saved",
              target: `${saved.id}@${saved.version}`,
            });
            return saved;
          },
          remove: (id) => assistantWorkshop.remove(id),
          discardDraft: (id) => assistantWorkshop.discardDraft(id),
          restore: (id, version) => assistantWorkshop.restore(id, version),
          exportPackage: async (window, id) => {
            const result = await dialog.showSaveDialog(window, {
              title: mainT("assistants.export.title"),
              defaultPath: path.join(app.getPath("documents"), `jarvis-assistant-${id}.tgz`),
              filters: [{ name: mainT("assistants.export.filter"), extensions: ["tgz"] }],
            });
            if (result.canceled || !result.filePath) return null;
            await assistantWorkshop.exportPackage(id, result.filePath);
            return result.filePath;
          },
          importFile: async (window) => {
            const result = await dialog.showOpenDialog(window, {
              title: mainT("assistants.import.title"),
              properties: ["openFile"],
              filters: [{ name: mainT("assistants.import.filter"), extensions: ["json", "tgz"] }],
            });
            const chosen = result.canceled ? undefined : result.filePaths[0];
            if (!chosen) return [];
            const imported = await assistantWorkshop.importFile(chosen);
            for (const assistant of imported) {
              auditLog.record({
                type: "assistant-saved",
                target: `${assistant.id}@${assistant.version}`,
              });
            }
            return imported;
          },
          trial: (definition, request) => runAssistantTrial(definition, request),
        },
        usageReport: () => buildUsageReport(path.join(agentDirSetup.agentDir, "sessions")),
        aboutInfo: () => ({
          version: app.getVersion(),
          electron: process.versions.electron,
          chrome: process.versions.chrome,
          node: process.versions.node,
          pi: PI_VERSION,
          license: "MIT",
        }),
        appUpdate: {
          state: () => appUpdates.getState(),
          check: () => appUpdates.check(),
          install: () => appUpdates.install(),
        },
        audit: {
          state: () => ({
            enabled: auditLog.enabled,
            ...(auditLog.enabled
              ? {
                  config: auditLog.config,
                  integrity: auditLog.verify(),
                  writeFailed: auditLog.writeFailed,
                }
              : {}),
          }),
          query: (query) => auditLog.query(query),
          export: async (window, query, format) => {
            const { canceled, filePath } = await dialog.showSaveDialog(window, {
              title: mainT("audit.export.title"),
              defaultPath: `jarvis-audit-${new Date().toISOString().slice(0, 10)}.${format}`,
            });
            if (canceled || !filePath) return false;
            await writeFile(filePath, auditLog.export(query, format), { mode: 0o600 });
            return true;
          },
        },
        approvals: {
          state: (sessionId) => approvalModes.state(sessionId),
          set: (sessionId, mode) => {
            const before = approvalModes.get(sessionId);
            const state = approvalModes.set(sessionId, mode);
            auditLog.record({
              type: "setting-changed",
              sessionId,
              target: "approval.mode",
              decidedBy: "user",
              detail: `${before} → ${state.mode}`,
            });
            return state;
          },
        },
        takeReleaseNotice: () =>
          takeReleaseNotice(
            path.join(configuredUserDataDir, "last-version.json"),
            app.getVersion(),
          ),
        setUiLocale: (locale) => {
          if (setMainLocale(locale)) installApplicationMenu();
        },
        ping: () =>
          devReloadMarkersEnabled
            ? `Jarvis desktop ready:${MAIN_DEV_RELOAD_MARKER}`
            : "Jarvis desktop ready",
        theme: themeManager,
        editors: editorService,
        openExternal: openExternalLink,
        shortcutsChanged: () => installApplicationMenu(),
        pickWorkspace: (window) => pickWorkspaceViaDialog(window),
        createLoginCallbacks: (window) => createRuntimeLoginCallbacks(window),
        probeCustomProviderModels,
        providerBudgets,
        notificationPermission: () => notificationPermissionService,
        terminal: getTerminalService,
        optionalTerminal: () => terminalService,
        setTerminalFocused: (webContentsId, focused) => {
          if (focused) {
            terminalFocusedWebContentsIds.add(webContentsId);
          } else {
            terminalFocusedWebContentsIds.delete(webContentsId);
          }
        },
        setShortcutCapture: (webContentsId, active) => {
          if (active) shortcutCaptureWebContentsIds.add(webContentsId);
          else shortcutCaptureWebContentsIds.delete(webContentsId);
        },
        setSidePanelFocused: (webContentsId, focused) => {
          if (focused) {
            sidePanelFocusedWebContentsIds.add(webContentsId);
          } else {
            sidePanelFocusedWebContentsIds.delete(webContentsId);
          }
        },
        setTransparency: (enabled) => {
          if (process.platform !== "darwin") {
            return;
          }
          for (const window of windowOwner.allWindows()) {
            if (!window.isDestroyed()) {
              window.setVibrancy(enabled ? "under-window" : null);
            }
          }
        },
        pickComposerAttachments: async (window, existing = []) => {
          const parent = resolveDialogWindow(window);
          const result = parent
            ? await dialog.showOpenDialog(parent, {
                properties: ["openFile", "multiSelections"],
                title: mainT("dialog.attachFiles.title"),
              })
            : await dialog.showOpenDialog({
                properties: ["openFile", "multiSelections"],
                title: mainT("dialog.attachFiles.title"),
              });
          if (result.canceled || result.filePaths.length === 0) {
            return undefined;
          }
          return readComposerAttachmentsFromPaths(result.filePaths, existing);
        },
        validateComposerAttachments: (attachments) =>
          attachments.flatMap(validateComposerAttachmentPayload),
        listWorkspaceFiles,
        readWorkspaceFile,
        revealWorkspaceFile: async (workspacePath, filePath) => {
          const resolved = await resolveExistingWorkspacePath(workspacePath, filePath);
          shell.showItemInFolder(resolved);
        },
        getChangedFiles,
        getFileDiff,
        stageFile,
        relaunchApplication: requestApplicationRelaunch,
        openSessionInNewWindow: (target) => {
          openDetachedWindow(target);
        },
      },
    });

    const firstWindow = launchMode === "window" ? createAppWindow() : undefined;
    // The first call waits for the window, so the user sees its network notice (issue #100).
    if (initClient && firstWindow) {
      firstWindow.webContents.once("did-finish-load", () => scheduleInitRefresh(1_000));
    } else if (initClient && launchMode !== "run-due") {
      scheduleInitRefresh(0);
    }
    if (launchMode !== "run-due") backgroundTasks.sync().catch(console.error);
    if (launchMode === "run-due" && initDenial) {
      // Refused by the agency (403): nothing runs on this user's behalf.
      app.quit();
    } else if (launchMode === "run-due") {
      const runningStore = store;
      const missions = missionService;
      runDueThenQuit({
        initialize: () => runningStore.initialize(),
        fire: async () => {
          await runningStore.fireDueScheduledTasks();
          await missionsStarted;
        },
        busy: async () => {
          const state = await runningStore.getState();
          return (
            state.workspaces.some((workspace) =>
              workspace.sessions.some((session) => session.status === "running"),
            ) || missions.state().runs.some((run) => run.status === "running")
          );
        },
      }).catch(console.error);
    }
    void store
      .initialize()
      .then(() => (launchMode === "window" ? restoreDetachedWindows() : undefined))
      .catch((error: unknown) => {
        console.error("[main] restoring detached windows failed", error);
      });
    void notificationPermissionService.getCurrentStatus().catch((error: unknown) => {
      console.error("[main] getCurrentStatus failed", error);
    });

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createAppWindow();
        if (notificationPermissionService) {
          void notificationPermissionService.getCurrentStatus().catch((error: unknown) => {
            console.error("[main] getCurrentStatus failed", error);
          });
        }
      }
    });
  })
  .catch((error: unknown) => {
    console.error("[main] Application startup failed", error);
    app.exit(1);
  });

app.on("window-all-closed", () => {
  // macOS normally keeps the app alive after its final window closes. The
  // Electron harness closes windows to end each isolated run, so let explicit
  // test-mode launches quit instead of leaving their process behind forever.
  if (process.platform !== "darwin" || appTestMode !== undefined) {
    stopNotifications?.();
    stopNotifications = undefined;
    notificationManager = undefined;
    notificationPermissionService?.dispose();
    notificationPermissionService = undefined;
    stopUpdateChecker?.();
    stopUpdateChecker = undefined;
    stopPruningTerminals?.();
    stopPruningTerminals = undefined;
    terminalService?.dispose();
    terminalService = undefined;
    app.quit();
  }
});

let auditStopped = false;
app.on("before-quit", (event) => {
  missionService?.stop();
  watchService?.stop();
  if (!auditStopped) {
    auditStopped = true;
    auditLog.stop();
  }
  stopNotifications?.();
  stopNotifications = undefined;
  notificationManager = undefined;
  notificationPermissionService?.dispose();
  notificationPermissionService = undefined;
  stopUpdateChecker?.();
  stopUpdateChecker = undefined;
  stopPruningTerminals?.();
  stopPruningTerminals = undefined;
  terminalService?.dispose();
  terminalService = undefined;
  if (quitFlush === "done" || !store) {
    return;
  }

  event.preventDefault();
  // A second quit request during the flush waits for the one already running.
  if (quitFlush === "flushing") return;
  quitFlush = "flushing";
  const quittingStore = store;
  // Renderers send their debounced drafts first so the store flush below includes them.
  const flush = composerDraftFlusher
    .flush(windowOwner.allWindows())
    .then(() =>
      Promise.all([
        quittingStore.flushPersistence(),
        extensionViewOwner?.dispose(),
        // The office suite's last edits (issue #81) reach the document's file.
        officeEditor.flush().catch(() => undefined),
      ]),
    )
    .catch((error: unknown) => {
      console.error("jarvis: persistence flush failed during quit:", error);
    });
  // Never let a hung flush block quit forever — quit after a bounded wait.
  const flushDeadline = new Promise<void>((resolve) => {
    setTimeout(() => {
      console.warn("jarvis: persistence flush timed out during quit; quitting anyway.");
      resolve();
    }, QUIT_FLUSH_TIMEOUT_MS);
  });
  void Promise.race([flush, flushDeadline])
    .finally(() => {
      quitFlush = "done";
      app.quit();
    })
    .catch((error: unknown) => {
      console.error("[main] Quit after persistence flush failed", error);
    });
});

function resolveInitialWorkspacePaths(): readonly string[] {
  const raw = process.env.PI_APP_INITIAL_WORKSPACES;
  if (raw !== undefined) {
    return raw
      .split(path.delimiter)
      .map((entry) => entry.trim())
      .filter(Boolean);
  }

  return [];
}

async function readComposerAttachmentsFromPaths(
  filePaths: readonly string[],
  existing: readonly ComposerAttachment[] = [],
): Promise<ComposerAttachment[]> {
  const planned = filePaths.map((filePath) => ({
    filePath,
    mimeType: mimeTypeForPath(filePath),
  }));
  const imageSizes = await Promise.all(
    planned
      .filter((entry) => entry.mimeType.startsWith("image/"))
      .map(async (entry) => (await stat(entry.filePath)).size),
  );
  assertComposerImageFileSizes(imageSizes, existing);
  return Promise.all(planned.map((entry) => readComposerAttachment(entry.filePath)));
}

async function readComposerAttachment(filePath: string): Promise<ComposerAttachment> {
  const mimeType = mimeTypeForPath(filePath);
  if (mimeType.startsWith("image/")) {
    return readComposerImageAttachment(filePath, mimeType);
  }

  const stats = await stat(filePath);
  return {
    id: randomUUID(),
    kind: "file",
    name: path.basename(filePath),
    mimeType,
    fsPath: filePath,
    ...(typeof stats.size === "number" ? { sizeBytes: stats.size } : {}),
  };
}

async function readComposerImageAttachment(
  filePath: string,
  mimeType: string,
): Promise<ComposerImageAttachment> {
  const stats = await stat(filePath);
  assertComposerImageBytes(stats.size);
  const buffer = await readFile(filePath);
  assertComposerImageBytes(buffer.length);
  const image = nativeImage.createFromBuffer(buffer);
  if (!image.isEmpty()) {
    const size = image.getSize();
    assertComposerImagePixels(size.width, size.height);
  }
  return {
    id: randomUUID(),
    kind: "image",
    name: path.basename(filePath),
    mimeType,
    data: buffer.toString("base64"),
  };
}

function mimeTypeForPath(filePath: string): string {
  const extension = path.extname(filePath).slice(1).toLowerCase();
  const supported = SUPPORTED_IMAGE_TYPES.find((type) => type.extension === extension);
  if (supported) {
    return supported.mimeType;
  }
  return "application/octet-stream";
}

function validateComposerAttachmentPayload(attachment: ComposerAttachment): ComposerAttachment[] {
  if (attachment.kind === "image") {
    if (
      typeof attachment.data !== "string" ||
      typeof attachment.mimeType !== "string" ||
      !SUPPORTED_IMAGE_MIME_TYPES.has(attachment.mimeType)
    ) {
      return [];
    }
    return [
      {
        ...attachment,
        kind: "image",
      },
    ];
  }

  if (
    attachment.kind !== "file" ||
    typeof attachment.fsPath !== "string" ||
    typeof attachment.mimeType !== "string" ||
    typeof attachment.name !== "string"
  ) {
    return [];
  }

  const normalized: ComposerFileAttachment = {
    ...attachment,
    kind: "file",
    fsPath: attachment.fsPath.trim(),
    name: attachment.name.trim() || path.basename(attachment.fsPath),
  };
  if (!normalized.fsPath) {
    return [];
  }
  return [normalized];
}

function createRuntimeLoginCallbacks(window?: BrowserWindow | null) {
  return {
    onAuth: async ({
      url,
      instructions,
    }: {
      readonly url: string;
      readonly instructions?: string;
    }) => {
      await shell.openExternal(url);
      if (instructions?.trim()) {
        await showLoginInstructions(window, instructions.trim());
      }
    },
    onPrompt: async ({
      message,
      placeholder,
      allowEmpty,
    }: {
      readonly message: string;
      readonly placeholder?: string;
      readonly allowEmpty?: boolean;
    }) => promptForText(window, message, placeholder, allowEmpty ?? false),
  };
}

async function showLoginInstructions(
  parentWindow: BrowserWindow | null | undefined,
  message: string,
): Promise<void> {
  const window = resolveDialogWindow(parentWindow);
  if (!window) {
    throw new Error("Main window is not available for login instructions.");
  }
  window.show();
  window.focus();
  await window.webContents.executeJavaScript(`window.alert(${JSON.stringify(message)})`, true);
}

// Electron does not implement window.prompt(), so provider-login text prompts
// are served by a small dedicated modal window instead.
async function promptForText(
  parentWindow: BrowserWindow | null | undefined,
  message: string,
  placeholder = "",
  allowEmpty = false,
): Promise<string> {
  const parent = resolveDialogWindow(parentWindow);
  if (!parent) {
    throw new Error("Main window is not available for login.");
  }
  parent.show();
  parent.focus();

  const modal = new BrowserWindow({
    parent,
    modal: true,
    show: false,
    width: 460,
    height: 220,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: process.platform !== "darwin",
    title: "Jarvis",
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });

  try {
    await modal.loadURL(promptDataUrl(message, placeholder));
    modal.show();
    modal.focus();

    const result = await new Promise<string | null>((resolve) => {
      let settled = false;
      const finish = (value: string | null) => {
        if (!settled) {
          settled = true;
          resolve(value);
        }
      };
      // Closing the window (title-bar close) counts as a cancel.
      modal.once("closed", () => finish(null));
      // The page wires its own buttons on load and exposes the outcome as a
      // promise; awaiting it here avoids any handler-attachment race.
      modal.webContents
        .executeJavaScript("window.__piPromptResult", true)
        .then((value) => finish(typeof value === "string" ? value : null))
        .catch(() => finish(null));
    });

    if (result === null) {
      throw new Error("Login cancelled.");
    }
    const trimmedResult = result.trim();
    if (!allowEmpty && trimmedResult.length === 0) {
      throw new Error("Login cancelled.");
    }
    return trimmedResult;
  } finally {
    if (!modal.isDestroyed()) {
      modal.destroy();
    }
  }
}

function promptDataUrl(message: string, placeholder: string): string {
  const html = `<!doctype html><html><head><meta charset="utf-8" />
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 18px 20px; font: 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    background: #f4f5f7; color: #1b1d22; display: flex; flex-direction: column; gap: 14px; height: 100vh; }
  @media (prefers-color-scheme: dark) { body { background: #23262d; color: #e7e9ee; } input { background: #171a1f; color: #e7e9ee; border-color: #3a3f4a; } }
  .msg { line-height: 1.4; white-space: pre-wrap; }
  input { width: 100%; padding: 8px 10px; font-size: 13px; border: 1px solid #c3c8d0; border-radius: 6px;
    background: #fff; color: inherit; }
  input:focus { outline: 2px solid #4a8cff; outline-offset: 0; border-color: #4a8cff; }
  .row { margin-top: auto; display: flex; justify-content: flex-end; gap: 8px; }
  button { padding: 6px 16px; font-size: 13px; border-radius: 6px; border: 1px solid transparent; cursor: pointer; }
  #pi-prompt-cancel { background: transparent; border-color: #b7bdc7; color: inherit; }
  #pi-prompt-ok { background: #2f6ae0; color: #fff; }
</style></head>
<body>
  <div class="msg">${escapeHtml(message)}</div>
  <input id="pi-prompt-input" type="text" placeholder="${escapeHtml(placeholder)}" autofocus />
  <div class="row">
    <button id="pi-prompt-cancel" type="button">Cancel</button>
    <button id="pi-prompt-ok" type="button">OK</button>
  </div>
  <script>
    (function () {
      var resolveResult;
      window.__piPromptResult = new Promise(function (resolve) { resolveResult = resolve; });
      function wire() {
        var input = document.getElementById('pi-prompt-input');
        var ok = document.getElementById('pi-prompt-ok');
        var cancel = document.getElementById('pi-prompt-cancel');
        if (!input || !ok || !cancel) { resolveResult(null); return; }
        ok.addEventListener('click', function () { resolveResult(input.value); });
        cancel.addEventListener('click', function () { resolveResult(null); });
        input.addEventListener('keydown', function (event) {
          if (event.key === 'Enter') { event.preventDefault(); resolveResult(input.value); }
          else if (event.key === 'Escape') { event.preventDefault(); resolveResult(null); }
        });
        input.focus();
        document.body.dataset.piReady = '1';
      }
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', wire);
      } else {
        wire();
      }
    })();
  </script>
</body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function probeCustomProviderModels(
  input: CustomProviderProbeInput,
): Promise<CustomProviderProbeResult> {
  const baseUrl = input.baseUrl?.trim();
  if (!baseUrl || !isValidHttpBaseUrl(baseUrl)) {
    return { ok: false, error: "Base URL must start with http:// or https://" };
  }
  const root = baseUrl.replace(/\/+$/, "");
  const target = `${root}${input.api === "anthropic-messages" && !root.endsWith("/v1") ? "/v1" : ""}/models`;
  const apiKey = input.apiKey?.trim();
  try {
    const response = await net.fetch(target, {
      method: "GET",
      headers:
        input.api === "anthropic-messages"
          ? { "anthropic-version": "2023-06-01", ...(apiKey ? { "x-api-key": apiKey } : {}) }
          : apiKey
            ? { Authorization: `Bearer ${apiKey}` }
            : undefined,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return { ok: false, error: `${response.status} ${response.statusText} from ${target}` };
    }
    const payload = (await response.json()) as unknown;
    const data = (payload as { data?: unknown }).data;
    if (!Array.isArray(data)) {
      return { ok: false, error: `Response from ${target} is missing a "data" array` };
    }
    const details = await fetchLiteLlmModelInfo(root, authHeaders(input.api, apiKey));
    const models = data
      .map((entry) => {
        if (
          entry &&
          typeof entry === "object" &&
          typeof (entry as { id?: unknown }).id === "string"
        ) {
          return (entry as { id: string }).id;
        }
        return undefined;
      })
      .filter((id): id is string => Boolean(id && id.length > 0));
    return { ok: true, models, ...(Object.keys(details).length > 0 ? { details } : {}) };
  } catch (error) {
    return { ok: false, error: describeProbeError(error, target) };
  }
}

function authHeaders(
  api: CustomProviderProbeInput["api"],
  apiKey: string | undefined,
): Record<string, string> | undefined {
  return api === "anthropic-messages"
    ? { "anthropic-version": "2023-06-01", ...(apiKey ? { "x-api-key": apiKey } : {}) }
    : apiKey
      ? { Authorization: `Bearer ${apiKey}` }
      : undefined;
}

/**
 * Limits and prices a LiteLLM gateway publishes (issue #58). Any other server answers 404 or
 * something else: no details, the user types them. Through net.fetch, so the gateway sees it.
 */
async function fetchLiteLlmModelInfo(
  baseUrl: string,
  headers: Record<string, string> | undefined,
): Promise<Record<string, CustomProviderModelDetails>> {
  for (const url of liteLlmRoute(baseUrl, "/model/info")) {
    try {
      const response = await net.fetch(url, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) continue;
      const details = parseLiteLlmModelInfo(await response.json());
      if (Object.keys(details).length > 0) return details;
    } catch {
      // Not LiteLLM, or unreachable: no details.
    }
  }
  return {};
}

/** The custom endpoints' key budgets, when their gateway is LiteLLM (issue #58). */
async function providerBudgets(): Promise<readonly ProviderBudget[]> {
  const providers = await store.listCustomProviders();
  const budgets: ProviderBudget[] = [];
  for (const provider of providers) {
    const stored = await reviewerCredentialStore?.read(provider.providerId).catch(() => undefined);
    const apiKey =
      stored && stored.type === "api_key" ? stored.key : (provider.apiKey ?? undefined);
    if (!apiKey) continue;
    for (const url of liteLlmRoute(provider.baseUrl, "/key/info")) {
      try {
        const response = await net.fetch(url, {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) continue;
        const budget = parseLiteLlmKeyInfo(await response.json());
        if (budget) {
          budgets.push({ providerId: provider.providerId, ...budget });
          break;
        }
      } catch {
        // Not LiteLLM, or unreachable.
      }
    }
  }
  return budgets;
}

function describeProbeError(error: unknown, target: string): string {
  if (error instanceof Error && error.name === "TimeoutError") {
    return `Timed out after 5s contacting ${target}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

/**
 * `--daemon --run-due`: runs what is due, waits for it to finish, then quits, unless the user
 * opened a window meanwhile (issue #37).
 */
async function runDueThenQuit(steps: {
  readonly initialize: () => Promise<unknown>;
  readonly fire: () => Promise<unknown>;
  readonly busy: () => Promise<boolean>;
}): Promise<void> {
  try {
    await steps.initialize();
    await steps.fire();
    const finished = await waitUntilIdle({ busy: steps.busy });
    if (!finished) console.warn("[daemon] runs still under way after 30 minutes; quitting");
  } catch (error) {
    console.error("[daemon] run failed", error);
    process.exitCode = 1;
  }
  if (launchMode === "run-due") app.quit();
}
