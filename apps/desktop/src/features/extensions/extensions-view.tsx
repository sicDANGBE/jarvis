import type { RuntimeExtensionRecord } from "@jarvis/session-driver/runtime-types";
import type {
  ExtensionCommandCompatibilityRecord,
  WorkspaceRecord,
} from "../../../contracts/desktop-state";
import { useTranslation, type Translate } from "../../i18n";
import { ExtensionIcon } from "../../ui/icons";
import { SettingsGroup, SettingsRow } from "../settings/settings-utils";
import {
  extensionCopy,
  extensionGroupLabel,
  isPiAddonExtension,
  isJarvisBuiltinExtension,
  PI_ADDONS_LABEL,
  JARVIS_TOOLS_LABEL,
} from "./extension-display";
import { displayPath, ResourceDetail } from "./resource-detail";
import {
  ResourceEmptyState,
  ResourceList,
  translateGroupLabel,
  type ResourceListGroup,
} from "./resource-list";

const GROUP_ORDER = ["Workspace", "User", "This session", PI_ADDONS_LABEL, JARVIS_TOOLS_LABEL];

interface ExtensionsTabProps {
  readonly workspace: WorkspaceRecord;
  readonly extensions: readonly RuntimeExtensionRecord[];
  readonly commandCompatibility: readonly ExtensionCommandCompatibilityRecord[];
  readonly searching: boolean;
  /** The extension whose detail page is open, looked up in the unfiltered list. */
  readonly selected?: RuntimeExtensionRecord;
  readonly onSelect: (path: string | undefined) => void;
  readonly onToggleExtension?: (path: string, enabled: boolean) => void;
  readonly onOpenExtensionFolder: (path: string) => void;
}

export function ExtensionsTab({
  workspace,
  extensions,
  commandCompatibility,
  searching,
  selected,
  onSelect,
  onToggleExtension,
  onOpenExtensionFolder,
}: ExtensionsTabProps) {
  const { t } = useTranslation();
  // The list stays mounted under an open detail so expanded groups, scroll and focus survive.
  const list =
    extensions.length === 0 ? (
      <ResourceEmptyState
        title={searching ? t("extensions.empty.noMatch") : t("extensions.empty.none")}
        body={searching ? t("extensions.empty.noMatchBody") : t("extensions.empty.noneBody")}
      />
    ) : (
      <ResourceList
        expanded={searching}
        groups={groupExtensions(extensions, onToggleExtension, t)}
        icon={<ExtensionIcon />}
        testId="extensions-list"
        onOpen={onSelect}
      />
    );

  return (
    <>
      {selected ? (
        <ExtensionDetail
          commandCompatibility={commandCompatibility}
          selected={selected}
          workspace={workspace}
          onOpenExtensionFolder={onOpenExtensionFolder}
          onSelect={onSelect}
          onToggleExtension={onToggleExtension}
        />
      ) : null}
      <div hidden={Boolean(selected)}>{list}</div>
    </>
  );
}

function ExtensionDetail({
  selected,
  workspace,
  commandCompatibility,
  onSelect,
  onToggleExtension,
  onOpenExtensionFolder,
}: Omit<ExtensionsTabProps, "extensions" | "searching" | "selected"> & {
  readonly selected: RuntimeExtensionRecord;
}) {
  const { t } = useTranslation();
  const copy = extensionCopy(selected, t);
  const hasFolder = isFolderExtension(selected);
  const compatibilityRecords = commandCompatibility
    .filter((record) => record.extensionPath === selected.path)
    .sort((left, right) => left.commandName.localeCompare(right.commandName));
  return (
    <ResourceDetail
      actions={
        hasFolder ? (
          <button
            className="button button--secondary"
            type="button"
            onClick={() => onOpenExtensionFolder(selected.path)}
          >
            {t("extensions.openFolder")}
          </button>
        ) : null
      }
      backLabel={t("extensions.allExtensions")}
      enabled={selected.enabled}
      icon={<ExtensionIcon />}
      subtitle={selected.sourceInfo.source}
      title={copy.title}
      onBack={() => onSelect(undefined)}
      onToggle={
        onToggleExtension && isToggleableExtension(selected)
          ? (enabled) => onToggleExtension(selected.path, enabled)
          : undefined
      }
    >
      {copy.description ? <p className="resource-detail__description">{copy.description}</p> : null}
      <SettingsGroup>
        <SettingsRow
          title={t("extensions.source")}
          description={
            isPiAddonExtension(selected)
              ? t("extensions.source.piAddon")
              : selected.sourceInfo.origin === "package"
                ? t("extensions.source.package")
                : t("extensions.source.file")
          }
        >
          <span className="settings-row__value">
            {translateGroupLabel(t, extensionGroupLabel(selected))}
          </span>
        </SettingsRow>
        {isJarvisBuiltinExtension(selected) || isPiAddonExtension(selected) ? null : (
          <SettingsRow title={t("extensions.location")}>
            <code className="resource-detail__code" title={selected.path}>
              {displayPath(selected.path, workspace.path)}
            </code>
          </SettingsRow>
        )}
      </SettingsGroup>
      <ExtensionContributionSection
        title={t("extensions.tools")}
        items={selected.tools.map((tool) => tool.name)}
      />
      {selected.commands.length > 0 ? (
        <ExtensionCompatibilitySection
          commands={selected.commands}
          compatibilityRecords={compatibilityRecords}
        />
      ) : null}
      <ExtensionContributionSection title={t("extensions.flags")} items={selected.flags} />
      <ExtensionContributionSection title={t("extensions.shortcuts")} items={selected.shortcuts} />
      <ExtensionDiagnostics diagnostics={selected.diagnostics} />
    </ResourceDetail>
  );
}

function groupExtensions(
  extensions: readonly RuntimeExtensionRecord[],
  onToggleExtension: ((path: string, enabled: boolean) => void) | undefined,
  t: Translate,
): readonly ResourceListGroup[] {
  return GROUP_ORDER.map((label) => ({
    label,
    items: extensions
      .filter((extension) => extensionGroupLabel(extension) === label)
      .map((extension) => ({
        id: extension.path,
        title: extensionCopy(extension, t).title,
        description: describeExtension(extension, t),
        enabled: extension.enabled,
        onToggle:
          onToggleExtension && isToggleableExtension(extension)
            ? (enabled: boolean) => onToggleExtension(extension.path, enabled)
            : undefined,
      })),
  })).filter((group) => group.items.length > 0);
}

/** One line for the list: the extension's own description, else what it contributes. */
function describeExtension(extension: RuntimeExtensionRecord, t: Translate): string {
  const { description } = extensionCopy(extension, t);
  if (description) return description;
  const counts = [
    [extension.tools.length, "extensions.count.tools"],
    [extension.commands.length, "extensions.count.commands"],
    [extension.diagnostics.length, "extensions.count.issues"],
  ] as const;
  const parts = counts.flatMap(([count, key]) => (count === 0 ? [] : [t(key, { count })]));
  return parts.length > 0 ? parts.join(" · ") : extension.sourceInfo.source;
}

function isFolderExtension(extension: RuntimeExtensionRecord): boolean {
  return (
    !isPiAddonExtension(extension) &&
    (extension.sourceInfo.scope === "project" || extension.sourceInfo.scope === "user")
  );
}

function isToggleableExtension(extension: RuntimeExtensionRecord): boolean {
  return (
    isFolderExtension(extension) ||
    isPiAddonExtension(extension) ||
    isJarvisBuiltinExtension(extension)
  );
}

function ExtensionContributionSection({
  title,
  items,
}: {
  readonly title: string;
  readonly items: readonly string[];
}) {
  if (items.length === 0) return null;
  return (
    <SettingsGroup title={title}>
      <div className="resource-detail__tokens">
        {items.map((item) => (
          <code className="resource-detail__token" key={item}>
            {item}
          </code>
        ))}
      </div>
    </SettingsGroup>
  );
}

function ExtensionDiagnostics({
  diagnostics,
}: {
  readonly diagnostics: RuntimeExtensionRecord["diagnostics"];
}) {
  const { t } = useTranslation();
  if (diagnostics.length === 0) return null;
  return (
    <SettingsGroup title={t("extensions.diagnostics")}>
      {diagnostics.map((diagnostic, index) => (
        <div
          className={`activity-item activity-item--${diagnostic.type === "error" ? "error" : "info"}`}
          key={`${diagnostic.message}:${index}`}
        >
          <div className="activity-item__text">{diagnostic.message}</div>
          {diagnostic.path ? <div className="activity-item__meta">{diagnostic.path}</div> : null}
        </div>
      ))}
    </SettingsGroup>
  );
}

function ExtensionCompatibilitySection({
  commands,
  compatibilityRecords,
}: {
  readonly commands: readonly string[];
  readonly compatibilityRecords: readonly ExtensionCommandCompatibilityRecord[];
}) {
  const { t } = useTranslation();
  const supported = compatibilityRecords.filter((record) => record.status === "supported");
  const terminalOnly = compatibilityRecords.filter((record) => record.status === "terminal-only");
  const unknown = commands.filter((commandName) =>
    compatibilityRecords.every(
      (record) =>
        record.commandName !== commandName && !record.commandName.startsWith(`${commandName}:`),
    ),
  );

  return (
    <SettingsGroup
      title={t("extensions.commands")}
      description={t("extensions.commands.description")}
    >
      <div className="resource-detail__tokens">
        {supported.map((record) => (
          <code className="resource-detail__token" key={`supported:${record.commandName}`}>
            {t("extensions.command.supported", { command: record.commandName })}
          </code>
        ))}
        {terminalOnly.map((record) => (
          <code
            className="resource-detail__token resource-detail__token--warning"
            key={`terminal:${record.commandName}`}
          >
            {t("extensions.command.terminalOnly", { command: record.commandName })}
          </code>
        ))}
        {unknown.map((commandName) => (
          <code className="resource-detail__token" key={`unknown:${commandName}`}>
            {t("extensions.command.unknown", { command: commandName })}
          </code>
        ))}
      </div>
    </SettingsGroup>
  );
}
