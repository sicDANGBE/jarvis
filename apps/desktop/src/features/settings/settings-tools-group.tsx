import { useEffect, useState } from "react";

import type { RuntimeSnapshot } from "@jarvis/session-driver/runtime-types";
import type { DesktopToolStatus, SandboxStatus } from "../../../contracts/app-config";
import { toolAllowed } from "../../../contracts/tool-policy";
import { useAppFeatures } from "../../app/app-features";
import { useTranslation, type MessageKey } from "../../i18n";
import { SettingsGroup, SettingsRow } from "./settings-utils";

/** Pi's tools that every session starts with (Pi's DEFAULT_TOOL_NAMES). */
const PI_TOOLS: readonly { readonly name: string; readonly description: MessageKey }[] = [
  { name: "read", description: "tools.pi.read" },
  { name: "bash", description: "tools.pi.bash" },
  { name: "edit", description: "tools.pi.edit" },
  { name: "write", description: "tools.pi.write" },
];

const DESKTOP_COPY: Record<
  DesktopToolStatus["id"],
  { readonly title: MessageKey; readonly description: MessageKey }
> = {
  browser: { title: "tools.desktop.browser", description: "tools.desktop.browserDescription" },
  drawio: { title: "tools.desktop.drawio", description: "tools.desktop.drawioDescription" },
  keyring: { title: "tools.desktop.keyring", description: "tools.desktop.keyringDescription" },
  office: { title: "tools.desktop.office", description: "tools.desktop.officeDescription" },
  git: { title: "tools.desktop.git", description: "tools.desktop.gitDescription" },
};

const SANDBOX_LAYER_KEYS: Record<SandboxStatus["layer"], MessageKey> = {
  landlock: "tools.sandbox.landlock",
  "no-network": "tools.sandbox.noNetwork",
  unavailable: "tools.sandbox.unavailable",
  off: "tools.sandbox.off",
};
const SANDBOX_STATE_KEYS: Record<SandboxStatus["layer"], MessageKey> = {
  landlock: "tools.sandbox.stateStandard",
  "no-network": "tools.sandbox.stateNoNetwork",
  unavailable: "tools.state.missing",
  off: "tools.state.disabled",
};
const SANDBOX_MODE_KEYS: Record<SandboxStatus["mode"], MessageKey> = {
  required: "tools.sandbox.required",
  preferred: "tools.sandbox.preferred",
  off: "tools.sandbox.modeOff",
};

type ToolState = "available" | "disabled" | "missing" | "refused";
const STATE_KEYS: Record<ToolState, MessageKey> = {
  available: "tools.state.available",
  disabled: "tools.state.disabled",
  missing: "tools.state.missing",
  refused: "tools.state.notValidated",
};

/**
 * The tools table of Settings › Application (issue #43): what the agent can call in a session,
 * and the desktop programs found on this computer.
 */
export function SettingsToolsGroups({ runtime }: { readonly runtime?: RuntimeSnapshot }) {
  const { t } = useTranslation();
  const { toolsAllowed } = useAppFeatures();
  const [desktop, setDesktop] = useState<readonly DesktopToolStatus[] | undefined>();
  const [sandbox, setSandbox] = useState<SandboxStatus | undefined>();
  useEffect(() => {
    window.piApp?.getSandboxStatus().then(setSandbox).catch(console.error);
  }, []);
  useEffect(() => {
    let active = true;
    window.piApp
      ?.getDesktopTools()
      .then((tools) => {
        if (active) setDesktop(tools);
      })
      .catch(console.error);
    return () => {
      active = false;
    };
  }, []);

  const extensionTools = (runtime?.extensions ?? []).flatMap((extension) =>
    extension.tools.filter((tool) => !tool.replacesPiTool).map((tool) => ({ tool, extension })),
  );

  return (
    <>
      <SettingsGroup title={t("tools.agent.title")} description={t("tools.agent.description")}>
        {sandbox ? (
          <SettingsRow
            title={t("tools.sandbox.title")}
            description={`${t(SANDBOX_LAYER_KEYS[sandbox.layer])} ${t(SANDBOX_MODE_KEYS[sandbox.mode])}`}
          >
            <span
              className="tool-state"
              data-state={sandbox.layer === "landlock" ? "available" : "missing"}
              data-testid="sandbox-state"
            >
              {t(SANDBOX_STATE_KEYS[sandbox.layer])}
            </span>
          </SettingsRow>
        ) : null}
        {PI_TOOLS.map((tool) => (
          <SettingsRow key={tool.name} title={tool.name} description={t(tool.description)}>
            <ToolStateBadge
              state={toolAllowed(tool.name, toolsAllowed) ? "available" : "refused"}
            />
          </SettingsRow>
        ))}
        {extensionTools.map(({ tool, extension }) => (
          <SettingsRow
            key={`${extension.path}:${tool.name}`}
            title={tool.label || tool.name}
            description={t("tools.agent.fromExtension", {
              name: tool.name,
              extension: extension.displayName,
            })}
          >
            <ToolStateBadge
              state={
                !toolAllowed(tool.name, toolsAllowed)
                  ? "refused"
                  : extension.enabled
                    ? "available"
                    : "disabled"
              }
            />
          </SettingsRow>
        ))}
      </SettingsGroup>
      <SettingsGroup title={t("tools.desktop.title")} description={t("tools.desktop.description")}>
        {(desktop ?? []).map((tool) => {
          const copy = DESKTOP_COPY[tool.id];
          return (
            <SettingsRow
              key={tool.id}
              title={t(copy.title)}
              description={
                tool.program
                  ? `${t(copy.description)} ${t("tools.desktop.found", { program: tool.program })}`
                  : t(copy.description)
              }
            >
              <ToolStateBadge state={tool.state} />
            </SettingsRow>
          );
        })}
      </SettingsGroup>
    </>
  );
}

function ToolStateBadge({ state }: { readonly state: ToolState }) {
  const { t } = useTranslation();
  return (
    <span className="tool-state" data-state={state} data-testid="tool-state">
      {t(STATE_KEYS[state])}
    </span>
  );
}
