import type { RuntimeSkillRecord } from "@jarvis/session-driver/runtime-types";
import type { WorkspaceRecord } from "../../../contracts/desktop-state";
import { useTranslation } from "../../i18n";
import { titleCase } from "../../lib/string-utils";
import { SkillIcon } from "../../ui/icons";
import { SettingsGroup, SettingsRow } from "../settings/settings-utils";
import { sourceScopeGroupLabel } from "./extension-display";
import { displayPath, ResourceDetail } from "./resource-detail";
import {
  ResourceEmptyState,
  ResourceList,
  translateGroupLabel,
  type ResourceListGroup,
} from "./resource-list";

const GROUP_ORDER = ["Workspace", "User", "This session"];

interface SkillsTabProps {
  readonly workspace: WorkspaceRecord;
  readonly skills: readonly RuntimeSkillRecord[];
  readonly searching: boolean;
  /** The skill whose detail page is open, looked up in the unfiltered list. */
  readonly selected?: RuntimeSkillRecord;
  readonly onSelect: (filePath: string | undefined) => void;
  readonly onToggleSkill?: (filePath: string, enabled: boolean) => void;
  readonly onOpenSkillFolder: (filePath: string) => void;
  readonly onTrySkill: (skill: RuntimeSkillRecord) => void;
}

export function SkillsTab({
  workspace,
  skills,
  searching,
  selected,
  onSelect,
  onToggleSkill,
  onOpenSkillFolder,
  onTrySkill,
}: SkillsTabProps) {
  const { t } = useTranslation();
  // The list stays mounted under an open detail so expanded groups, scroll and focus survive.
  const list =
    skills.length === 0 ? (
      <ResourceEmptyState
        title={searching ? t("extensions.skills.empty.noMatch") : t("extensions.skills.empty.none")}
        body={
          searching
            ? t("extensions.skills.empty.noMatchBody")
            : t("extensions.skills.empty.noneBody")
        }
      />
    ) : (
      <ResourceList
        expanded={searching}
        groups={groupSkills(skills, onToggleSkill)}
        icon={<SkillIcon />}
        testId="skills-list"
        onOpen={onSelect}
      />
    );

  return (
    <>
      {selected ? (
        <ResourceDetail
          actions={
            <>
              <button
                className="button button--secondary"
                type="button"
                onClick={() => onOpenSkillFolder(selected.filePath)}
              >
                {t("extensions.openFolder")}
              </button>
              <button
                className="button button--primary"
                type="button"
                onClick={() => onTrySkill(selected)}
              >
                {t("extensions.skills.try")}
              </button>
            </>
          }
          backLabel={t("extensions.skills.all")}
          enabled={selected.enabled}
          icon={<SkillIcon />}
          subtitle={selected.slashCommand}
          title={titleCase(selected.name)}
          onBack={() => onSelect(undefined)}
          {...(onToggleSkill
            ? { onToggle: (enabled: boolean) => onToggleSkill(selected.filePath, enabled) }
            : {})}
        >
          <p className="resource-detail__description">{selected.description}</p>
          <SettingsGroup>
            <SettingsRow
              title={t("extensions.skills.slashCommand")}
              description={t("extensions.skills.slashCommand.description")}
            >
              <code className="resource-detail__code">{selected.slashCommand}</code>
            </SettingsRow>
            <SettingsRow
              title={t("extensions.skills.modelInvocation")}
              description={
                selected.disableModelInvocation
                  ? t("extensions.skills.modelInvocation.manual")
                  : t("extensions.skills.modelInvocation.automatic")
              }
            >
              <span className="settings-row__value">
                {selected.disableModelInvocation
                  ? t("extensions.skills.slashCommandOnly")
                  : t("extensions.skills.automatic")}
              </span>
            </SettingsRow>
            <SettingsRow
              title={t("extensions.location")}
              description={translateGroupLabel(t, sourceScopeGroupLabel(selected.scope))}
            >
              <code className="resource-detail__code" title={selected.filePath}>
                {displayPath(selected.filePath, workspace.path)}
              </code>
            </SettingsRow>
          </SettingsGroup>
        </ResourceDetail>
      ) : null}
      <div hidden={Boolean(selected)}>{list}</div>
    </>
  );
}

function groupSkills(
  skills: readonly RuntimeSkillRecord[],
  onToggleSkill: ((filePath: string, enabled: boolean) => void) | undefined,
): readonly ResourceListGroup[] {
  return GROUP_ORDER.map((label) => ({
    label,
    items: skills
      .filter((skill) => sourceScopeGroupLabel(skill.scope) === label)
      .map((skill) => ({
        id: skill.filePath,
        title: titleCase(skill.name),
        description: skill.description,
        enabled: skill.enabled,
        onToggle: onToggleSkill
          ? (enabled: boolean) => onToggleSkill(skill.filePath, enabled)
          : undefined,
      })),
  })).filter((group) => group.items.length > 0);
}
