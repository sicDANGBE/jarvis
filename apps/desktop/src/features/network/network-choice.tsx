import { useTranslation } from "../../i18n";
import { allowedHosts, useManagedSettings } from "../settings/use-managed-settings";

/**
 * First launch (issue #63): says that Jarvis stays on the local network and offers to allow the
 * Internet. Shown until the user chooses, or allows a first site.
 */
export function NetworkChoice() {
  const { t } = useTranslation();
  const { find, change } = useManagedSettings();
  const internet = find("network.internet");
  if (!internet || internet.locked || internet.source !== "jarvis") return null;
  if (allowedHosts(find("network.hosts")).length > 0) return null;
  const choose = (value: boolean) => {
    change("network.internet", value).catch((error: unknown) =>
      console.error("[renderer] network choice failed", error),
    );
  };
  return (
    <section className="network-choice" data-testid="network-choice">
      <div className="network-choice__copy">
        <h2 className="network-choice__title">{t("network.choice.title")}</h2>
        <p className="network-choice__body">{t("network.choice.body")}</p>
      </div>
      <div className="network-choice__actions">
        <button className="button button--primary" type="button" onClick={() => choose(false)}>
          {t("network.choice.intranet")}
        </button>
        <button className="button button--secondary" type="button" onClick={() => choose(true)}>
          {t("network.choice.internet")}
        </button>
      </div>
    </section>
  );
}
