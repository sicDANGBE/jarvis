import { useTranslation, type MessageKey, type Translate } from "../../i18n";
import { useMemo, useRef, type ReactNode } from "react";
import type {
  SessionTranscriptCustomMessage,
  SessionTranscriptMessage,
} from "@jarvis/session-driver";
import type {
  DisplayTimelineItem,
  TimelineActivity,
  TimelineToolCall,
  TimelineToolGroup,
  TimelineSummary,
  TimelineTurnMarker,
  TimelineWorkingIndicator,
} from "../../../contracts/timeline-types";
import type { ScheduledTaskOrigin } from "../../../contracts/scheduled-tasks";
import { parseCrossProjectMessage } from "../../../contracts/thread-message";
import { extensionToolRowLabel } from "../../../contracts/tool-labels";
import { useExtensionToolLabel } from "../extensions/extension-tool-labels";
import { useRunningLabel } from "./hooks/use-running-label";
import {
  AnnotationMarkers,
  type AnnotationMarker,
  type OpenAnnotation,
} from "./annotations/annotation-markers";
import { parseAnnotatedPrompt } from "./annotations/annotation-prompt";
import { SentAnnotations } from "./annotations/sent-annotations";
import { ExtensionCardItem, type RunExtensionAction } from "./extension-card";
import { ImageAttachmentThumb } from "./image-attachment-thumb";
import { MessageMarkdown } from "./message-markdown";
import { ReadAloudButton, useReadingAloud } from "../speech/read-aloud-button";
import { useSpeech } from "../speech/speech-player";
import { stringifyToolValue, toolOutputImages } from "./tool-output-images";
import { TurnChangesCard, type OpenTurnChange } from "./turn-changes-card";
import type { WorkspaceFileLine } from "./workspace-file-line";
import { InlineDiff, extractDiffFromOutput } from "../../ui/diff-inline";
import {
  ChevronRightIcon,
  CopyIcon,
  DiffIcon,
  FileIcon,
  ForkIcon,
  SparkIcon,
  TerminalIcon,
} from "../../ui/icons";
import { useActiveTheme } from "../../ui/active-theme";
import { extensionToLanguage } from "../../ui/syntax-highlight";

export function TimelineItem({
  item,
  expandedToolCallIds,
  onToggleToolCall,
  onViewFileInDiff,
  sourceMessageIndex,
  onForkFromMessage,
  onOpenTurnChange,
  scheduledOrigin,
  workspacePath,
  onOpenWorkspaceFileLine,
  onExtensionAction,
  annotationMarkers,
  onOpenAnnotation,
}: {
  readonly item: DisplayTimelineItem;
  readonly expandedToolCallIds?: ReadonlySet<string>;
  readonly onToggleToolCall?: (callId: string) => void;
  readonly onViewFileInDiff?: (path: string) => void;
  readonly sourceMessageIndex?: number;
  readonly onForkFromMessage?: (messageIndex: number, preview?: string) => void;
  readonly onOpenTurnChange?: OpenTurnChange;
  readonly scheduledOrigin?: ScheduledTaskOrigin;
  readonly workspacePath?: string;
  readonly onOpenWorkspaceFileLine?: (target: WorkspaceFileLine) => void;
  readonly onExtensionAction?: RunExtensionAction;
  readonly annotationMarkers?: readonly AnnotationMarker[];
  readonly onOpenAnnotation?: OpenAnnotation;
}) {
  switch (item.kind) {
    case "turn-marker":
      return <TimelineTurnMarkerItem item={item} />;
    case "working":
      return <TimelineWorkingItem item={item} />;
    case "turn-changes":
      return <TurnChangesCard turn={item.turn} onOpen={onOpenTurnChange} />;
    case "message":
      return (
        <TimelineMessage
          item={item}
          sourceMessageIndex={sourceMessageIndex}
          onForkFromMessage={onForkFromMessage}
          onOpenWorkspaceFileLine={onOpenWorkspaceFileLine}
          scheduledOrigin={scheduledOrigin}
          workspacePath={workspacePath}
          annotationMarkers={annotationMarkers}
          onOpenAnnotation={onOpenAnnotation}
        />
      );
    case "activity":
      return <TimelineActivityItem item={item} />;
    case "tool":
      return (
        <TimelineToolCallItem
          item={item}
          toggled={expandedToolCallIds?.has(item.callId) ?? false}
          onToggle={onToggleToolCall}
          onViewFileInDiff={onViewFileInDiff}
        />
      );
    case "tool-group":
      return (
        <TimelineToolGroupItem
          item={item}
          expandedToolCallIds={expandedToolCallIds}
          onToggle={onToggleToolCall}
          onViewFileInDiff={onViewFileInDiff}
        />
      );
    case "summary":
      return <TimelineSummaryItem item={item} />;
    case "custom":
      return <TimelineCustomMessage item={item} />;
    case "card":
      return <ExtensionCardItem card={item.card} onAction={onExtensionAction} />;
    default:
      return unhandledTimelineItem(item);
  }
}

function unhandledTimelineItem(item: never): null {
  console.warn("[timeline] unhandled item kind", item);
  return null;
}

/** An extension message, drawn like terminal pi: its customType labels the markdown. */
function TimelineCustomMessage({ item }: { readonly item: SessionTranscriptCustomMessage }) {
  return (
    <article className="timeline-item timeline-item--custom" data-testid="timeline-custom-message">
      <div className="timeline-item__custom-type">{item.customType}</div>
      <MessageMarkdown text={item.text} />
    </article>
  );
}

function TimelineMessage({
  item,
  sourceMessageIndex,
  onForkFromMessage,
  scheduledOrigin,
  workspacePath,
  onOpenWorkspaceFileLine,
  annotationMarkers,
  onOpenAnnotation,
}: {
  readonly item: SessionTranscriptMessage;
  readonly sourceMessageIndex?: number;
  readonly onForkFromMessage?: (messageIndex: number, preview?: string) => void;
  readonly scheduledOrigin?: ScheduledTaskOrigin;
  readonly workspacePath?: string;
  readonly onOpenWorkspaceFileLine?: (target: WorkspaceFileLine) => void;
  readonly annotationMarkers?: readonly AnnotationMarker[];
  readonly onOpenAnnotation?: OpenAnnotation;
}) {
  const { t } = useTranslation();
  const articleRef = useRef<HTMLElement | null>(null);
  const crossProject = useMemo(
    () => (item.role === "user" ? parseCrossProjectMessage(item.text) : null),
    [item.role, item.text],
  );
  const annotated = useMemo(
    () => (item.role === "user" ? parseAnnotatedPrompt(item.text) : null),
    [item.role, item.text],
  );
  const markers =
    annotationMarkers?.length && onOpenAnnotation ? (
      <AnnotationMarkers
        articleRef={articleRef}
        markers={annotationMarkers}
        messageId={item.id}
        onOpen={onOpenAnnotation}
      />
    ) : null;

  if (item.role === "user") {
    const body = annotated ? annotated.body : (crossProject?.body ?? item.text);
    return (
      <article
        aria-label={t("conversation.a11y.userMessage")}
        className="timeline-item timeline-item--user"
        ref={articleRef}
      >
        <div className="timeline-item__user-stack">
          {scheduledOrigin ? (
            <div className="timeline-item__scheduled-origin" data-testid="sent-by-scheduled-task">
              {t("conversation.message.sentByScheduledTask")}
            </div>
          ) : null}
          {crossProject ? (
            <div className="timeline-item__project-origin" data-testid="message-project-origin">
              {t("conversation.message.fromProject", { project: crossProject.project })}
            </div>
          ) : null}
          <div className="timeline-item__bubble">
            {item.attachments?.length ? (
              <div className="timeline-item__attachments">
                {item.attachments.map((attachment, index) =>
                  attachment.kind === "image" ? (
                    <ImageAttachmentThumb
                      className="timeline-item__attachment timeline-item__attachment--image"
                      key={`${item.id}:${index}`}
                      name={
                        attachment.name ?? t("conversation.message.attachment", { n: index + 1 })
                      }
                      src={`data:${attachment.mimeType};base64,${attachment.data}`}
                    />
                  ) : (
                    <div
                      className="timeline-item__attachment timeline-item__attachment--file"
                      key={`${item.id}:${index}`}
                      title={attachment.fsPath}
                    >
                      <span className="timeline-item__attachment-icon" aria-hidden="true">
                        <FileIcon />
                      </span>
                      <span className="timeline-item__attachment-name">{attachment.name}</span>
                    </div>
                  ),
                )}
              </div>
            ) : null}
            {annotated ? <SentAnnotations annotations={annotated.annotations} /> : null}
            {annotated && !body.trim() ? null : <MessageMarkdown annotationRoot text={body} />}
          </div>
        </div>
        {markers}
      </article>
    );
  }

  if (item.role === "branchSummary" || item.role === "compactionSummary") {
    return (
      <article
        aria-label={
          item.role === "branchSummary"
            ? t("conversation.message.branchSummary")
            : t("conversation.message.compactionSummary")
        }
        className="timeline-item timeline-item--summary-card"
      >
        <div className="timeline-item__summary-eyebrow">
          {item.role === "branchSummary"
            ? t("conversation.message.branchSummary")
            : t("conversation.message.compactionSummary")}
        </div>
        <MessageMarkdown text={item.text} />
      </article>
    );
  }

  // The row stays while a run streams (Fork is disabled then), so the transcript never
  // shifts by the row's height when a run starts or ends.
  const forkable = sourceMessageIndex !== undefined;
  return (
    <article
      aria-label={t("conversation.a11y.assistantMessage")}
      className="timeline-item timeline-item--assistant"
      ref={articleRef}
    >
      {item.thinking ? (
        <details className="timeline-thinking" style={{ marginBottom: 12 }}>
          <summary style={{ cursor: "pointer", opacity: 0.75 }}>
            {t("conversation.message.thinking")}
          </summary>
          <div style={{ maxHeight: 360, overflowY: "auto", padding: "12px 0" }}>
            <MessageMarkdown text={item.thinking} />
          </div>
        </details>
      ) : null}
      <MessageMarkdown
        annotationRoot
        onOpenWorkspaceFileLine={onOpenWorkspaceFileLine}
        text={item.text}
        workspacePath={workspacePath}
      />
      <AssistantActions id={item.id} text={item.text}>
        {forkable ? (
          <button
            type="button"
            className="timeline-item__action"
            title={
              onForkFromMessage
                ? t("conversation.message.fork")
                : t("conversation.message.forkUnavailable")
            }
            aria-label={t("conversation.message.fork")}
            data-testid="fork-from-message"
            disabled={!onForkFromMessage}
            onClick={() => onForkFromMessage?.(sourceMessageIndex, item.text)}
          >
            <ForkIcon />
            <span className="timeline-item__action-label">
              {t("conversation.message.forkShort")}
            </span>
          </button>
        ) : null}
      </AssistantActions>
      {markers}
    </article>
  );
}

/**
 * The row under an answer: read it aloud (issue #47), fork from it. Kept visible while the
 * answer is read, so the stop button never hides.
 */
function AssistantActions({
  id,
  text,
  children,
}: {
  readonly id: string;
  readonly text: string;
  readonly children: ReactNode;
}) {
  const speech = useSpeech();
  const reading = useReadingAloud(id);
  if (!speech.available && !children) return null;
  return (
    <div className={`timeline-item__actions${reading ? " timeline-item__actions--active" : ""}`}>
      <ReadAloudButton id={id} text={text} />
      {children}
    </div>
  );
}

/** Run endings the user can act on (issue #52): what happened, and what to do next. */
const RUN_ENDINGS = {
  LENGTH: {
    title: "conversation.runEnd.length.title",
    description: "conversation.runEnd.length.description",
    action: "conversation.runEnd.length.action",
    prompt: "conversation.runEnd.length.prompt",
  },
  CONTEXT_OVERFLOW: {
    title: "conversation.runEnd.overflow.title",
    description: "conversation.runEnd.overflow.description",
    action: "conversation.runEnd.overflow.action",
    prompt: undefined,
  },
  EMPTY_REPLY: {
    title: "conversation.runEnd.empty.title",
    description: "conversation.runEnd.empty.description",
    action: "conversation.runEnd.empty.action",
    prompt: "conversation.runEnd.empty.prompt",
  },
  ERROR: {
    title: "conversation.runEnd.error.title",
    description: "conversation.runEnd.error.description",
    action: "conversation.runEnd.error.action",
    prompt: "conversation.runEnd.error.prompt",
  },
} as const satisfies Record<
  string,
  {
    title: MessageKey;
    description: MessageKey;
    action: MessageKey;
    prompt: MessageKey | undefined;
  }
>;

function RunEndingNotice({
  item,
  ending,
}: {
  readonly item: TimelineActivity;
  readonly ending: (typeof RUN_ENDINGS)[keyof typeof RUN_ENDINGS];
}) {
  const { t } = useTranslation();
  // Continue asks the model to go on; compacting runs pi's /compact on this conversation.
  const text = ending.prompt ? t(ending.prompt) : "/compact";
  return (
    <div
      className="timeline-activity timeline-activity--error timeline-run-ending"
      data-testid="run-ending"
      role="alert"
    >
      <span className="timeline-activity__label">{t(ending.title)}</span>
      <span className="timeline-run-ending__description">
        {item.code === "ERROR" ? `${t(ending.description)} ${item.label}` : t(ending.description)}
      </span>
      <button
        className="button button--secondary timeline-run-ending__action"
        type="button"
        onClick={() => {
          window.piApp?.submitComposer(text).catch((error: unknown) => {
            console.error("[renderer] run ending action failed", error);
          });
        }}
      >
        {t(ending.action)}
      </button>
      {item.metadata ? <span className="timeline-activity__meta">{item.metadata}</span> : null}
    </div>
  );
}

function TimelineActivityItem({ item }: { readonly item: TimelineActivity }) {
  const ending =
    item.code && item.code in RUN_ENDINGS
      ? RUN_ENDINGS[item.code as keyof typeof RUN_ENDINGS]
      : undefined;
  if (ending) return <RunEndingNotice item={item} ending={ending} />;
  return (
    <div className={`timeline-activity timeline-activity--${item.tone ?? "neutral"}`}>
      <span className="timeline-activity__label">{item.label}</span>
      {item.detail ? <span className="timeline-activity__detail">{item.detail}</span> : null}
      {item.metadata ? <span className="timeline-activity__meta">{item.metadata}</span> : null}
    </div>
  );
}

/** What a group of calls did, in plain words: "3 commands, 2 files read, 1 file changed". */
function toolGroupLabel(calls: readonly TimelineToolCall[], t: Translate): string {
  const counts = { edited: 0, commands: 0, read: 0, other: 0 };
  for (const { toolName } of calls) {
    if (isWriteTool(toolName)) counts.edited += 1;
    else if (COMMAND_TOOL.test(toolName)) counts.commands += 1;
    else if (READ_TOOL.test(toolName)) counts.read += 1;
    else counts.other += 1;
  }
  const part = (key: keyof typeof counts, one: MessageKey, many: MessageKey) =>
    counts[key] === 0 ? [] : [t(counts[key] === 1 ? one : many, { count: counts[key] })];
  return [
    ...part("read", "conversation.group.read.one", "conversation.group.read.many"),
    ...part("edited", "conversation.group.edited.one", "conversation.group.edited.many"),
    ...part("commands", "conversation.group.commands.one", "conversation.group.commands.many"),
    ...part("other", "conversation.group.other.one", "conversation.group.other.many"),
  ].join(", ");
}

function TimelineToolGroupItem({
  item,
  expandedToolCallIds,
  onToggle,
  onViewFileInDiff,
}: {
  readonly item: TimelineToolGroup;
  readonly expandedToolCallIds?: ReadonlySet<string>;
  readonly onToggle?: (callId: string) => void;
  readonly onViewFileInDiff?: (path: string) => void;
}) {
  const { t } = useTranslation();
  const expanded = expandedToolCallIds?.has(item.id) ?? false;
  return (
    <section className="timeline-tool-group" data-testid="timeline-tool-group">
      <button
        aria-expanded={expanded}
        className="timeline-tool-group__header"
        type="button"
        onClick={() => onToggle?.(item.id)}
      >
        <span
          className={`timeline-tool__chevron ${expanded ? "timeline-tool__chevron--expanded" : ""}`}
        >
          <ChevronRightIcon />
        </span>
        <span>{toolGroupLabel(item.calls, t)}</span>
      </button>
      {expanded ? (
        <div className="timeline-tool-group__calls">
          {item.calls.map((call) => (
            <TimelineToolCallItem
              key={call.callId}
              item={call}
              toggled={expandedToolCallIds?.has(call.callId) ?? false}
              onToggle={onToggle}
              onViewFileInDiff={onViewFileInDiff}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function TimelineToolCallItem({
  item,
  toggled,
  onToggle,
  onViewFileInDiff,
}: {
  readonly item: TimelineToolCall;
  /** Opened by the user, or closed when the appearance settings show everything. */
  readonly toggled: boolean;
  readonly onToggle?: (callId: string) => void;
  readonly onViewFileInDiff?: (path: string) => void;
}) {
  const { t } = useTranslation();
  const expanded = toggled !== (useActiveTheme().appearance.detail === "all");
  const hasContent = item.input !== undefined || item.output !== undefined;
  // An extension's tool shows the label it registered instead of a guess from its name.
  const extensionLabel = useExtensionToolLabel(item.toolName);
  const writeTool = isWriteTool(item.toolName);
  const diffText = writeTool ? extractDiffFromOutput(item.output) : undefined;
  const diffStats = diffText ? countDiffStats(diffText) : undefined;
  const compactLabel =
    extensionLabel === undefined
      ? buildCompactLabel(item, diffStats, t)
      : extensionToolRowLabel(extensionLabel, item.input);
  const filePath = writeTool ? extractFilename(item.input) || undefined : undefined;
  const diffLanguage = diffText && filePath ? extensionToLanguage(filePath) : undefined;
  const inlineDetail = item.status === "error" ? item.detail : undefined;
  // What a running tool reports of its progress (a team's subtasks, a command's last lines).
  const progress = item.status === "running" ? item.detail : undefined;
  const images = toolOutputImages(item.output);

  const handleCopy = () => {
    const text = diffText ?? formatToolContent(item.input, item.output);
    void navigator.clipboard.writeText(text).catch((error: unknown) => {
      console.error("[renderer] navigator.clipboard.writeText failed", error);
    });
  };

  return (
    <article className={`timeline-tool timeline-tool--${item.status}`}>
      <div className="timeline-tool__header-row">
        <span className="timeline-tool__glyph" aria-hidden="true">
          {extensionLabel === undefined || diffText ? toolGlyph(item.toolName) : <SparkIcon />}
        </span>
        <button
          className="timeline-tool__header"
          type="button"
          aria-expanded={expanded}
          disabled={!hasContent}
          onClick={() => onToggle?.(item.callId)}
        >
          {hasContent ? (
            <span
              className={`timeline-tool__chevron ${expanded ? "timeline-tool__chevron--expanded" : ""}`}
            >
              <ChevronRightIcon />
            </span>
          ) : null}
          <span className="timeline-tool__label">{compactLabel}</span>
          {inlineDetail ? <span className="timeline-tool__detail">{inlineDetail}</span> : null}
          {diffStats ? (
            <span className="timeline-tool__diff-stats">
              <span className="timeline-tool__stat-add">+{diffStats.added}</span>{" "}
              <span className="timeline-tool__stat-del">-{diffStats.removed}</span>
            </span>
          ) : null}
          <span className="timeline-tool__meta-inline">
            <span className="timeline-tool__status-pip" aria-hidden="true" />
            {`${item.toolName} \u00b7 ${statusLabel(item.status, t)}`}
          </span>
        </button>
        {filePath && onViewFileInDiff ? (
          <button
            aria-label={t("conversation.tool.viewInChanges", { path: filePath })}
            className="icon-button timeline-tool__view-in-diff"
            data-testid="timeline-tool-view-in-diff"
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onViewFileInDiff(filePath);
            }}
          >
            <DiffIcon />
          </button>
        ) : null}
      </div>
      {progress ? (
        <pre className="timeline-tool__progress" data-testid="timeline-tool-progress">
          {progress}
        </pre>
      ) : null}
      {images.length > 0 ? (
        // Shown while collapsed too: an image a tool made is a result in itself.
        <div className="timeline-tool__images" data-testid="timeline-tool-images">
          {images.map((image, index) => (
            <ImageAttachmentThumb
              className="timeline-tool__image"
              key={`${item.callId}:${index}`}
              name={t("conversation.tool.image", { tool: item.toolName, n: index + 1 })}
              src={image.src}
            />
          ))}
        </div>
      ) : null}
      {expanded && hasContent ? (
        <div className="timeline-tool__body">
          {diffText ? (
            <>
              <div className="timeline-tool__diff-header">
                <span className="timeline-tool__diff-filename">
                  {extractFilename(item.input)}
                  {diffStats ? (
                    <span className="timeline-tool__diff-stats">
                      {" "}
                      <span className="timeline-tool__stat-add">+{diffStats.added}</span>{" "}
                      <span className="timeline-tool__stat-del">-{diffStats.removed}</span>
                    </span>
                  ) : null}
                </span>
                <button
                  className="icon-button timeline-tool__copy"
                  type="button"
                  onClick={handleCopy}
                  aria-label={t("conversation.tool.copy")}
                >
                  <CopyIcon />
                </button>
              </div>
              <InlineDiff diff={diffText} language={diffLanguage} />
            </>
          ) : (
            <>
              <div className="timeline-tool__body-actions">
                <button
                  className="icon-button timeline-tool__copy"
                  type="button"
                  onClick={handleCopy}
                  aria-label={t("conversation.tool.copy")}
                >
                  <CopyIcon />
                </button>
              </div>
              <pre className="timeline-tool__pre">{formatToolContent(item.input, item.output)}</pre>
            </>
          )}
        </div>
      ) : null}
    </article>
  );
}

const COMMAND_TOOL = /bash|shell|exec|terminal|command|run/i;
const READ_TOOL = /read|view|cat|open|file|glob|grep|search|ls/i;

function isWriteTool(toolName: string): boolean {
  return /write|edit|patch|apply/i.test(toolName);
}

function toolGlyph(toolName: string) {
  if (isWriteTool(toolName)) {
    return <DiffIcon />;
  }
  if (COMMAND_TOOL.test(toolName)) {
    return <TerminalIcon />;
  }
  if (READ_TOOL.test(toolName)) {
    return <FileIcon />;
  }
  return <SparkIcon />;
}

function buildCompactLabel(
  item: TimelineToolCall,
  diffStats: { added: number; removed: number } | undefined,
  t: Translate,
): string {
  if (isWriteTool(item.toolName)) {
    const filename = extractFilename(item.input);
    if (filename) {
      return t("conversation.tool.edited", { path: shortenPath(filename) });
    }
  }
  return item.label;
}

function extractFilename(input: unknown): string {
  if (typeof input === "object" && input !== null) {
    const record = input as Record<string, unknown>;
    const path = record.file_path ?? record.filePath ?? record.path ?? record.filename;
    if (typeof path === "string") {
      return path;
    }
  }
  return "";
}

function shortenPath(filePath: string): string {
  // Show last 2-3 path segments for readability
  const parts = filePath.split("/");
  if (parts.length <= 3) {
    return filePath;
  }
  return parts.slice(-3).join("/");
}

function countDiffStats(diff: string): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) {
      added += 1;
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      removed += 1;
    }
  }
  return { added, removed };
}

function formatToolContent(input: unknown, output: unknown): string {
  const parts: string[] = [];
  if (input !== undefined) {
    parts.push(typeof input === "string" ? input : stringifyToolValue(input));
  }
  if (output !== undefined) {
    parts.push(typeof output === "string" ? output : stringifyToolValue(output));
  }
  return parts.join("\n\n");
}

function statusLabel(status: "running" | "success" | "error", t: Translate) {
  if (status === "running") return t("conversation.tool.status.running");
  if (status === "success") return t("conversation.tool.status.done");
  return t("conversation.tool.status.failed");
}

function TimelineTurnMarkerItem({ item }: { readonly item: TimelineTurnMarker }) {
  const { t } = useTranslation();
  return (
    <div className="timeline-turn-marker" data-testid="timeline-turn-marker">
      <span className="timeline-turn-marker__label">
        {t("running.workedFor", { duration: formatWorkedDuration(item.durationMs) })}
      </span>
    </div>
  );
}

function TimelineWorkingItem({ item }: { readonly item: TimelineWorkingIndicator }) {
  const label = useRunningLabel(item.startedAt);
  return (
    <div className="timeline-working" data-testid="timeline-working">
      <span className="timeline-working__label">{label}</span>
    </div>
  );
}

export function formatWorkedDuration(durationMs: number): string {
  const totalSeconds = Math.max(1, Math.round(durationMs / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return remMinutes > 0 ? `${hours}h ${remMinutes}m` : `${hours}h`;
}

function TimelineSummaryItem({ item }: { readonly item: TimelineSummary }) {
  if (item.presentation === "divider") {
    return (
      <div className="timeline-summary">
        <span>{item.label}</span>
        {item.metadata ? <span className="timeline-summary__meta">{item.metadata}</span> : null}
      </div>
    );
  }

  return (
    <div className="timeline-activity timeline-activity--summary">
      <span className="timeline-activity__label">{item.label}</span>
      {item.metadata ? <span className="timeline-activity__meta">{item.metadata}</span> : null}
    </div>
  );
}
