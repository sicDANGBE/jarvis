import { useState, type ReactNode } from "react";
import type {
  RuntimeModelRecord,
  RuntimeSettingsSnapshot,
  RuntimeSnapshot,
} from "@jarvis/session-driver/runtime-types";
import { useTranslation, type Translate } from "../../i18n";
import { SearchIcon } from "../../ui/icons";
import { SettingsSelect, SettingsSwitch } from "./settings-controls";
import {
  filterModels,
  labelForThinking,
  SettingsGroup,
  SettingsRow,
  THINKING_LEVELS,
} from "./settings-utils";

interface SettingsModelsSectionProps {
  readonly runtime?: RuntimeSnapshot;
  readonly onSetDefaultModel: (provider: string, modelId: string) => void;
  readonly onSetThinkingLevel: (
    thinkingLevel: RuntimeSettingsSnapshot["defaultThinkingLevel"],
  ) => void;
  readonly onSetScopedModelPatterns: (patterns: readonly string[]) => void;
  readonly onOpenProviders: () => void;
}

function thinkingOptions(t: Translate) {
  return THINKING_LEVELS.map((level) => ({ value: level, label: labelForThinking(level, t) }));
}

function modelPattern(model: RuntimeModelRecord): string {
  return `${model.providerId}/${model.modelId}`;
}

/** Cursor's Models page: defaults on top, then one searchable list with a switch per model. */
export function SettingsModelsSection({
  runtime,
  onSetDefaultModel,
  onSetThinkingLevel,
  onSetScopedModelPatterns,
  onOpenProviders,
}: SettingsModelsSectionProps) {
  const { t } = useTranslation();
  const models = runtime?.models ?? [];
  const availableModels = models.filter((model) => model.available);
  const savedPatterns = runtime?.settings.enabledModelPatterns ?? [];
  const enabledModels = availableModels.filter((model) => model.scope !== "off");

  const defaultProvider = runtime?.settings.defaultProvider;
  const defaultModelId = runtime?.settings.defaultModelId;
  const defaultValue =
    defaultProvider && defaultModelId ? `${defaultProvider}:${defaultModelId}` : undefined;
  const defaultIsEnabled = enabledModels.some(
    (model) => model.providerId === defaultProvider && model.modelId === defaultModelId,
  );

  const groups = groupByProvider(availableModels);
  // Saved patterns that match nothing count as unset (issue #64).
  const unset =
    savedPatterns.length === 0 || availableModels.some((model) => model.scope === "all");
  const activePatterns = unset ? explicitPatterns(groups) : savedPatterns;

  const setEnabled = (group: ProviderModels, pattern: string, enabled: boolean) => {
    const everything = providerPattern(group.providerId);
    const base = activePatterns.includes(everything)
      ? [
          ...activePatterns.filter((entry) => entry !== everything),
          ...group.models.map(modelPattern),
        ]
      : activePatterns;
    const next = enabled
      ? [...new Set([...base, pattern])]
      : base.filter((entry) => entry !== pattern);
    if (next.length > 0) onSetScopedModelPatterns(next);
  };

  /** Keeps only the models the user picks from this provider, starting from the default one. */
  const chooseOwn = (group: ProviderModels) => {
    const others = activePatterns.filter((entry) => !entry.startsWith(`${group.providerId}/`));
    const first =
      group.models.find(
        (model) => model.providerId === defaultProvider && model.modelId === defaultModelId,
      ) ?? group.models[0];
    onSetScopedModelPatterns([...others, ...(first ? [modelPattern(first)] : [])]);
  };
  const showAll = (group: ProviderModels) =>
    onSetScopedModelPatterns([
      ...activePatterns.filter((entry) => !entry.startsWith(`${group.providerId}/`)),
      providerPattern(group.providerId),
    ]);

  return (
    <>
      <SettingsGroup>
        <SettingsRow title={t("ui.defaultModel")} description={t("ui.usedForNewThreads")}>
          <SettingsSelect
            label={t("ui.defaultModel")}
            options={enabledModels.map((model) => ({
              value: `${model.providerId}:${model.modelId}`,
              label: `${model.providerName} · ${model.label}`,
            }))}
            value={defaultIsEnabled ? defaultValue : undefined}
            onChange={(value) => {
              const [provider = "", ...modelParts] = value.split(":");
              onSetDefaultModel(provider, modelParts.join(":"));
            }}
          />
        </SettingsRow>
        <SettingsRow
          title={t("ui.reasoning")}
          description={t("ui.defaultReasoningEffortForNewThreads")}
        >
          <SettingsSelect
            label={t("ui.reasoning")}
            options={thinkingOptions(t)}
            value={runtime?.settings.defaultThinkingLevel ?? undefined}
            onChange={onSetThinkingLevel}
          />
        </SettingsRow>
        {defaultValue && !defaultIsEnabled ? (
          <div className="settings-row">
            <span className="settings-warning">
              {t("ui.yourDefaultModelValueValueIsTurnedOffOrItsProviderIs", {
                defaultProvider: defaultProvider ?? "",
                defaultModelId: defaultModelId ?? "",
              })}
            </span>
          </div>
        ) : null}
      </SettingsGroup>

      {savedPatterns.length > 0 && unset && availableModels.length > 0 ? (
        <p className="app-config-message app-config-message--warning" role="status">
          {t("models.staleChoice")}
        </p>
      ) : null}

      <div className="provider-models" data-testid="settings-model-list">
        {groups.length === 0 ? (
          <SettingsGroup>
            <SettingsRow title={t("ui.noConnectedModelsAvailableYetConnectAProviderToAddModels")} />
          </SettingsGroup>
        ) : (
          groups.map((group) => (
            <ProviderModelsCard
              key={group.providerId}
              group={group}
              defaultProvider={defaultProvider}
              defaultModelId={defaultModelId}
              onlyEnabledPattern={activePatterns.length <= 1 ? activePatterns[0] : undefined}
              onSetEnabled={(pattern, enabled) => setEnabled(group, pattern, enabled)}
              onChooseOwn={() => chooseOwn(group)}
              onShowAll={() => showAll(group)}
            />
          ))
        )}
      </div>

      <div>
        <button className="button button--secondary" type="button" onClick={onOpenProviders}>
          {t("models.addProvider")}
        </button>
      </div>
    </>
  );
}

/** From this many models on, a provider is a catalogue: its models are added by search. */
const CATALOGUE_SIZE = 20;
const SEARCH_RESULTS = 20;

interface ProviderModels {
  readonly providerId: string;
  readonly name: string;
  readonly models: readonly RuntimeModelRecord[];
}

function groupByProvider(models: readonly RuntimeModelRecord[]): readonly ProviderModels[] {
  const groups = new Map<string, RuntimeModelRecord[]>();
  for (const model of models) {
    const group = groups.get(model.providerId);
    if (group) group.push(model);
    else groups.set(model.providerId, [model]);
  }
  return [...groups].map(([providerId, entries]) => ({
    providerId,
    name: entries[0]?.providerName ?? providerId,
    models: entries,
  }));
}

/** pi's pattern for every model of a provider, ids with slashes included. */
function providerPattern(providerId: string): string {
  return `${providerId}/**`;
}

/** What "nothing chosen yet" means, written out: catalogues as one pattern, the rest by model. */
function explicitPatterns(groups: readonly ProviderModels[]): readonly string[] {
  return groups.flatMap((group) =>
    group.models.length > CATALOGUE_SIZE
      ? [providerPattern(group.providerId)]
      : group.models.map(modelPattern),
  );
}

function ProviderModelsCard({
  group,
  defaultProvider,
  defaultModelId,
  onlyEnabledPattern,
  onSetEnabled,
  onChooseOwn,
  onShowAll,
}: {
  readonly group: ProviderModels;
  readonly defaultProvider: string | undefined;
  readonly defaultModelId: string | undefined;
  readonly onlyEnabledPattern: string | undefined;
  readonly onSetEnabled: (pattern: string, enabled: boolean) => void;
  readonly onChooseOwn: () => void;
  readonly onShowAll: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const catalogue = group.models.length > CATALOGUE_SIZE;
  const enabled = group.models.filter((model) => model.scope !== "off");
  const unrestricted = enabled.length === group.models.length;
  const rows = catalogue ? (unrestricted ? [] : enabled) : group.models;
  const searching = query.trim().length > 0;
  const results = searching
    ? filterModels(
        group.models.filter((model) => model.scope === "off"),
        query,
      )
    : [];

  const row = (model: RuntimeModelRecord) => {
    const pattern = modelPattern(model);
    const on = model.scope !== "off";
    return (
      <ModelRow
        isDefault={model.providerId === defaultProvider && model.modelId === defaultModelId}
        key={pattern}
        model={model}
      >
        <SettingsSwitch
          checked={on}
          disabled={
            on && (onlyEnabledPattern === pattern || (model.scope === "matched" && !unrestricted))
          }
          label={t("ui.enableValue5", { pattern })}
          onChange={(next) => onSetEnabled(pattern, next)}
        />
      </ModelRow>
    );
  };

  return (
    <section className="settings-section provider-card" data-provider={group.providerId}>
      <div className="settings-section__header">
        <h3 className="settings-section__title">
          {group.name}{" "}
          <span className="resource-list__count">
            {unrestricted
              ? t("models.shown.all", { total: group.models.length })
              : t("models.shown", { enabled: enabled.length, total: group.models.length })}
          </span>
        </h3>
        {catalogue ? (
          <button
            className="button button--secondary"
            type="button"
            onClick={unrestricted ? onChooseOwn : onShowAll}
          >
            {unrestricted ? t("models.choose") : t("models.showAll")}
          </button>
        ) : null}
      </div>
      <div className="settings-group">
        {catalogue && unrestricted ? (
          <div className="settings-row">
            <span className="settings-row__description">{t("models.allShownHint")}</span>
          </div>
        ) : (
          rows.map(row)
        )}
        {catalogue && !unrestricted ? (
          <label className="settings-row provider-card__search">
            <SearchIcon />
            <input
              aria-label={t("models.searchIn", { provider: group.name })}
              placeholder={t("models.searchIn", { provider: group.name })}
              spellCheck={false}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </label>
        ) : null}
        {results.slice(0, SEARCH_RESULTS).map(row)}
        {searching && results.length === 0 ? (
          <div className="settings-row">
            <span className="settings-row__description">{t("models.noResult")}</span>
          </div>
        ) : null}
        {results.length > SEARCH_RESULTS ? (
          <div className="settings-row">
            <span className="settings-row__description">
              {t("models.moreResults", { count: results.length - SEARCH_RESULTS })}
            </span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function ModelRow({
  model,
  isDefault,
  children,
}: {
  readonly model: RuntimeModelRecord;
  readonly isDefault: boolean;
  readonly children?: ReactNode;
}) {
  const { t } = useTranslation();

  return (
    <div className="settings-row model-row">
      <div className="settings-row__label">
        <div className="settings-row__title">
          {model.label}
          {isDefault ? <span className="model-row__badge">{t("ui.default")}</span> : null}
        </div>
        <div className="settings-row__description">
          {model.modelId}
          {model.reasoning ? <span className="model-row__tag">{t("ui.reasoning")}</span> : null}
          {model.supportsImages ? <span className="model-row__tag">{t("ui.images")}</span> : null}
        </div>
      </div>
      {children ? <div className="settings-row__control">{children}</div> : null}
    </div>
  );
}
