import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Building2,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  Globe,
  Info,
  LogOut,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui";
import { LOCALE_OPTIONS, useI18n, type SupportedLocale } from "@/lib/i18n";
import { useNotifications } from "@/lib/notifications";
import { formatDateTime } from "@/lib/formatters";

export interface GlobalHeaderControlsProps {
  userName?: string | null;
  userEmail?: string | null;
  businessName?: string | null;
  roleLabel?: string | null;
  gstin?: string | null;
  settingsTo?: string;
  onNavigateTab?: (tabId: string) => void;
  onSignOut: () => void;
  signingOut?: boolean;
  isAdminConsole?: boolean;
}

function getInitials(name: string | null | undefined): string {
  if (!name) return "PR";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PR";
  if (parts.length === 1) return (parts[0] ?? "PR").slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase();
}

export function GlobalHeaderControls({
  userName,
  userEmail,
  businessName,
  roleLabel,
  gstin,
  settingsTo = "/settings",
  onNavigateTab,
  onSignOut,
  signingOut = false,
  isAdminConsole = false,
}: GlobalHeaderControlsProps) {
  const { locale, setLocale, t } = useI18n();
  const { items: notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();

  const [openMenu, setOpenMenu] = useState<"lang" | "notifications" | "profile" | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const langBtnId = useId();
  const notifBtnId = useId();
  const profileBtnId = useId();

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  const currentLocaleObj =
    LOCALE_OPTIONS.find((opt) => opt.code === locale) ?? LOCALE_OPTIONS[0]!;

  return (
    <div ref={rootRef} className="flex items-center gap-2 sm:gap-2.5">
      {/* Language Selector */}
      <div className="relative">
        <button
          id={langBtnId}
          type="button"
          aria-haspopup="menu"
          aria-expanded={openMenu === "lang"}
          aria-label={t("header.language")}
          onClick={() => setOpenMenu((prev) => (prev === "lang" ? null : "lang"))}
          className="inline-flex h-9.5 items-center gap-1.5 rounded-xl border border-[#E2EAF3] bg-white px-2.5 sm:px-3 text-xs font-semibold text-[#172B4D] transition-colors hover:border-[#60A5FA]/60 hover:bg-[#F5F9FE] cursor-pointer"
        >
          <Globe className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
          <span className="hidden sm:inline">{currentLocaleObj.nativeLabel}</span>
          <span className="sm:hidden uppercase">{currentLocaleObj.code}</span>
          <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
        </button>

        {openMenu === "lang" ? (
          <div
            role="menu"
            aria-labelledby={langBtnId}
            className="absolute right-0 mt-2 w-44 rounded-xl border border-[#E2EAF3] bg-white p-1.5 shadow-[0_12px_30px_rgba(23,43,77,0.12)] z-40"
          >
            {LOCALE_OPTIONS.map((opt) => {
              const selected = opt.code === locale;
              return (
                <button
                  key={opt.code}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => {
                    setLocale(opt.code as SupportedLocale);
                    setOpenMenu(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    selected
                      ? "bg-[#EDF5FC] text-[#2563EB]"
                      : "text-[#172B4D] hover:bg-[#F5F9FE]"
                  }`}
                >
                  <span>
                    {opt.nativeLabel}
                    {opt.label !== opt.nativeLabel ? (
                      <span className="ml-1.5 text-[11px] font-normal text-[#64748B]">
                        ({opt.label})
                      </span>
                    ) : null}
                  </span>
                  {selected ? <Check className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Notification Bell Dropdown */}
      <div className="relative">
        <button
          id={notifBtnId}
          type="button"
          aria-haspopup="menu"
          aria-expanded={openMenu === "notifications"}
          aria-label={
            unreadCount > 0
              ? `${t("header.notifications")} (${unreadCount} unread)`
              : t("header.notifications")
          }
          onClick={() =>
            setOpenMenu((prev) => (prev === "notifications" ? null : "notifications"))
          }
          className="relative inline-flex h-9.5 w-9.5 items-center justify-center rounded-xl border border-[#E2EAF3] bg-white text-[#172B4D] transition-colors hover:border-[#60A5FA]/60 hover:bg-[#F5F9FE] cursor-pointer"
        >
          <Bell className="h-4 w-4 text-[#172B4D]" aria-hidden="true" />
          {unreadCount > 0 ? (
            <span className="absolute -right-1 -top-1 inline-flex min-w-4.5 h-4.5 items-center justify-center rounded-full bg-[#2563EB] px-1 text-[10px] font-bold text-white ring-2 ring-white tabular-nums">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          ) : null}
        </button>

        {openMenu === "notifications" ? (
          <div
            role="menu"
            aria-labelledby={notifBtnId}
            className="absolute right-0 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-[#E2EAF3] bg-white shadow-[0_14px_36px_rgba(23,43,77,0.14)] z-40 overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-[#E2EAF3] bg-[#F5F9FE] px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#172B4D]">
                  {t("header.notifications")}
                </span>
                {unreadCount > 0 ? <Badge tone="blue">{unreadCount}</Badge> : null}
              </div>
              {unreadCount > 0 ? (
                <button
                  type="button"
                  onClick={markAllAsRead}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("header.markAllRead")}</span>
                </button>
              ) : null}
            </div>

            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell className="mx-auto h-6 w-6 text-[#60A5FA]" aria-hidden="true" />
                <p className="mt-2 text-xs font-semibold text-[#172B4D]">
                  {t("header.noNotifications")}
                </p>
              </div>
            ) : (
              <ul className="max-h-80 divide-y divide-[#E2EAF3] overflow-y-auto">
                {notifications.map((item) => {
                  const Icon =
                    item.tone === "error"
                      ? AlertCircle
                      : item.tone === "warning"
                        ? AlertTriangle
                        : item.tone === "success"
                          ? CheckCircle2
                          : Info;
                  const iconColor =
                    item.tone === "error"
                      ? "text-[#DC2626]"
                      : item.tone === "warning"
                        ? "text-[#D97706]"
                        : item.tone === "success"
                          ? "text-[#16A34A]"
                          : "text-[#2563EB]";

                  return (
                    <li
                      key={item.id}
                      className={`px-4 py-3 transition-colors ${
                        item.read ? "bg-white" : "bg-[#EDF5FC]/65"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            {item.targetUrl ? (
                              <Link
                                to={item.targetUrl}
                                onClick={() => {
                                  markAsRead(item.id);
                                  setOpenMenu(null);
                                }}
                                className="text-xs font-bold text-[#172B4D] hover:text-[#2563EB] hover:underline"
                              >
                                {item.title}
                              </Link>
                            ) : (
                              <p className="text-xs font-bold text-[#172B4D]">{item.title}</p>
                            )}
                            {!item.read ? (
                              <span
                                className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#2563EB]"
                                aria-label="Unread"
                              />
                            ) : null}
                          </div>
                          <p className="text-[11px] leading-snug text-[#64748B]">
                            {item.description}
                          </p>
                          <div className="flex items-center justify-between pt-0.5 text-[10px] text-[#64748B]">
                            <span className="tabular-nums">{formatDateTime(item.timestamp)}</span>
                            {!item.read ? (
                              <button
                                type="button"
                                onClick={() => markAsRead(item.id)}
                                className="font-semibold text-[#2563EB] hover:underline cursor-pointer"
                              >
                                {t("header.markAsRead")}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
      </div>

      {/* Top-Right User Profile Dropdown */}
      <div className="relative">
        <button
          id={profileBtnId}
          type="button"
          aria-haspopup="menu"
          aria-expanded={openMenu === "profile"}
          aria-label="User profile menu"
          onClick={() => setOpenMenu((prev) => (prev === "profile" ? null : "profile"))}
          className="inline-flex h-9.5 items-center gap-2 rounded-xl border border-[#E2EAF3] bg-white px-2 sm:px-2.5 text-left transition-colors hover:border-[#60A5FA]/60 hover:bg-[#F5F9FE] cursor-pointer"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-[11px] font-extrabold text-white">
            {getInitials(userName ?? businessName ?? userEmail)}
          </span>
          <span className="hidden md:block min-w-0 max-w-36">
            <span className="block truncate text-xs font-bold leading-tight text-[#172B4D]">
              {userName ?? businessName ?? (isAdminConsole ? "Super Admin" : "Supplier")}
            </span>
            <span className="block truncate text-[10px] font-medium leading-tight text-[#64748B]">
              {businessName ?? userEmail ?? ""}
            </span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
        </button>

        {openMenu === "profile" ? (
          <div
            role="menu"
            aria-labelledby={profileBtnId}
            className="absolute right-0 mt-2 w-64 rounded-2xl border border-[#E2EAF3] bg-white p-2 shadow-[0_14px_36px_rgba(23,43,77,0.14)] z-40"
          >
            <div className="rounded-xl bg-[#F5F9FE] border border-[#E2EAF3] p-3 mb-1.5 space-y-1.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-xs font-extrabold text-white">
                  {getInitials(userName ?? userEmail)}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-[#172B4D]">
                    {userName ?? "Account"}
                  </p>
                  {userEmail ? (
                    <p className="truncate text-[11px] text-[#64748B]">{userEmail}</p>
                  ) : null}
                </div>
              </div>
              {businessName ? (
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#172B4D] pt-1 border-t border-[#E2EAF3]">
                  <Building2 className="h-3.5 w-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span className="truncate">{businessName}</span>
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-1.5">
                {roleLabel ? <Badge tone="blue">{roleLabel}</Badge> : null}
                {gstin ? <Badge tone="teal">{gstin}</Badge> : null}
              </div>
            </div>

            {!isAdminConsole ? (
              <Link
                role="menuitem"
                to={settingsTo}
                onClick={() => setOpenMenu(null)}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-[#172B4D] hover:bg-[#EDF5FC] hover:text-[#2563EB] transition-colors"
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("header.accountSettings")}</span>
              </Link>
            ) : onNavigateTab ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onNavigateTab("system");
                  setOpenMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-[#172B4D] hover:bg-[#EDF5FC] hover:text-[#2563EB] transition-colors cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("admin.systemHealth")}</span>
              </button>
            ) : null}

            <hr aria-hidden="true" className="my-1.5 border-[#E2EAF3]" />

            <button
              type="button"
              role="menuitem"
              disabled={signingOut}
              onClick={() => {
                setOpenMenu(null);
                onSignOut();
              }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{signingOut ? "…" : t("header.signOut")}</span>
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
