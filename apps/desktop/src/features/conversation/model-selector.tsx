import { useTranslation } from "../../i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import type { RuntimeSnapshot } from "@jarvis/session-driver/runtime-types";
import {
  buildModelOptions,
  THINKING_OPTIONS,
  type ComposerModelOption,
  thinkingOptionCopy,
} from "./composer-commands";
import {
  modelKey,
  recordRecentModel,
  toggleFavoriteModel,
  useModelPreferences,
} from "./model-preferences";

interface ModelSelectorProps {
  readonly runtime: RuntimeSnapshot | undefined;
  readonly provider: string | undefined;
  readonly modelId: string | undefined;
  readonly thinkingLevel: string | undefined;
  readonly disabled?: boolean;
  readonly dropdownPlacement?: "above" | "below";
  readonly showEmptyModelControl?: boolean;
  readonly unselectedModelLabel?: string;
  readonly emptyModelLabel?: string;
  readonly emptyModelTitle?: string;
  readonly onSetModel: (provider: string, modelId: string) => void;
  readonly onSetThinking: (level: string) => void;
}

type OpenDropdown = "none" | "model" | "thinking";

/** Catalog keys of pi's thinking levels; an unknown level shows as is. */
const THINKING_LABEL_KEYS = {
  off: "composer.thinking.off",
  minimal: "composer.thinking.minimal",
  low: "composer.thinking.low",
  medium: "composer.thinking.medium",
  high: "composer.thinking.high",
  xhigh: "composer.thinking.xhigh",
  max: "composer.thinking.max",
} as const;

export function ModelSelector({
  runtime,
  provider,
  modelId,
  thinkingLevel,
  disabled,
  dropdownPlacement = "above",
  showEmptyModelControl = false,
  unselectedModelLabel,
  emptyModelLabel,
  emptyModelTitle,
  onSetModel,
  onSetThinking,
}: ModelSelectorProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<OpenDropdown>("none");
  const [modelFilter, setModelFilter] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  const modelOptions = useMemo(() => buildModelOptions(runtime), [runtime]);
  const filteredModels = useMemo(() => {
    if (!modelFilter.trim()) return modelOptions;
    const q = modelFilter.trim().toLowerCase();
    return modelOptions.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.description.toLowerCase().includes(q) ||
        opt.providerId.toLowerCase().includes(q),
    );
  }, [modelOptions, modelFilter]);

  // A gateway can announce thousands of models (issue #65): the menu stays short, search does the rest.
  const shownModels = useMemo(
    () => limitOptions(filteredModels, provider, modelId),
    [filteredModels, provider, modelId],
  );
  const hiddenCount = filteredModels.length - shownModels.length;
  const preferences = useModelPreferences();
  const groupedModels = useMemo(() => {
    const groups = groupByProvider(shownModels);
    // Favorites, then the last ones chosen, above the providers (issue #86); a search lists all.
    if (modelFilter.trim()) return groups;
    const byKey = new Map(
      modelOptions.map((option) => [modelKey(option.providerId, option.modelId), option] as const),
    );
    const pick = (keys: readonly string[]) =>
      keys.flatMap((key) => {
        const option = byKey.get(key);
        return option ? [option] : [];
      });
    const favorites = pick(preferences.favorites);
    const recents = pick(preferences.recents.filter((key) => !preferences.favorites.includes(key)));
    // Each model shows once: a favorite or recent one leaves its provider's list.
    const pinned = new Set([...favorites, ...recents]);
    const rest = groups
      .map((group) => ({ ...group, items: group.items.filter((option) => !pinned.has(option)) }))
      .filter((group) => group.items.length > 0);
    return [
      ...(favorites.length > 0
        ? [{ provider: t("conversation.model.favorites"), items: favorites, id: "favorites" }]
        : []),
      ...(recents.length > 0
        ? [{ provider: t("conversation.model.recents"), items: recents, id: "recents" }]
        : []),
      ...rest,
    ];
  }, [shownModels, modelFilter, modelOptions, preferences, t]);
  const hasAvailableModelOptions = modelOptions.length > 0;
  const selectedModel = runtime?.models.find(
    (model) => model.providerId === provider && model.modelId === modelId,
  );
  // An unset preference means Pi chooses its default, not that reasoning is unavailable.
  const showThinkingControl = Boolean(thinkingLevel) || selectedModel?.reasoning === true;
  const hasModelControl = Boolean(provider && modelId) || hasAvailableModelOptions;
  const shouldRenderModelControl = hasModelControl || showEmptyModelControl;
  const modelBadgeLabel =
    provider && modelId
      ? (selectedModel?.label ?? modelId)
      : hasAvailableModelOptions
        ? (unselectedModelLabel ?? t("conversation.model.choose"))
        : (emptyModelLabel ?? t("conversation.model.choose"));
  const noMatchingModels =
    hasAvailableModelOptions && modelFilter.trim().length > 0 && groupedModels.length === 0;

  useEffect(() => {
    if (open === "none") {
      setModelFilter("");
      return undefined;
    }

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen("none");
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen("none");
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  if (!shouldRenderModelControl && !thinkingLevel) {
    return null;
  }

  return (
    <span className="model-selector" ref={containerRef}>
      {shouldRenderModelControl ? (
        <span className="model-selector__anchor">
          <button
            aria-label={
              provider && modelId ? `${modelBadgeLabel} (${provider}:${modelId})` : undefined
            }
            className="model-selector__badge"
            title={provider && modelId ? `${provider}:${modelId}` : undefined}
            type="button"
            disabled={disabled}
            onClick={() => setOpen(open === "model" ? "none" : "model")}
          >
            {modelBadgeLabel}
          </button>
          {open === "model" ? (
            <div
              className={`model-selector__dropdown ${dropdownPlacement === "below" ? "model-selector__dropdown--below" : ""}`}
              onWheel={(event) => event.stopPropagation()}
            >
              <div className="model-selector__filter">
                <input
                  className="model-selector__filter-input"
                  placeholder={t("conversation.model.filter")}
                  value={modelFilter}
                  onChange={(e) => setModelFilter(e.target.value)}
                  autoFocus
                />
              </div>
              {groupedModels.map((group) => (
                <div key={group.id ?? group.provider} data-model-group={group.id ?? "provider"}>
                  <div className="model-selector__group-title">{group.provider}</div>
                  {group.items.map((option) => {
                    const isActive = option.providerId === provider && option.modelId === modelId;
                    const key = modelKey(option.providerId, option.modelId);
                    const favorite = preferences.favorites.includes(key);
                    return (
                      <div className="model-selector__row" key={key}>
                        <button
                          className={`model-selector__item${isActive ? " model-selector__item--active" : ""}`}
                          type="button"
                          onClick={() => {
                            if (!isActive) {
                              recordRecentModel(key);
                              onSetModel(option.providerId, option.modelId);
                            }
                            setOpen("none");
                          }}
                        >
                          <span className="model-selector__item-label">{option.label}</span>
                          {isActive ? (
                            <span className="model-selector__item-meta">
                              {t("conversation.model.active")}
                            </span>
                          ) : null}
                        </button>
                        <button
                          aria-label={t(
                            favorite
                              ? "conversation.model.unfavorite"
                              : "conversation.model.favorite",
                          )}
                          title={t(
                            favorite
                              ? "conversation.model.unfavorite"
                              : "conversation.model.favorite",
                          )}
                          aria-pressed={favorite}
                          className={`model-selector__star${favorite ? " model-selector__star--on" : ""}`}
                          type="button"
                          onClick={() => toggleFavoriteModel(key)}
                        >
                          {favorite ? "★" : "☆"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
              {hiddenCount > 0 ? (
                <div className="model-selector__empty">
                  {t("models.pickerMore", { count: hiddenCount })}
                </div>
              ) : null}
              {groupedModels.length === 0 ? (
                <>
                  <div className="model-selector__group-title">
                    {noMatchingModels
                      ? t("conversation.model.noMatch")
                      : (emptyModelTitle ?? t("onboarding.noModels"))}
                  </div>
                  {noMatchingModels ? (
                    <div className="model-selector__empty">
                      {t("conversation.model.tryDifferentFilter")}
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
        </span>
      ) : null}
      {showThinkingControl ? (
        <span className="model-selector__anchor">
          <button
            className="model-selector__badge"
            type="button"
            aria-label={t("conversation.model.thinkingLevel")}
            disabled={disabled}
            onClick={() => setOpen(open === "thinking" ? "none" : "thinking")}
          >
            {thinkingLevel
              ? Object.hasOwn(THINKING_LABEL_KEYS, thinkingLevel)
                ? t(THINKING_LABEL_KEYS[thinkingLevel as keyof typeof THINKING_LABEL_KEYS])
                : thinkingLevel
              : t("composer.thinking")}
          </button>
          {open === "thinking" ? (
            <div
              className={`model-selector__dropdown ${dropdownPlacement === "below" ? "model-selector__dropdown--below" : ""}`}
              onWheel={(event) => event.stopPropagation()}
            >
              <div className="model-selector__group-title">
                {t("conversation.model.thinkingLevelTitle")}
              </div>
              {THINKING_OPTIONS.map((option) => {
                const isActive = option.value === thinkingLevel;
                return (
                  <button
                    className={`model-selector__item${isActive ? " model-selector__item--active" : ""}`}
                    key={option.value}
                    type="button"
                    onClick={() => {
                      if (!isActive) {
                        onSetThinking(option.value);
                      }
                      setOpen("none");
                    }}
                  >
                    <span className="model-selector__item-label">
                      {thinkingOptionCopy(option, t).label}
                    </span>
                    <span className="model-selector__item-meta">
                      {thinkingOptionCopy(option, t).description}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

const MAX_SHOWN = 40;

/** The first options, with the model in use always among them. */
function limitOptions(
  options: readonly ComposerModelOption[],
  provider: string | undefined,
  modelId: string | undefined,
): readonly ComposerModelOption[] {
  if (options.length <= MAX_SHOWN) return options;
  const active = options.find(
    (option) => option.providerId === provider && option.modelId === modelId,
  );
  const first = options.slice(0, MAX_SHOWN);
  return !active || first.includes(active) ? first : [active, ...first.slice(0, MAX_SHOWN - 1)];
}

interface ModelGroup {
  readonly provider: string;
  readonly id?: string;
  readonly items: readonly ComposerModelOption[];
}

function groupByProvider(options: readonly ComposerModelOption[]): readonly ModelGroup[] {
  const groups = new Map<string, ComposerModelOption[]>();
  for (const option of options) {
    const existing = groups.get(option.providerId);
    if (existing) {
      existing.push(option);
    } else {
      groups.set(option.providerId, [option]);
    }
  }
  return Array.from(groups.entries()).map(([provider, items]) => ({ provider, items }));
}
