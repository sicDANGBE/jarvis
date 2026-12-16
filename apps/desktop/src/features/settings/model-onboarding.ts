import type { RuntimeSnapshot } from "@jarvis/session-driver/runtime-types";
import type { Translate } from "../../i18n";
import { buildModelOptions } from "../conversation/composer-commands";

export type ModelOnboardingSettingsSection = "models" | "providers";

export interface ModelOnboardingNotice {
  readonly title: string;
  readonly description: string;
  readonly actionLabel: string;
  readonly actionSection: ModelOnboardingSettingsSection;
}

export interface ModelOnboardingState {
  readonly hasSelectableModels: boolean;
  readonly requiresModelSelection: boolean;
  readonly unselectedModelLabel: string;
  readonly emptyModelTitle: string;
  readonly emptyModelDescription: string;
  readonly notice?: ModelOnboardingNotice;
}

interface ModelSelectionInput {
  readonly provider: string | undefined;
  readonly modelId: string | undefined;
}

export function deriveModelOnboardingState(
  runtime: RuntimeSnapshot | undefined,
  currentSelection: ModelSelectionInput,
  t: Translate,
): ModelOnboardingState {
  const selectableModels = buildModelOptions(runtime);
  const selectableSet = new Set(
    selectableModels.map((model) => `${model.providerId}:${model.modelId}`),
  );
  const hasSelectableModels = selectableModels.length > 0;
  const connectedProviderCount =
    runtime?.providers.filter((provider) => provider.hasAuth).length ?? 0;
  const settingsDefault = {
    provider: runtime?.settings.defaultProvider,
    modelId: runtime?.settings.defaultModelId,
  };
  const hasDefaultModel = Boolean(settingsDefault.provider && settingsDefault.modelId);
  const defaultModelUsable = isUsableSelection(settingsDefault, selectableSet);
  const hasCurrentSelection = Boolean(currentSelection.provider && currentSelection.modelId);
  const currentSelectionUsable = isUsableSelection(currentSelection, selectableSet);

  if (!hasSelectableModels) {
    return {
      hasSelectableModels: false,
      requiresModelSelection: true,
      unselectedModelLabel: t("onboarding.noModels"),
      emptyModelTitle: t("onboarding.noModels"),
      emptyModelDescription:
        connectedProviderCount > 0
          ? t("onboarding.openModelsHint")
          : t("onboarding.openProvidersHint"),
      notice:
        connectedProviderCount > 0
          ? {
              title: t("onboarding.noModels"),
              description: t("onboarding.allDisabled"),
              actionLabel: t("onboarding.openModels"),
              actionSection: "models",
            }
          : {
              title: t("onboarding.noModels"),
              description: t("onboarding.connectFirst"),
              actionLabel: t("onboarding.openProviders"),
              actionSection: "providers",
            },
    };
  }

  if (hasCurrentSelection && !currentSelectionUsable) {
    return {
      hasSelectableModels: true,
      requiresModelSelection: true,
      unselectedModelLabel: t("onboarding.pick"),
      emptyModelTitle: t("onboarding.noModels"),
      emptyModelDescription: t("onboarding.pickSentence"),
      notice: {
        title: t("onboarding.selectedUnavailable"),
        description: hasDefaultModel
          ? t("onboarding.selectedGoneDefault")
          : t("onboarding.selectedGone"),
        actionLabel: t("onboarding.openModels"),
        actionSection: "models",
      },
    };
  }

  if (!hasDefaultModel) {
    return {
      hasSelectableModels: true,
      requiresModelSelection: !currentSelectionUsable,
      unselectedModelLabel: t("onboarding.pick"),
      emptyModelTitle: t("onboarding.noDefault"),
      emptyModelDescription: t("onboarding.pickSentence"),
      notice: currentSelectionUsable
        ? undefined
        : {
            title: t("onboarding.noDefault"),
            description: t("onboarding.setDefault"),
            actionLabel: t("onboarding.openModels"),
            actionSection: "models",
          },
    };
  }

  if (!defaultModelUsable) {
    const defaultLabel = `${settingsDefault.provider}:${settingsDefault.modelId}`;
    return {
      hasSelectableModels: true,
      requiresModelSelection: !currentSelectionUsable,
      unselectedModelLabel: t("onboarding.pick"),
      emptyModelTitle: t("onboarding.defaultUnavailable"),
      emptyModelDescription: t("onboarding.pickSentence"),
      notice: {
        title: t("onboarding.defaultUnavailable"),
        description: currentSelectionUsable
          ? t("onboarding.defaultGone", { model: defaultLabel })
          : t("onboarding.defaultGoneChoose", { model: defaultLabel }),
        actionLabel: t("onboarding.openModels"),
        actionSection: "models",
      },
    };
  }

  return {
    hasSelectableModels: true,
    requiresModelSelection: false,
    unselectedModelLabel: t("onboarding.pick"),
    emptyModelTitle: t("onboarding.noModels"),
    emptyModelDescription: t("onboarding.pickSentence"),
  };
}

function isUsableSelection(
  selection: ModelSelectionInput,
  selectableSet: ReadonlySet<string>,
): boolean {
  return Boolean(
    selection.provider &&
    selection.modelId &&
    selectableSet.has(`${selection.provider}:${selection.modelId}`),
  );
}
