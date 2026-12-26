import type { ReactNode } from "react";
import type { SessionRecord } from "../../../contracts/desktop-state";
import { shortcutLabel } from "../../ui/shortcut-labels";
import { translate, type MessageKey, type Translate } from "../../i18n";
import {
  isThreadHidden,
  isThreadUnread,
  THREAD_HIDE_DURATIONS,
  type ThreadHideDuration,
  type ThreadMarkChange,
} from "../../../contracts/thread-marks";
import {
  ArchiveIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  DotIcon,
  EyeIcon,
  EyeOffIcon,
  NewWindowIcon,
  PencilIcon,
  PinIcon,
  RestoreIcon,
} from "../../ui/icons";

/**
 * The one list of things a thread can do. The thread header menu, the sidebar
 * row's right-click menu and the command palette all render this list, so they
 * cannot drift apart.
 */
export type ThreadActionId =
  | "rename-thread"
  | "pin-thread"
  | "archive-thread"
  | "restore-thread"
  | "mark-read"
  | "mark-unread"
  | "hide-1h"
  | "hide-1d"
  | "hide-1w"
  | "hide-reply"
  | "unhide-thread"
  | "scheduled-task"
  | "new-window"
  | "copy-session-id";

export interface ThreadAction {
  readonly id: ThreadActionId;
  readonly title: string;
  readonly icon: ReactNode;
  readonly hint?: string;
  readonly run: () => void;
}

/** The thread an action applies to. Sidebar entries and the open thread both fit. */
export interface ThreadActionSubject {
  readonly workspaceId: string;
  readonly session: SessionRecord;
}

export interface ThreadActionHandlers {
  readonly platform: NodeJS.Platform;
  readonly hasScheduledTask: (subject: ThreadActionSubject) => boolean;
  readonly startRename: (subject: ThreadActionSubject) => void;
  readonly setPinned: (subject: ThreadActionSubject, pinned: boolean) => void;
  readonly archive: (subject: ThreadActionSubject) => void;
  readonly restore: (subject: ThreadActionSubject) => void;
  readonly markRead: (subject: ThreadActionSubject) => void;
  readonly setMark: (subject: ThreadActionSubject, change: ThreadMarkChange) => void;
  readonly openScheduledTask: (subject: ThreadActionSubject) => void;
  readonly copySessionId: (subject: ThreadActionSubject) => void;
  readonly openInNewWindow: (subject: ThreadActionSubject) => void;
}

const HIDE_TITLES: Record<ThreadHideDuration, MessageKey> = {
  "1h": "threads.action.hide1h",
  "1d": "threads.action.hide1d",
  "1w": "threads.action.hide1w",
  reply: "threads.action.hideUntilReply",
};

export function renameThreadShortcut(platform: NodeJS.Platform): string | undefined {
  return shortcutLabel(platform, "rename-thread");
}

export function archiveThreadShortcut(platform: NodeJS.Platform): string | undefined {
  return shortcutLabel(platform, "archive-thread");
}

export function buildThreadActions(
  subject: ThreadActionSubject,
  handlers: ThreadActionHandlers,
  t: Translate = translate,
): readonly ThreadAction[] {
  const { session } = subject;
  const archived = Boolean(session.archivedAt);
  const pinned = Boolean(session.pinnedAt);
  const actions: ThreadAction[] = [
    {
      id: "rename-thread",
      title: t("threads.action.rename"),
      icon: <PencilIcon />,
      hint: renameThreadShortcut(handlers.platform),
      run: () => handlers.startRename(subject),
    },
  ];
  if (archived) {
    actions.push({
      id: "restore-thread",
      title: t("threads.action.restore"),
      icon: <RestoreIcon />,
      run: () => handlers.restore(subject),
    });
  } else {
    actions.push(
      {
        id: "pin-thread",
        title: pinned ? t("threads.action.unpin") : t("threads.action.pin"),
        icon: <PinIcon filled={pinned} />,
        run: () => handlers.setPinned(subject, !pinned),
      },
      {
        id: "archive-thread",
        title: t("threads.action.archive"),
        icon: <ArchiveIcon />,
        hint: archiveThreadShortcut(handlers.platform),
        run: () => handlers.archive(subject),
      },
    );
  }
  if (isThreadUnread(session)) {
    actions.push({
      id: "mark-read",
      title: t("threads.action.markRead"),
      icon: <CheckIcon />,
      run: () => handlers.markRead(subject),
    });
  } else if (!archived) {
    actions.push({
      id: "mark-unread",
      title: t("threads.action.markUnread"),
      icon: <DotIcon />,
      run: () => handlers.setMark(subject, { unread: true }),
    });
  }
  if (!archived) {
    if (isThreadHidden(session, new Date())) {
      actions.push({
        id: "unhide-thread",
        title: t("threads.action.unhide"),
        icon: <EyeIcon />,
        run: () => handlers.setMark(subject, { hide: null }),
      });
    } else {
      for (const duration of THREAD_HIDE_DURATIONS) {
        actions.push({
          id: `hide-${duration}`,
          title: t(HIDE_TITLES[duration]),
          icon: <EyeOffIcon />,
          run: () => handlers.setMark(subject, { hide: duration }),
        });
      }
    }
  }
  actions.push(
    {
      id: "scheduled-task",
      title: handlers.hasScheduledTask(subject)
        ? t("threads.action.editScheduledTask")
        : t("threads.action.addScheduledTask"),
      icon: <ClockIcon />,
      run: () => handlers.openScheduledTask(subject),
    },
    {
      id: "new-window",
      title: t("threads.action.newWindow"),
      icon: <NewWindowIcon />,
      run: () => handlers.openInNewWindow(subject),
    },
    {
      id: "copy-session-id",
      title: t("threads.action.copySessionId"),
      icon: <CopyIcon />,
      run: () => handlers.copySessionId(subject),
    },
  );
  return actions;
}

interface ThreadActionsMenuProps {
  readonly actions: readonly ThreadAction[];
  readonly className: string;
}

export function ThreadActionsMenu({ actions, className }: ThreadActionsMenuProps) {
  return (
    <div className={`workspace-menu ${className}`} role="menu">
      {actions.map((action) => (
        <button
          key={action.id}
          className="workspace-menu__item"
          data-thread-action={action.id}
          type="button"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            action.run();
          }}
        >
          <span>{action.title}</span>
          {action.hint ? (
            <span className="workspace-menu__shortcut" aria-hidden="true">
              {action.hint}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
