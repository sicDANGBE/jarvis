import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import type { DesktopAppState, ProjectRecord } from "../../../contracts/desktop-state";
import { useTranslation } from "../../i18n";

/** What the sidebar's folder menus need to attach folders to projects (issue #19). */
export interface SidebarProjects {
  readonly projects: readonly ProjectRecord[];
  readonly projectOf: (workspaceId: string) => ProjectRecord | undefined;
  readonly attach: (workspaceId: string, projectId: string | null) => void;
  readonly askNewProject: (workspaceIds: readonly string[]) => void;
  readonly askRenameProject: (project: ProjectRecord) => void;
  readonly deleteProject: (project: ProjectRecord) => void;
}

const SidebarProjectsContext = createContext<SidebarProjects | null>(null);

export function useSidebarProjectState(
  projects: readonly ProjectRecord[],
  run: (action: () => Promise<DesktopAppState> | undefined) => void,
): { readonly value: SidebarProjects; readonly dialog: ReactNode } {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<
    | { readonly mode: "create"; readonly workspaceIds: readonly string[] }
    | { readonly mode: "rename"; readonly project: ProjectRecord }
    | undefined
  >();
  const value: SidebarProjects = {
    projects,
    projectOf: (workspaceId) =>
      projects.find((project) => project.workspaceIds.includes(workspaceId)),
    attach: (workspaceId, projectId) =>
      run(() => window.piApp?.setWorkspaceProject(workspaceId, projectId)),
    askNewProject: (workspaceIds) => setDialog({ mode: "create", workspaceIds }),
    askRenameProject: (project) => setDialog({ mode: "rename", project }),
    deleteProject: (project) => {
      if (window.confirm(t("projects.confirmDelete", { name: project.name }))) {
        run(() => window.piApp?.deleteProject(project.id));
      }
    },
  };
  return {
    value,
    dialog: dialog ? (
      <ProjectNameDialog
        title={dialog.mode === "create" ? t("projects.new") : t("projects.rename")}
        initialName={dialog.mode === "rename" ? dialog.project.name : ""}
        onCancel={() => setDialog(undefined)}
        onConfirm={(name) => {
          setDialog(undefined);
          run(() =>
            dialog.mode === "create"
              ? window.piApp?.createProject(name, dialog.workspaceIds)
              : window.piApp?.renameProject(dialog.project.id, name),
          );
        }}
      />
    ) : null,
  };
}

export function SidebarProjectsProvider({
  value,
  children,
}: {
  readonly value: SidebarProjects;
  readonly children: ReactNode;
}) {
  return (
    <SidebarProjectsContext.Provider value={value}>{children}</SidebarProjectsContext.Provider>
  );
}

function ProjectNameDialog({
  title,
  initialName,
  onCancel,
  onConfirm,
}: {
  readonly title: string;
  readonly initialName: string;
  readonly onCancel: () => void;
  readonly onConfirm: (name: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => input.current?.focus(), []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) onConfirm(name.trim());
  };
  return (
    <div
      className="tree-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <form
        aria-label={title}
        aria-modal="true"
        className="tree-modal tree-modal--compact project-dialog"
        data-testid="project-dialog"
        role="dialog"
        onKeyDown={(event) => {
          if (event.key === "Escape") onCancel();
        }}
        onSubmit={submit}
      >
        <h2 className="tree-modal__title">{title}</h2>
        <input
          ref={input}
          aria-label={t("projects.name")}
          className="settings-text-input project-dialog__input"
          maxLength={120}
          placeholder={t("projects.namePlaceholder")}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <div className="project-dialog__actions">
          <button className="button button--secondary" type="button" onClick={onCancel}>
            {t("projects.cancel")}
          </button>
          <button className="button button--primary" disabled={!name.trim()} type="submit">
            {t("projects.save")}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Folder menu entries: attach to a project, move, detach, or start a project with it. */
export function WorkspaceProjectMenuItems({
  workspaceId,
  run,
}: {
  readonly workspaceId: string;
  readonly run: (event: ReactMouseEvent<HTMLElement>, action: () => void) => void;
}) {
  const { t } = useTranslation();
  const projects = useContext(SidebarProjectsContext);
  if (!projects) return null;
  const current = projects.projectOf(workspaceId);
  return (
    <>
      {projects.projects
        .filter((project) => project.id !== current?.id)
        .map((project) => (
          <button
            className="workspace-menu__item"
            key={project.id}
            type="button"
            onClick={(event) => run(event, () => projects.attach(workspaceId, project.id))}
          >
            {t("projects.addTo", { name: project.name })}
          </button>
        ))}
      {current ? (
        <button
          className="workspace-menu__item"
          type="button"
          onClick={(event) => run(event, () => projects.attach(workspaceId, null))}
        >
          {t("projects.removeFrom", { name: current.name })}
        </button>
      ) : null}
      <button
        className="workspace-menu__item"
        type="button"
        onClick={(event) => run(event, () => projects.askNewProject([workspaceId]))}
      >
        {t("projects.newWithFolder")}
      </button>
    </>
  );
}

/** A project's heading in the sidebar, with its rename and delete actions. */
export function ProjectHeader({
  project,
  children,
}: {
  readonly project: ProjectRecord | undefined;
  readonly children: ReactNode;
}) {
  const { t } = useTranslation();
  const projects = useContext(SidebarProjectsContext);
  const name = project?.name ?? t("projects.none");
  return (
    <section
      aria-label={name}
      className="sidebar-project"
      data-testid="sidebar-project"
      data-project-id={project?.id ?? ""}
    >
      <div className="sidebar-project__head">
        <span className="sidebar-project__name">{name}</span>
        {project && projects ? (
          <span className="sidebar-project__actions">
            <button
              aria-label={t("projects.renameNamed", { name: project.name })}
              className="sidebar-project__action"
              type="button"
              onClick={() => projects.askRenameProject(project)}
            >
              {t("projects.renameShort")}
            </button>
            <button
              aria-label={t("projects.deleteNamed", { name: project.name })}
              className="sidebar-project__action"
              type="button"
              onClick={() => projects.deleteProject(project)}
            >
              {t("projects.deleteShort")}
            </button>
          </span>
        ) : projects ? (
          <button
            className="sidebar-project__action"
            type="button"
            onClick={() => projects.askNewProject([])}
          >
            {t("projects.new")}
          </button>
        ) : null}
      </div>
      {children}
    </section>
  );
}
