import { displayThreadTitle } from "../../../contracts/thread-title";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { WorkspaceRecord, WorkspaceSessionTarget } from "../../../contracts/desktop-state";
import type { PiDesktopApi } from "../../../contracts/ipc";
import { sessionLastInteractedAt } from "../../../contracts/thread-recency";
import { useTranslation, type MessageKey } from "../../i18n";
import { formatRelativeTime } from "../../lib/string-utils";
import { ChatIcon, FileIcon, FolderIcon, ModelIcon, SearchIcon } from "../../ui/icons";
import { useSessionSearch } from "./use-session-search";
import type { ComposerModelOption } from "../conversation/composer-commands";
import type { ThreadListEntry, ThreadSidebarModel } from "../threads/thread-groups";
import { CommandPalette, type PaletteSection } from "./command-palette";
import { rankPaths } from "./fuzzy-match";
import type { PaletteAction, PaletteMode } from "./palette-actions";
import {
  buildCommandSections,
  buildFileSections,
  buildListSection,
  COMMAND_FILTERS,
  FILE_RESULT_LIMIT,
  splitPath,
  type CommandFilter,
  type PaletteCandidate,
} from "./palette-sections";

export interface PaletteFileScope {
  readonly workspaceId: string;
  readonly label: string;
  readonly openTabs: readonly string[];
}

export interface PaletteModelScope {
  readonly options: readonly ComposerModelOption[];
  readonly currentProvider?: string;
  readonly currentModelId?: string;
}

export interface PaletteHistory {
  /** Threads with an unsent draft, archived or not, most recent first. */
  readonly drafts: readonly ThreadListEntry[];
  /** Archived threads, most recent first: closed, and opened again from here. */
  readonly archived: readonly ThreadListEntry[];
}

/** The threads the palette lists: open and hidden ones, then drafts and closed ones. */
export function paletteThreads(model: ThreadSidebarModel): {
  readonly threads: readonly ThreadListEntry[];
  readonly history: PaletteHistory;
} {
  const threads = [...model.recencyOrder, ...model.hiddenThreads];
  return {
    threads,
    history: {
      drafts: [...threads, ...model.archivedThreads].filter((thread) => Boolean(thread.draft)),
      archived: model.archivedThreads,
    },
  };
}

/** Mount one per mode (key it by mode) so each list starts with an empty query. */
interface CommandPaletteSurfaceProps {
  readonly api: PiDesktopApi;
  readonly mode: PaletteMode;
  readonly onModeChange: (mode: PaletteMode) => void;
  readonly onClose: () => void;
  /** Unarchived threads across every workspace, most recently used first. */
  readonly threads: readonly ThreadListEntry[];
  readonly workspaces: readonly WorkspaceRecord[];
  readonly currentThread?: WorkspaceSessionTarget;
  readonly actions: readonly PaletteAction[];
  /** Present when a thread is open; Cmd-P searches its workspace. */
  readonly fileScope?: PaletteFileScope;
  readonly modelScope?: PaletteModelScope;
  readonly onOpenThread: (target: WorkspaceSessionTarget) => void;
  /** Archived threads, and the start of every unsent draft (issue #86). */
  readonly history?: PaletteHistory;
  readonly onOpenWorkspace: (workspaceId: string) => void;
  readonly onOpenFile: (path: string) => void;
  readonly onSelectModel: (provider: string, modelId: string) => void;
}

/** Section and filter labels by id; palette-sections keeps the English ones for its specs. */
const SECTION_LABEL_KEYS: Readonly<Record<string, MessageKey>> = {
  all: "commandPalette.section.all",
  chats: "commandPalette.section.chats",
  workspaces: "commandPalette.section.workspaces",
  actions: "commandPalette.section.actions",
  recents: "commandPalette.section.recents",
  "open-files": "commandPalette.section.openFiles",
  files: "commandPalette.section.files",
  models: "commandPalette.models.section",
  drafts: "commandPalette.section.drafts",
  closed: "commandPalette.section.closed",
  contents: "commandPalette.section.contents",
};

type FileListing =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly files: readonly string[] }
  | { readonly status: "error" };

export function CommandPaletteSurface({
  api,
  mode,
  onModeChange,
  onClose,
  threads,
  workspaces,
  currentThread,
  actions,
  fileScope,
  modelScope,
  onOpenThread,
  history,
  onOpenWorkspace,
  onOpenFile,
  onSelectModel,
}: CommandPaletteSurfaceProps) {
  const { t, locale } = useTranslation();
  const translateLabel = <T extends { readonly id: string; readonly label: string }>(
    entry: T,
  ): T => {
    const labelKey = SECTION_LABEL_KEYS[entry.id];
    return labelKey ? { ...entry, label: t(labelKey) } : entry;
  };
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CommandFilter>("all");
  const [listing, setListing] = useState<FileListing>({ status: "loading" });
  const fileWorkspaceId = fileScope?.workspaceId;
  const files = listing.status === "ready" ? listing.files : undefined;
  // Ranking a large tree can take tens of milliseconds; keep typing responsive.
  const fileQuery = useDeferredValue(query);
  const rankedFiles = useMemo(
    () => (mode === "files" && files ? rankPaths(files, fileQuery, FILE_RESULT_LIMIT) : []),
    [fileQuery, files, mode],
  );

  useEffect(() => {
    if (mode !== "files" || !fileWorkspaceId) {
      return undefined;
    }
    let current = true;
    setListing({ status: "loading" });
    void api
      .listWorkspaceFiles(fileWorkspaceId)
      .then((files) => {
        if (current) setListing({ status: "ready", files });
      })
      .catch((error: unknown) => {
        console.error("[renderer] listWorkspaceFiles failed", error);
        if (current) setListing({ status: "error" });
      });
    return () => {
      current = false;
    };
  }, [api, fileWorkspaceId, mode]);

  // Titles and contents of every thread, archived included, past two letters (issue #86).
  const searchQuery = mode === "commands" || mode === "history" ? query : "";
  const contentHits = useSessionSearch(api, searchQuery);
  const openOrRestore = (target: WorkspaceSessionTarget, archived: boolean) => {
    onClose();
    if (!archived) {
      onOpenThread(target);
      return;
    }
    // Reopening a closed thread brings it back from the archive first.
    void api
      .unarchiveSession(target)
      .then(() => onOpenThread(target))
      .catch((error: unknown) => {
        console.error("[renderer] reopen archived thread failed", error);
      });
  };
  const historyCandidate = (thread: ThreadListEntry, detail?: string): PaletteCandidate => {
    const target = { workspaceId: thread.workspaceId, sessionId: thread.session.id };
    const archived = Boolean(thread.session.archivedAt);
    return {
      id: `history:${archived ? "archived" : "draft"}:${target.workspaceId}:${target.sessionId}`,
      title: displayThreadTitle(thread.session.title, t("nav.newThread")),
      detail:
        detail ??
        [thread.contextLabel, formatRelativeTime(sessionLastInteractedAt(thread.session), t)]
          .filter(Boolean)
          .join(" · "),
      icon: <ChatIcon />,
      hint: archived ? t("commandPalette.hint.reopen") : undefined,
      run: () => openOrRestore(target, archived),
    };
  };
  const shownChatIds = new Set(
    threads.map((thread) => `${thread.workspaceId}:${thread.session.id}`),
  );
  const contentSection: PaletteSection | undefined =
    contentHits.length > 0
      ? {
          id: "contents",
          label: "In conversations",
          items: contentHits
            // A title match of an open thread already shows in Chats.
            .filter(
              (hit) =>
                !hit.inTitle ||
                hit.archived ||
                !shownChatIds.has(`${hit.workspaceId}:${hit.sessionId}`),
            )
            .map((hit) => ({
              id: `content:${hit.workspaceId}:${hit.sessionId}`,
              title: displayThreadTitle(hit.title, t("nav.newThread")),
              detail: hit.snippet ?? formatRelativeTime(hit.updatedAt, t),
              icon: <SearchIcon />,
              hint: hit.archived ? t("commandPalette.hint.reopen") : undefined,
              run: () =>
                openOrRestore(
                  { workspaceId: hit.workspaceId, sessionId: hit.sessionId },
                  hit.archived,
                ),
            })),
        }
      : undefined;

  // Cheap for hundreds of threads; only the file ranking is memoized.
  const chatCandidates: readonly PaletteCandidate[] = threads.map((thread) => {
    const target = { workspaceId: thread.workspaceId, sessionId: thread.session.id };
    const isCurrent =
      currentThread?.workspaceId === target.workspaceId &&
      currentThread.sessionId === target.sessionId;
    return {
      id: `chat:${target.workspaceId}:${target.sessionId}`,
      title: displayThreadTitle(thread.session.title, t("nav.newThread")),
      detail: [thread.contextLabel, formatRelativeTime(sessionLastInteractedAt(thread.session), t)]
        .filter(Boolean)
        .join(" · "),
      icon: <ChatIcon />,
      hint: isCurrent
        ? t("commandPalette.hint.currentThread")
        : thread.session.status === "running"
          ? t("commandPalette.hint.running")
          : undefined,
      run: () => {
        onClose();
        onOpenThread(target);
      },
    };
  });

  const workspaceCandidates: readonly PaletteCandidate[] = workspaces.map((workspace) => ({
    id: `workspace:${workspace.id}`,
    title: workspace.name,
    detail: workspace.path,
    icon: <FolderIcon />,
    run: () => {
      onClose();
      onOpenWorkspace(workspace.id);
    },
  }));

  const actionCandidates: readonly PaletteCandidate[] = actions.map((action) => ({
    id: `action:${action.id}`,
    title: action.title,
    icon: action.icon,
    hint: action.hint,
    run: () => {
      if (!action.keepsOpen) onClose();
      action.run();
    },
  }));

  let label: string;
  let placeholder: string;
  let sections: readonly PaletteSection[];
  let emptyText: string;
  if (mode === "files") {
    label = t("commandPalette.files.label");
    placeholder = fileScope
      ? t("commandPalette.files.placeholderIn", { name: fileScope.label })
      : t("commandPalette.files.placeholder");
    sections =
      fileScope && files
        ? buildFileSections({
            query: fileQuery,
            ranked: rankedFiles,
            openTabs: fileScope.openTabs,
            toCandidate: (path) => {
              const { name, directory } = splitPath(path);
              return {
                id: `file:${path}`,
                title: name,
                detail: directory || undefined,
                icon: <FileIcon />,
                run: () => {
                  onClose();
                  onOpenFile(path);
                },
              };
            },
          })
        : [];
    emptyText = !fileScope
      ? t("commandPalette.files.noThread")
      : listing.status === "loading"
        ? t("commandPalette.files.loading")
        : listing.status === "error"
          ? t("commandPalette.files.error")
          : query !== fileQuery
            ? t("commandPalette.files.searching")
            : query.trim()
              ? t("commandPalette.files.noMatches")
              : t("commandPalette.files.typeToSearch", {
                  files: (files?.length ?? 0).toLocaleString(locale),
                });
  } else if (mode === "models") {
    label = t("commandPalette.models.label");
    placeholder = label;
    sections = buildListSection({
      id: "models",
      label: "Models",
      query,
      candidates: (modelScope?.options ?? []).map((option) => ({
        id: `model:${option.providerId}/${option.modelId}`,
        title: option.label,
        icon: <ModelIcon />,
        hint:
          option.providerId === modelScope?.currentProvider &&
          option.modelId === modelScope.currentModelId
            ? t("commandPalette.hint.currentModel")
            : undefined,
        run: () => {
          onClose();
          onSelectModel(option.providerId, option.modelId);
        },
      })),
    });
    emptyText = modelScope?.options.length
      ? t("commandPalette.models.noMatches")
      : t("commandPalette.models.none");
  } else if (mode === "history") {
    label = t("commandPalette.history.label");
    placeholder = t("commandPalette.history.placeholder");
    const drafts = buildListSection({
      id: "drafts",
      label: "Drafts",
      query,
      candidates: (history?.drafts ?? []).map((thread) => historyCandidate(thread, thread.draft)),
    });
    const closed = buildListSection({
      id: "closed",
      label: "Closed",
      query,
      candidates: (history?.archived ?? []).map((thread) => historyCandidate(thread)),
    });
    sections = [...drafts, ...closed, ...(contentSection ? [contentSection] : [])].filter(
      (section) => section.items.length > 0,
    );
    emptyText = query.trim()
      ? t("commandPalette.commands.noMatches")
      : t("commandPalette.history.empty");
  } else {
    label = t("commandPalette.commands.label");
    placeholder = t("commandPalette.commands.placeholder");
    sections = buildCommandSections({
      query,
      filter,
      chats: chatCandidates,
      workspaces: workspaceCandidates,
      actions: actionCandidates,
    });
    if (contentSection && (filter === "all" || filter === "chats")) {
      const items = contentSection.items.filter(
        (item) => !sections.some((section) => section.items.some((shown) => shown.id === item.id)),
      );
      if (items.length > 0) sections = [...sections, { ...contentSection, items }];
    }
    emptyText = query.trim()
      ? t("commandPalette.commands.noMatches")
      : t("commandPalette.commands.empty");
  }

  return (
    <CommandPalette
      activeFilter={mode === "commands" ? filter : undefined}
      emptyText={emptyText}
      filters={mode === "commands" ? COMMAND_FILTERS.map(translateLabel) : undefined}
      label={label}
      placeholder={placeholder}
      query={query}
      sections={sections.map(translateLabel)}
      settling={mode === "files" && query !== fileQuery}
      onBack={mode === "models" || mode === "history" ? () => onModeChange("commands") : undefined}
      onClose={onClose}
      onFilterChange={setFilter}
      onQueryChange={setQuery}
    />
  );
}
