import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

export type NotificationTone = "info" | "success" | "warning" | "error";

export interface AppNotificationItem {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  tone: NotificationTone;
  targetUrl?: string;
}

interface NotificationsContextValue {
  items: Array<AppNotificationItem & { read: boolean }>;
  unreadCount: number;
  setSourceNotifications: (next: AppNotificationItem[]) => void;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
}

const DEFAULT_VALUE: NotificationsContextValue = {
  items: [],
  unreadCount: 0,
  setSourceNotifications: () => {},
  markAsRead: () => {},
  markAllAsRead: () => {},
};

const NotificationsContext = createContext<NotificationsContextValue>(DEFAULT_VALUE);

const READ_STORAGE_KEY = "pramaan.notifications.readIds";

function loadReadIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(READ_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === "string"));
    }
  } catch {
    // Ignore malformed storage
  }
  return new Set();
}

function saveReadIds(ids: Set<string>): void {
  try {
    window.localStorage.setItem(READ_STORAGE_KEY, JSON.stringify([...ids].slice(-200)));
  } catch {
    // Ignore storage write errors
  }
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [sourceItems, setSourceItems] = useState<AppNotificationItem[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(() => loadReadIds());

  const setSourceNotifications = useCallback((next: AppNotificationItem[]) => {
    setSourceItems(next);
  }, []);

  const markAsRead = useCallback((id: string) => {
    setReadIds((prev) => {
      if (prev.has(id)) return prev;
      const updated = new Set(prev);
      updated.add(id);
      saveReadIds(updated);
      return updated;
    });
  }, []);

  const markAllAsRead = useCallback(() => {
    setReadIds((prev) => {
      const updated = new Set(prev);
      for (const item of sourceItems) {
        updated.add(item.id);
      }
      saveReadIds(updated);
      return updated;
    });
  }, [sourceItems]);

  const items = useMemo(
    () => sourceItems.map((item) => ({ ...item, read: readIds.has(item.id) })),
    [sourceItems, readIds],
  );

  const unreadCount = useMemo(() => items.filter((i) => !i.read).length, [items]);

  return (
    <NotificationsContext.Provider
      value={{ items, unreadCount, setSourceNotifications, markAsRead, markAllAsRead }}
    >
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotifications(): NotificationsContextValue {
  return useContext(NotificationsContext);
}
