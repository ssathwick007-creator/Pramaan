import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GlobalHeaderControls } from "@/components/layout/GlobalHeaderControls";
import { I18nProvider, useI18n } from "@/lib/i18n";
import {
  NotificationsProvider,
  useNotifications,
  type AppNotificationItem,
} from "@/lib/notifications";

const EMPTY_NOTIFICATIONS: AppNotificationItem[] = [];

function Harness({
  initialNotifications = EMPTY_NOTIFICATIONS,
  onSignOut = vi.fn(),
}: {
  initialNotifications?: AppNotificationItem[];
  onSignOut?: () => void;
}) {
  const { t } = useI18n();
  const { setSourceNotifications } = useNotifications();

  useEffect(() => {
    setSourceNotifications(initialNotifications);
  }, [initialNotifications, setSourceNotifications]);

  return (
    <div>
      <h1 data-testid="translated-heading">{t("nav.dashboard")}</h1>
      <GlobalHeaderControls
        userName="Aarav Mehta"
        userEmail="finance@shreeprecision.in"
        businessName="Shree Precision Pvt. Ltd."
        roleLabel="OWNER"
        gstin="27AABCS1429B1ZS"
        settingsTo="/settings"
        onSignOut={onSignOut}
      />
    </div>
  );
}

describe("GlobalHeaderControls", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = "en";
  });

  it("switches language, persists selection to localStorage, and translates headings", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <I18nProvider>
          <NotificationsProvider>
            <Harness />
          </NotificationsProvider>
        </I18nProvider>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("translated-heading")).toHaveTextContent("Dashboard");

    await user.click(screen.getByRole("button", { name: "Language" }));
    await user.click(screen.getByRole("menuitemradio", { name: /Hindi/i }));

    expect(screen.getByTestId("translated-heading")).toHaveTextContent("डैशबोर्ड");
    expect(window.localStorage.getItem("pramaan.locale")).toBe("hi");
    expect(document.documentElement.lang).toBe("hi");

    await user.click(screen.getByRole("button", { name: "भाषा" }));
    await user.click(screen.getByRole("menuitemradio", { name: /Tamil/i }));

    expect(screen.getByTestId("translated-heading")).toHaveTextContent("முகப்பு");
    expect(window.localStorage.getItem("pramaan.locale")).toBe("ta");
    expect(document.documentElement.lang).toBe("ta");
  });

  it("renders persisted notification counts and supports single and bulk read marking", async () => {
    const user = userEvent.setup();
    const sampleNotifications: AppNotificationItem[] = [
      {
        id: "notif-1",
        title: "Missing GRN · TXN-001",
        description: "Upload Goods Receipt Note for verification.",
        timestamp: "2026-12-28T10:00:00Z",
        tone: "warning",
        targetUrl: "/documents/txn-1",
      },
      {
        id: "notif-2",
        title: "Stale Check · TXN-002",
        description: "Re-run verification after correction.",
        timestamp: "2026-12-28T11:00:00Z",
        tone: "info",
        targetUrl: "/verification/txn-2",
      },
    ];

    render(
      <MemoryRouter>
        <I18nProvider>
          <NotificationsProvider>
            <Harness initialNotifications={sampleNotifications} />
          </NotificationsProvider>
        </I18nProvider>
      </MemoryRouter>,
    );

    const bellBtn = screen.getByRole("button", { name: /Notifications \(2 unread\)/i });
    expect(bellBtn).toBeInTheDocument();

    await user.click(bellBtn);
    expect(screen.getByText("Missing GRN · TXN-001")).toBeInTheDocument();
    expect(screen.getByText("Stale Check · TXN-002")).toBeInTheDocument();

    const markButtons = screen.getAllByRole("button", { name: "Mark as read" });
    await user.click(markButtons[0]!);
    expect(screen.getByRole("button", { name: /Notifications \(1 unread\)/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument();
  });

  it("displays top-right user profile menu with account settings and sign out", async () => {
    const user = userEvent.setup();
    const onSignOut = vi.fn();

    render(
      <MemoryRouter>
        <I18nProvider>
          <NotificationsProvider>
            <Harness onSignOut={onSignOut} />
          </NotificationsProvider>
        </I18nProvider>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "User profile menu" }));
    expect(screen.getByText("finance@shreeprecision.in")).toBeInTheDocument();
    expect(screen.getByText("OWNER")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Account Settings" })).toHaveAttribute("href", "/settings");

    await user.click(screen.getByRole("menuitem", { name: "Sign Out" }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});
