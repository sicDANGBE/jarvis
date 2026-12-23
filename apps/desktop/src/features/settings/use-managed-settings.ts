import { useCallback, useEffect, useState } from "react";
import type { ManagedSettingView } from "../../../contracts/managed-settings";

export const MANAGED_SETTINGS_CHANGED = "jarvis:managed-settings-changed";
const CHANGED = MANAGED_SETTINGS_CHANGED;

/** The harness's managed settings, kept in step between the components that show them. */
export function useManagedSettings() {
  const [settings, setSettings] = useState<readonly ManagedSettingView[] | undefined>();

  useEffect(() => {
    let active = true;
    window.piApp
      ?.getManagedSettings?.()
      .then((next) => {
        if (active) setSettings(next);
      })
      .catch((error: unknown) => console.error("[renderer] getManagedSettings failed", error));
    const onChanged = (event: Event) =>
      setSettings((event as CustomEvent<readonly ManagedSettingView[]>).detail);
    window.addEventListener(CHANGED, onChanged);
    return () => {
      active = false;
      window.removeEventListener(CHANGED, onChanged);
    };
  }, []);

  const change = useCallback(async (key: string, value: unknown) => {
    const next = await window.piApp?.setManagedSetting(key, value);
    if (next) window.dispatchEvent(new CustomEvent(CHANGED, { detail: next }));
  }, []);

  const find = (key: string) => settings?.find((setting) => setting.key === key);
  return { settings, find, change };
}

/** The value of a list setting, such as the sites allowed one by one (`network.hosts`). */
export function stringList(setting: ManagedSettingView | undefined): readonly string[] {
  return Array.isArray(setting?.value) ? (setting.value as readonly string[]) : [];
}
