import { useTranslation, type MessageKey } from "../../i18n";
import {
  ADMINISTERED_SETTINGS,
  EGRESS_MODES,
  defaultModelChoices,
  egressMode,
  getPath,
  isRecord,
  llmModels,
  modelPatternSuggestions,
  positiveIntegerInput,
  setPath,
  settingPolicy,
  stringList,
  withSettingPolicy,
  type AdministeredSetting,
  type EgressMode,
  type LlmModelEntry,
  type RawConfig,
  type SettingPolicy,
} from "./app-config-model";
import { ConfigChipList, ConfigTextField, ConfigTiles } from "./app-config-fields";
import { SettingsSegmented, SettingsSwitch } from "./settings-controls";
import { SettingsGroup, SettingsRow } from "./settings-utils";

const EGRESS_COPY: Record<EgressMode, { title: MessageKey; description: MessageKey }> = {
  intranet: {
    title: "configForm.egress.intranet",
    description: "configForm.egress.intranet.description",
  },
  allowlist: {
    title: "configForm.egress.allowlist",
    description: "configForm.egress.allowlist.description",
  },
  "deny-all": {
    title: "configForm.egress.denyAll",
    description: "configForm.egress.denyAll.description",
  },
  open: { title: "configForm.egress.open", description: "configForm.egress.open.description" },
};

const SETTING_COPY: Record<AdministeredSetting, { title: MessageKey; description: MessageKey }> = {
  "network.internet": {
    title: "application.setting.internet.title",
    description: "configForm.setting.internet.description",
  },
  "traces.internet.upload": {
    title: "application.setting.tracesUpload.title",
    description: "configForm.setting.tracesUpload.description",
  },
};

type Update = (next: RawConfig) => void;

/**
 * The local configuration as a form (issue #43): each option with a short description and the
 * control that fits it. It edits the parsed file, so fields it does not show are kept.
 */
export function AppConfigForm({
  config,
  onChange,
}: {
  readonly config: RawConfig;
  readonly onChange: Update;
}) {
  return (
    <>
      <NetworkGroup config={config} onChange={onChange} />
      <PromptGroup config={config} onChange={onChange} />
      <FeaturesGroup config={config} onChange={onChange} />
      <GatewayGroup config={config} onChange={onChange} />
      <ModelsGroup config={config} onChange={onChange} />
      <AuthGroup config={config} onChange={onChange} />
      <AdministeredGroup config={config} onChange={onChange} />
      <TracesGroup config={config} onChange={onChange} />
    </>
  );
}

function NetworkGroup({
  config,
  onChange,
}: {
  readonly config: RawConfig;
  readonly onChange: Update;
}) {
  const { t } = useTranslation();
  const mode = egressMode(config);
  return (
    <SettingsGroup
      title={t("configForm.network.title")}
      description={t("configForm.network.description")}
    >
      <div className="settings-row config-block">
        <ConfigTiles
          label={t("configForm.network.mode")}
          options={EGRESS_MODES.map((value) => ({
            value,
            title: t(EGRESS_COPY[value].title),
            description: t(EGRESS_COPY[value].description),
          }))}
          value={mode}
          onChange={(value) => onChange(setPath(config, ["egress", "mode"], value))}
        />
      </div>
      {mode === "intranet" || mode === "allowlist" ? (
        <div className="settings-row config-block">
          <div className="settings-row__label">
            <div className="settings-row__title">{t("configForm.network.hosts")}</div>
            <div className="settings-row__description">
              {t("configForm.network.hosts.description")}
            </div>
          </div>
          <ConfigChipList
            label={t("configForm.network.hosts")}
            placeholder={t("configForm.network.hosts.placeholder")}
            values={stringList(getPath(config, ["egress", "hosts"]))}
            onChange={(hosts) => onChange(setPath(config, ["egress", "hosts"], hosts))}
          />
        </div>
      ) : null}
    </SettingsGroup>
  );
}

function PromptGroup({
  config,
  onChange,
}: {
  readonly config: RawConfig;
  readonly onChange: Update;
}) {
  const { t } = useTranslation();
  const prompt = getPath(config, ["systemPrompt"]);
  return (
    <SettingsGroup
      title={t("configForm.prompt.title")}
      description={t("configForm.prompt.description")}
    >
      <div className="settings-row config-block">
        <textarea
          aria-label={t("configForm.prompt.title")}
          className="app-config-editor app-config-editor--prose"
          maxLength={64_000}
          placeholder={t("configForm.prompt.placeholder")}
          value={typeof prompt === "string" ? prompt : ""}
          onChange={(event) =>
            onChange(setPath(config, ["systemPrompt"], event.target.value || undefined))
          }
        />
      </div>
    </SettingsGroup>
  );
}

function GatewayGroup({
  config,
  onChange,
}: {
  readonly config: RawConfig;
  readonly onChange: Update;
}) {
  const { t } = useTranslation();
  const llm = getPath(config, ["llm"]);
  const enabled = isRecord(llm);
  const text = (key: string) => {
    const value = getPath(config, ["llm", key]);
    return typeof value === "string" ? value : undefined;
  };
  const models = llmModels(config);
  const setModels = (next: readonly LlmModelEntry[]) =>
    onChange(setPath(config, ["llm", "models"], next));
  const apiKey = text("apiKey");
  return (
    <SettingsGroup
      title={t("configForm.gateway.title")}
      description={t("configForm.gateway.description")}
    >
      <SettingsRow
        title={t("configForm.gateway.enabled")}
        description={t("configForm.gateway.enabled.description")}
      >
        <SettingsSwitch
          label={t("configForm.gateway.enabled")}
          checked={enabled}
          onChange={(checked) =>
            onChange(
              setPath(
                config,
                ["llm"],
                checked ? { providerId: "agence", baseUrl: "", models: [{ id: "" }] } : undefined,
              ),
            )
          }
        />
      </SettingsRow>
      {enabled ? (
        <>
          <SettingsRow
            title={t("configForm.gateway.baseUrl")}
            description={t("configForm.gateway.baseUrl.description")}
          >
            <ConfigTextField
              label={t("configForm.gateway.baseUrl")}
              placeholder="https://llm.agence.fr/v1"
              type="url"
              value={text("baseUrl")}
              onChange={(value) => onChange(setPath(config, ["llm", "baseUrl"], value ?? ""))}
            />
          </SettingsRow>
          <SettingsRow
            title={t("configForm.gateway.providerId")}
            description={t("configForm.gateway.providerId.description")}
          >
            <ConfigTextField
              label={t("configForm.gateway.providerId")}
              placeholder="agence"
              value={text("providerId")}
              onChange={(value) => onChange(setPath(config, ["llm", "providerId"], value))}
            />
          </SettingsRow>
          <SettingsRow
            title={t("configForm.gateway.apiKey")}
            description={
              apiKey && !apiKey.startsWith("$")
                ? t("configForm.gateway.apiKey.plain")
                : t("configForm.gateway.apiKey.description")
            }
          >
            <ConfigTextField
              label={t("configForm.gateway.apiKey")}
              placeholder="$JARVIS_LLM_API_KEY"
              value={apiKey}
              onChange={(value) => onChange(setPath(config, ["llm", "apiKey"], value))}
            />
          </SettingsRow>
          <div className="settings-row config-block">
            <div className="settings-row__label">
              <div className="settings-row__title">{t("configForm.gateway.models")}</div>
              <div className="settings-row__description">
                {t("configForm.gateway.models.description")}
              </div>
            </div>
            {models.map((model, index) => (
              <ModelCard
                index={index}
                key={index}
                model={model}
                onChange={(next) =>
                  setModels(models.map((entry, i) => (i === index ? next : entry)))
                }
                onRemove={() => setModels(models.filter((_, i) => i !== index))}
              />
            ))}
            <button
              className="button button--secondary"
              type="button"
              onClick={() => setModels([...models, { id: "" }])}
            >
              {t("configForm.gateway.addModel")}
            </button>
          </div>
        </>
      ) : null}
    </SettingsGroup>
  );
}

function ModelCard({
  index,
  model,
  onChange,
  onRemove,
}: {
  readonly index: number;
  readonly model: LlmModelEntry;
  readonly onChange: (model: LlmModelEntry) => void;
  readonly onRemove: () => void;
}) {
  const { t } = useTranslation();
  const set = (key: keyof LlmModelEntry, value: unknown) => {
    const next: Record<string, unknown> = { ...model, [key]: value };
    if (value === undefined || value === false) delete next[key];
    onChange(next as unknown as LlmModelEntry);
  };
  const n = index + 1;
  return (
    <div className="config-model" aria-label={t("configForm.model.card", { n })} role="group">
      <ConfigTextField
        label={t("configForm.model.id", { n })}
        placeholder={t("configForm.model.id.placeholder")}
        value={model.id || undefined}
        onChange={(value) => set("id", value ?? "")}
      />
      <ConfigTextField
        label={t("configForm.model.label", { n })}
        placeholder={t("configForm.model.label.placeholder")}
        value={model.label}
        onChange={(value) => set("label", value)}
      />
      <ConfigTextField
        label={t("configForm.model.contextWindow", { n })}
        placeholder={t("configForm.model.contextWindow.placeholder")}
        type="number"
        value={model.contextWindow?.toString()}
        onChange={(value) => set("contextWindow", positiveIntegerInput(value ?? ""))}
      />
      <ConfigTextField
        label={t("configForm.model.maxOutputTokens", { n })}
        placeholder={t("configForm.model.maxOutputTokens.placeholder")}
        type="number"
        value={model.maxOutputTokens?.toString()}
        onChange={(value) => set("maxOutputTokens", positiveIntegerInput(value ?? ""))}
      />
      <label className="config-model__flag">
        <SettingsSwitch
          label={t("configForm.model.reasoning", { n })}
          checked={model.reasoning === true}
          onChange={(checked) => set("reasoning", checked)}
        />
        {t("configForm.model.reasoning.short")}
      </label>
      <label className="config-model__flag">
        <SettingsSwitch
          label={t("configForm.model.images", { n })}
          checked={model.images === true}
          onChange={(checked) => set("images", checked)}
        />
        {t("configForm.model.images.short")}
      </label>
      <button
        aria-label={t("configForm.model.remove", { n })}
        className="button button--secondary"
        type="button"
        onClick={onRemove}
      >
        {t("settings.common.remove")}
      </button>
    </div>
  );
}

function ModelsGroup({
  config,
  onChange,
}: {
  readonly config: RawConfig;
  readonly onChange: Update;
}) {
  const { t } = useTranslation();
  const restricted = isRecord(getPath(config, ["models"]));
  const suggestions = modelPatternSuggestions(config);
  const allowed = stringList(getPath(config, ["models", "allowed"]));
  const current = getPath(config, ["models", "default"]);
  const choices = defaultModelChoices(config);
  return (
    <SettingsGroup
      title={t("configForm.models.title")}
      description={t("configForm.models.description")}
    >
      <SettingsRow
        title={t("configForm.models.restrict")}
        description={t("configForm.models.restrict.description")}
      >
        <SettingsSwitch
          label={t("configForm.models.restrict")}
          checked={restricted}
          onChange={(checked) =>
            onChange(
              setPath(
                config,
                ["models"],
                checked ? { allowed: suggestions.slice(0, 1) } : undefined,
              ),
            )
          }
        />
      </SettingsRow>
      {restricted ? (
        <>
          <div className="settings-row config-block">
            <div className="settings-row__label">
              <div className="settings-row__title">{t("configForm.models.allowed")}</div>
              <div className="settings-row__description">
                {t("configForm.models.allowed.description")}
              </div>
            </div>
            <ConfigChipList
              label={t("configForm.models.allowed")}
              placeholder={t("configForm.models.allowed.placeholder")}
              suggestions={suggestions}
              values={allowed}
              onChange={(next) => {
                let updated = setPath(config, ["models", "allowed"], next);
                const def = getPath(updated, ["models", "default"]);
                if (typeof def === "string" && !defaultModelChoices(updated).includes(def)) {
                  updated = setPath(updated, ["models", "default"], undefined);
                }
                onChange(updated);
              }}
            />
          </div>
          <SettingsRow
            title={t("configForm.models.default")}
            description={t("configForm.models.default.description")}
          >
            <select
              aria-label={t("configForm.models.default")}
              className="settings-text-input"
              value={typeof current === "string" ? current : ""}
              onChange={(event) =>
                onChange(setPath(config, ["models", "default"], event.target.value || undefined))
              }
            >
              <option value="">{t("configForm.models.default.none")}</option>
              {choices.map((choice) => (
                <option key={choice} value={choice}>
                  {choice}
                </option>
              ))}
            </select>
          </SettingsRow>
        </>
      ) : null}
    </SettingsGroup>
  );
}

function AdministeredGroup({
  config,
  onChange,
}: {
  readonly config: RawConfig;
  readonly onChange: Update;
}) {
  const { t } = useTranslation();
  return (
    <SettingsGroup
      title={t("configForm.settings.title")}
      description={t("configForm.settings.description")}
    >
      {ADMINISTERED_SETTINGS.map((key) => {
        const policy = settingPolicy(config, key);
        const title = t(SETTING_COPY[key].title);
        const set = (next: SettingPolicy) => onChange(withSettingPolicy(config, key, next));
        return (
          <div className="settings-row config-setting" key={key}>
            <div className="settings-row__label">
              <div className="settings-row__title">{title}</div>
              <div className="settings-row__description">{t(SETTING_COPY[key].description)}</div>
            </div>
            <div className="config-setting__controls">
              <SettingsSegmented
                label={t("configForm.settings.policy", { setting: title })}
                options={[
                  { value: "none", label: t("configForm.settings.none") },
                  { value: "default", label: t("configForm.settings.default") },
                  { value: "imposed", label: t("configForm.settings.imposed") },
                ]}
                value={policy.kind}
                onChange={(kind) => {
                  const value = policy.kind === "none" ? false : policy.value;
                  set(
                    kind === "none"
                      ? { kind }
                      : kind === "imposed"
                        ? { kind, value }
                        : { kind, value, locked: false },
                  );
                }}
              />
              {policy.kind !== "none" ? (
                <label className="config-model__flag">
                  <SettingsSwitch
                    label={t("configForm.settings.value", { setting: title })}
                    checked={policy.value}
                    onChange={(value) => set({ ...policy, value })}
                  />
                  {t("configForm.settings.enabled")}
                </label>
              ) : null}
              {policy.kind === "default" ? (
                <label className="config-model__flag">
                  <SettingsSwitch
                    label={t("configForm.settings.locked", { setting: title })}
                    checked={policy.locked}
                    onChange={(locked) => set({ ...policy, locked })}
                  />
                  {t("configForm.settings.lockedShort")}
                </label>
              ) : null}
            </div>
          </div>
        );
      })}
    </SettingsGroup>
  );
}

function TracesGroup({
  config,
  onChange,
}: {
  readonly config: RawConfig;
  readonly onChange: Update;
}) {
  const { t } = useTranslation();
  const url = getPath(config, ["traces", "url"]);
  return (
    <SettingsGroup title={t("configForm.traces.title")}>
      <SettingsRow
        title={t("configForm.traces.url")}
        description={t("configForm.traces.url.description")}
      >
        <ConfigTextField
          label={t("configForm.traces.url")}
          placeholder="https://traces.agence.fr/jarvis"
          type="url"
          value={typeof url === "string" ? url : undefined}
          onChange={(value) => onChange(setPath(config, ["traces", "url"], value))}
        />
      </SettingsRow>
    </SettingsGroup>
  );
}

interface ProviderEntry {
  readonly id?: string;
  readonly label?: string;
  readonly issuer?: string;
  readonly clientId?: string;
  readonly adminRole?: string;
}

/** Identity providers (issue #16): with at least one, Jarvis asks the user to sign in. */
function AuthGroup({
  config,
  onChange,
}: {
  readonly config: RawConfig;
  readonly onChange: Update;
}) {
  const { t } = useTranslation();
  const raw = getPath(config, ["auth", "providers"]);
  const providers: ProviderEntry[] = Array.isArray(raw) ? raw.filter(isRecord) : [];
  const setProviders = (next: readonly ProviderEntry[]) =>
    onChange(setPath(config, ["auth"], next.length > 0 ? { providers: next } : undefined));
  const fields: readonly { key: keyof ProviderEntry; label: MessageKey; placeholder: string }[] = [
    { key: "label", label: "configForm.auth.label", placeholder: "Agence" },
    { key: "id", label: "configForm.auth.id", placeholder: "agence" },
    {
      key: "issuer",
      label: "configForm.auth.issuer",
      placeholder: "https://sso.agence.fr/realms/agence",
    },
    { key: "clientId", label: "configForm.auth.clientId", placeholder: "jarvis-desktop" },
    { key: "adminRole", label: "configForm.auth.adminRole", placeholder: "jarvis-admin" },
  ];
  return (
    <SettingsGroup
      title={t("configForm.auth.title")}
      description={t("configForm.auth.description")}
    >
      <div className="settings-row config-block">
        {providers.length === 0 ? (
          <div className="settings-row__description">{t("configForm.auth.none")}</div>
        ) : null}
        {providers.map((provider, index) => {
          const n = index + 1;
          return (
            <div
              className="config-model"
              key={index}
              role="group"
              aria-label={t("configForm.auth.card", { n })}
            >
              {fields.map((field) => (
                <ConfigTextField
                  key={field.key}
                  label={`${t(field.label)} ${n}`}
                  placeholder={field.placeholder}
                  type={field.key === "issuer" ? "url" : "text"}
                  value={provider[field.key]}
                  onChange={(value) =>
                    setProviders(
                      providers.map((entry, i) => {
                        if (i !== index) return entry;
                        const next: Record<string, unknown> = { ...entry, [field.key]: value };
                        if (value === undefined) delete next[field.key];
                        return next as ProviderEntry;
                      }),
                    )
                  }
                />
              ))}
              <button
                aria-label={t("configForm.auth.remove", { n })}
                className="button button--secondary"
                type="button"
                onClick={() => setProviders(providers.filter((_, i) => i !== index))}
              >
                {t("settings.common.remove")}
              </button>
            </div>
          );
        })}
        <button
          className="button button--secondary"
          type="button"
          onClick={() => setProviders([...providers, { clientId: "jarvis-desktop" }])}
        >
          {t("configForm.auth.add")}
        </button>
      </div>
    </SettingsGroup>
  );
}

/** Developer mode (issue #4): the terminal, the git review, worktrees and extensions. */
function FeaturesGroup({
  config,
  onChange,
}: {
  readonly config: RawConfig;
  readonly onChange: Update;
}) {
  const { t } = useTranslation();
  return (
    <SettingsGroup title={t("configForm.features.title")}>
      <SettingsRow
        title={t("configForm.features.developerMode")}
        description={t("configForm.features.developerMode.description")}
      >
        <SettingsSwitch
          label={t("configForm.features.developerMode")}
          checked={getPath(config, ["features", "developerMode"]) === true}
          onChange={(checked) =>
            onChange(setPath(config, ["features", "developerMode"], checked ? true : undefined))
          }
        />
      </SettingsRow>
    </SettingsGroup>
  );
}
