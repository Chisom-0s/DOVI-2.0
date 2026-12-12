// Notifications API — /api/v1/notifications/*
import apiClient, { normalizeApiError, tokenStore } from './client';
import type { Notification, NotificationUnreadCount, PaginatedResponse, User } from '@/types';

const LOCAL_NOTIFICATIONS_PREFIX = 'dovi_local_notifications';

const getCurrentUserScope = (): string => {
  try {
    const user = tokenStore.getUser<User>();
    if (user?.id) return String(user.id);
    if (user?.email) return String(user.email).toLowerCase();
  } catch {}
  return 'anon';
};

const getLocalStorageKey = (): string => `${LOCAL_NOTIFICATIONS_PREFIX}_${getCurrentUserScope()}`;

const dispatchNotificationsUpdated = (): void => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('dovi-notifications-updated'));
  }
};

// Helper for user-scoped client transactional notifications
const getLocalNotifications = (): Notification[] => {
  try {
    const scopedKey = getLocalStorageKey();
    const scopedRaw = localStorage.getItem(scopedKey);
    if (scopedRaw !== null) {
      const parsed = JSON.parse(scopedRaw);
      return Array.isArray(parsed) ? parsed : [];
    }
    // Migrate legacy unscoped key into the active user scope once so existing items remain manageable
    const legacyRaw = localStorage.getItem(LOCAL_NOTIFICATIONS_PREFIX);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        localStorage.setItem(scopedKey, JSON.stringify(parsed));
        localStorage.removeItem(LOCAL_NOTIFICATIONS_PREFIX);
        return parsed;
      }
    }
    return [];
  } catch {
    return [];
  }
};

const saveLocalNotifications = (notifs: Notification[]) => {
  try {
    localStorage.setItem(getLocalStorageKey(), JSON.stringify(notifs));
    dispatchNotificationsUpdated();
  } catch {}
};

export const notificationsApi = {
  create: async (title: string, message: string, type: string = 'INFO'): Promise<Notification> => {
    // Client-side transactional notification store (backend notifications are event-driven server-side)
    const newNotif: Notification = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title,
      message,
      type: type as any,
      action_url: null,
      is_read: false,
      created_at: new Date().toISOString(),
    };
    const notifs = getLocalNotifications();
    saveLocalNotifications([newNotif, ...notifs]);
    return newNotif;
  },

  list: async (page?: number): Promise<PaginatedResponse<Notification>> => {
    try {
      const { data } = await apiClient.get('/api/v1/notifications/', { params: { page } });
      const serverNotifs: Notification[] = Array.isArray(data) ? data : (data.results || []);
      const localNotifs = (!page || page === 1) ? getLocalNotifications() : [];
      const serverCount = Array.isArray(data) ? data.length : (data.count || 0);
      return {
        count: serverCount + getLocalNotifications().length,
        next: Array.isArray(data) ? null : (data.next ?? null),
        previous: Array.isArray(data) ? null : (data.previous ?? null),
        results: [...localNotifs, ...serverNotifs],
      };
    } catch (err) {
      const localNotifs = getLocalNotifications();
      if (localNotifs.length > 0) {
        return {
          count: localNotifs.length,
          next: null,
          previous: null,
          results: localNotifs,
        };
      }
      throw normalizeApiError(err);
    }
  },

  markRead: async (id: string): Promise<Notification> => {
    if (id.startsWith('local-')) {
      const notifs = getLocalNotifications();
      const updated = notifs.map((n) => (n.id === id ? { ...n, is_read: true } : n));
      const notif = updated.find((n) => n.id === id);
      saveLocalNotifications(updated);
      return notif as Notification;
    }
    try {
      const { data } = await apiClient.post(`/api/v1/notifications/${encodeURIComponent(id)}/read/`);
      dispatchNotificationsUpdated();
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  markAllRead: async (): Promise<void> => {
    const notifs = getLocalNotifications();
    if (notifs.length > 0) {
      saveLocalNotifications(notifs.map((n) => ({ ...n, is_read: true })));
    }

    try {
      await apiClient.post('/api/v1/notifications/read-all/');
      dispatchNotificationsUpdated();
    } catch (err) {
      try {
        await apiClient.post('/api/v1/notifications/mark-all-read/');
        dispatchNotificationsUpdated();
      } catch (fallbackErr) {
        console.warn('Mark all read failed:', fallbackErr || err);
      }
    }
  },

  getUnreadCount: async (): Promise<NotificationUnreadCount> => {
    const localNotifs = getLocalNotifications();
    const localUnread = localNotifs.filter((n) => !n.is_read).length;

    try {
      const { data } = await apiClient.get('/api/v1/notifications/unread-count/');
      const serverUnread = typeof data === 'object' && data !== null && 'unread_count' in data
        ? Number(data.unread_count) || 0
        : (typeof data === 'object' && data !== null && 'count' in data ? Number(data.count) || 0 : (Number(data) || 0));
      return { unread_count: serverUnread + localUnread, count: serverUnread + localUnread };
    } catch {
      try {
        const { data } = await apiClient.get('/api/v1/notifications/');
        const items: Notification[] = Array.isArray(data) ? data : (data?.results || []);
        const serverUnread = items.filter((item) => !item.is_read).length;
        return { unread_count: serverUnread + localUnread, count: serverUnread + localUnread };
      } catch {
        return { unread_count: localUnread, count: localUnread };
      }
    }
  },

  delete: async (id: string): Promise<void> => {
    const cleanId = String(id || '').trim();
    if (!cleanId) {
      throw { message: 'Invalid notification ID.', status: 400 };
    }

    // User-scoped local transactional notification
    if (cleanId.startsWith('local-')) {
      const notifs = getLocalNotifications();
      const exists = notifs.some((n) => n.id === cleanId);
      if (!exists) {
        throw { message: 'Notification not found.', status: 404 };
      }
      const filtered = notifs.filter((n) => n.id !== cleanId);
      saveLocalNotifications(filtered);
      return;
    }

    // Authoritative backend deletion — NEVER fake-delete in localStorage when backend rejects or lacks the endpoint
    try {
      const res = await apiClient.delete(`/api/v1/notifications/${encodeURIComponent(cleanId)}/`);
      if (res.status >= 200 && res.status < 300) {
        dispatchNotificationsUpdated();
        return;
      }
      throw {
        message: 'Backend did not confirm notification deletion.',
        status: res.status,
      };
    } catch (err: any) {
      const status = err?.response?.status ?? err?.status;
      if (status === 401) {
        throw {
          message: 'Please sign in again to delete your notifications.',
          status: 401,
        };
      }
      if (status === 403) {
        throw {
          message: 'You are not authorized to delete this notification.',
          status: 403,
        };
      }
      if (status === 404 || status === 405) {
        throw {
          message:
            'Notification deletion is not yet enabled on the production backend server (DELETE /api/v1/notifications/{id}/ returned ' +
            status +
            '). Please contact support or wait for the backend update.',
          status,
        };
      }
      throw normalizeApiError(err);
    }
  },
};
