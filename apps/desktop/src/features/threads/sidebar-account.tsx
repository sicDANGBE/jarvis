import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import type { DesktopUser } from "../../../contracts/user";
import { LOCALES, useI18n, type LocalePreference, type MessageKey } from "../../i18n";
import { SettingsIcon } from "../../ui/icons";
import { AccountDialog, type AccountDialogKind } from "../account/account-dialogs";
import type { SettingsSection } from "../settings/settings-sections";

type MenuAction =
  | { readonly kind: "settings"; readonly section?: SettingsSection }
  | { readonly kind: "dialog"; readonly dialog: AccountDialogKind };

const MENU: readonly { readonly label: MessageKey; readonly action: MenuAction }[] = [
  { label: "account.menu.settings", action: { kind: "settings" } },
  { label: "account.menu.shortcuts", action: { kind: "settings", section: "shortcuts" } },
  { label: "account.menu.usage", action: { kind: "dialog", dialog: "usage" } },
  { label: "account.menu.help", action: { kind: "dialog", dialog: "help" } },
  { label: "account.menu.tutorial", action: { kind: "dialog", dialog: "tutorial" } },
  { label: "account.menu.whatsNew", action: { kind: "dialog", dialog: "whatsNew" } },
  { label: "account.menu.about", action: { kind: "dialog", dialog: "about" } },
];

/**
 * The user block at the bottom of the sidebar (issues #25 and #49): avatar, first name, plan or
 * role, and a menu inspired by Claude's: settings, shortcuts, usage, language, help, tutorial,
 * what's new and about.
 */
export function SidebarAccount({
  onOpenSettings,
}: {
  readonly onOpenSettings: (section?: SettingsSection) => void;
}) {
  const { t, preference, setPreference } = useI18n();
  const [user, setUser] = useState<DesktopUser | undefined>();
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<AccountDialogKind | undefined>();
  const trigger = useRef<HTMLButtonElement | null>(null);
  const menu = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    const request = window.piApp?.getCurrentUser?.();
    request
      ?.then((value) => {
        if (active) setUser(value);
      })
      .catch((error: unknown) => console.error("[renderer] getCurrentUser failed", error));
    // Sign-in and sign-out (issue #16) change who is shown here.
    const stop = window.piApp?.onAuthStateChanged?.((state) => setUser(state.user));
    return () => {
      active = false;
      stop?.();
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    menu.current?.querySelector<HTMLElement>("[role^='menuitem']")?.focus();
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  const closeMenu = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const run = (action: MenuAction) => {
    setOpen(false);
    if (action.kind === "settings") onOpenSettings(action.section);
    else setDialog(action.dialog);
  };
  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role^='menuitem']") ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focus = (next: number) => items[(next + items.length) % items.length]?.focus();
    if (event.key === "ArrowDown") focus(index + 1);
    else if (event.key === "ArrowUp") focus(index - 1);
    else if (event.key === "Home") focus(0);
    else if (event.key === "End") focus(items.length - 1);
    else if (event.key === "Escape" || event.key === "Tab") closeMenu();
    else return;
    event.preventDefault();
  };

  const name = user?.displayName ?? t("account.guest");
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  const languages: readonly { readonly value: LocalePreference; readonly label: string }[] = [
    { value: "system", label: t("settings.appearance.language.system") },
    ...LOCALES.map((locale) => ({ value: locale.id, label: locale.label })),
  ];
  return (
    <div className="sidebar-account" data-testid="sidebar-account">
      <button
        ref={trigger}
        type="button"
        className="sidebar-account__identity"
        aria-label={t("account.label", { name })}
        aria-haspopup="menu"
        aria-expanded={open}
        title={
          user?.providerLabel
            ? t("account.signedInWith", { provider: user.providerLabel })
            : undefined
        }
        onClick={() => setOpen((value) => !value)}
      >
        <span className="sidebar-account__avatar" aria-hidden="true">
          {initial}
        </span>
        <span className="sidebar-account__name" data-testid="sidebar-account-name">
          {name}
        </span>
        {user?.plan || (user?.isAdmin && user.source === "oidc") ? (
          <span className="sidebar-account__plan" data-testid="sidebar-account-plan">
            {user.plan ?? t("account.admin")}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        className="sidebar-account__settings"
        aria-label={t("account.settings")}
        title={t("account.settings")}
        onClick={() => onOpenSettings()}
      >
        <SettingsIcon />
      </button>
      {open ? (
        <div
          ref={menu}
          aria-label={t("account.menu.label")}
          className="account-menu"
          data-testid="account-menu"
          role="menu"
          onKeyDown={onMenuKeyDown}
        >
          {user?.email ? <div className="account-menu__email">{user.email}</div> : null}
          {MENU.slice(0, 3).map((item) => (
            <MenuItem key={item.label} label={t(item.label)} onSelect={() => run(item.action)} />
          ))}
          <div className="account-menu__separator" role="separator" />
          <div className="account-menu__group" role="group" aria-label={t("account.menu.language")}>
            <div className="account-menu__heading" aria-hidden="true">
              {t("account.menu.language")}
            </div>
            {languages.map((language) => (
              <button
                key={language.value}
                aria-checked={preference === language.value}
                className="account-menu__item"
                role="menuitemradio"
                tabIndex={-1}
                type="button"
                onClick={() => setPreference(language.value)}
              >
                <span>{language.label}</span>
                {preference === language.value ? <span aria-hidden="true">✓</span> : null}
              </button>
            ))}
          </div>
          <div className="account-menu__separator" role="separator" />
          {MENU.slice(3).map((item) => (
            <MenuItem key={item.label} label={t(item.label)} onSelect={() => run(item.action)} />
          ))}
        </div>
      ) : null}
      {dialog ? <AccountDialog kind={dialog} onClose={() => setDialog(undefined)} /> : null}
    </div>
  );
}

function MenuItem({ label, onSelect }: { readonly label: string; readonly onSelect: () => void }) {
  return (
    <button
      className="account-menu__item"
      role="menuitem"
      tabIndex={-1}
      type="button"
      onClick={onSelect}
    >
      {label}
    </button>
  );
}

/**
 * Shown for as long as the audit log is on (issue #31): employees are told that their actions in
 * Jarvis are logged, and where to see them.
 */
export function AuditIndicator({ onOpen }: { readonly onOpen: () => void }) {
  const { t } = useI18n();
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    window.piApp
      ?.getAuditState?.()
      .then((state) => setEnabled(state.enabled))
      .catch(() => undefined);
  }, []);
  if (!enabled) return null;
  return (
    <button
      className="audit-indicator"
      data-testid="audit-indicator"
      title={t("activity.indicatorHint")}
      type="button"
      onClick={onOpen}
    >
      <span aria-hidden="true">●</span>
      {t("activity.indicator")}
    </button>
  );
}
