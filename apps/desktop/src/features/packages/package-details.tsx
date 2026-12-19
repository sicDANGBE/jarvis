import type { PackageAccess, PackageManifest } from "../../../contracts/packages";
import { useTranslation } from "../../i18n";

/** What a package adds and reaches, the same words before and after the installation. */
export function PackageDetails({ manifest }: { readonly manifest: PackageManifest }) {
  const { t } = useTranslation();
  const adds = (["extensions", "skills", "prompts", "themes", "assistants"] as const).filter(
    (kind) => manifest.adds[kind].length > 0,
  );
  return (
    <dl className="package-details">
      <dt>{t("packages.adds")}</dt>
      <dd>
        <ul>
          {adds.map((kind) => (
            <li key={kind}>
              {t(`packages.adds.${kind}`)}
              {" : "}
              {manifest.adds[kind].join(", ")}
            </li>
          ))}
        </ul>
      </dd>
      <dt>{t("packages.access")}</dt>
      <dd>
        <AccessList access={manifest.access} />
      </dd>
    </dl>
  );
}

function AccessList({ access }: { readonly access: PackageAccess | undefined }) {
  const { t } = useTranslation();
  if (!access) return <p className="settings-warning">{t("packages.access.undeclared")}</p>;
  const lines = [
    ...(access.files === "none" ? [] : [t(`packages.access.${access.files}`)]),
    ...(access.network.length
      ? [t("packages.access.network", { hosts: access.network.join(", ") })]
      : []),
    ...(access.programs.length
      ? [t("packages.access.programs", { programs: access.programs.join(", ") })]
      : []),
    ...(access.secrets.length
      ? [t("packages.access.secrets", { secrets: access.secrets.join(", ") })]
      : []),
  ];
  if (lines.length === 0) return <p>{t("packages.access.none")}</p>;
  return (
    <ul>
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
