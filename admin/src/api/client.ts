import axios, { AxiosError } from 'axios';
import type { AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import type { APIError, AuthTokens } from '@/types';
import {
  APP_VERSION,
  APP_BUILD_ID,
  APP_VERSION_HEADER,
  APP_BUILD_HEADER,
  shouldAttachAppVersionHeaders,
} from '@/utils/appVersion';

// ============================================================
// Token storage (persisted in localStorage for Admin SPA)
// ============================================================
const ADMIN_TOKEN_KEY = 'dovi_admin_token';
const ADMIN_REFRESH_TOKEN_KEY = 'dovi_admin_refresh_token';
const ADMIN_USER_KEY = 'dovi_admin_user';
let accessToken: string | null = null;
let refreshToken: string | null = null;

export const tokenStore = {
  get: () => {
    if (accessToken) return accessToken;
    try {
      const stored = localStorage.getItem(ADMIN_TOKEN_KEY);
      if (stored) {
        accessToken = stored;
        return stored;
      }
    } catch {}
    return null;
  },
  set: (token: string | null) => {
    accessToken = token;
    try {
      if (token) {
        localStorage.setItem(ADMIN_TOKEN_KEY, token);
      } else {
        localStorage.removeItem(ADMIN_TOKEN_KEY);
      }
    } catch {}
  },
  getRefresh: () => {
    if (refreshToken) return refreshToken;
    try {
      const stored = localStorage.getItem(ADMIN_REFRESH_TOKEN_KEY);
      if (stored) {
        refreshToken = stored;
        return stored;
      }
    } catch {}
    return null;
  },
  setRefresh: (token: string | null) => {
    refreshToken = token;
    try {
      if (token) {
        localStorage.setItem(ADMIN_REFRESH_TOKEN_KEY, token);
      } else {
        localStorage.removeItem(ADMIN_REFRESH_TOKEN_KEY);
      }
    } catch {}
  },
  getUser: <T>(): T | null => {
    try {
      const raw = localStorage.getItem(ADMIN_USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  setUser: <T>(user: T | null) => {
    try {
      if (user) {
        localStorage.setItem(ADMIN_USER_KEY, JSON.stringify(user));
      } else {
        localStorage.removeItem(ADMIN_USER_KEY);
      }
    } catch {}
  },
  clear: () => {
    accessToken = null;
    refreshToken = null;
    try {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      localStorage.removeItem(ADMIN_REFRESH_TOKEN_KEY);
      localStorage.removeItem(ADMIN_USER_KEY);
    } catch {}
  },
};

/**
 * Sends a background health ping to warm up Render's free tier container
 */
export function warmupBackend() {
  const base = import.meta.env.VITE_API_BASE_URL || '';
  if (!base) return;
  fetch(`${base.replace(/\/+$/, '')}/health/`, {
    method: 'GET',
    mode: 'cors',
    cache: 'no-cache',
  }).catch(() => {
    // Ignore warmup errors
  });
}

// ============================================================
// Axios instance
// ============================================================
const apiClient: AxiosInstance = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL,
  withCredentials: true, // required for httpOnly refresh cookie
  timeout: 45000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// ============================================================
// Request interceptor — inject access token
// ============================================================
apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = tokenStore.get();
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (config.headers && shouldAttachAppVersionHeaders(config.url, config.baseURL)) {
    config.headers[APP_VERSION_HEADER] = APP_VERSION;
    config.headers[APP_BUILD_HEADER] = APP_BUILD_ID;
  }
  // If request data is FormData, remove Content-Type so Axios/browser automatically generates
  // 'multipart/form-data; boundary=----WebKitFormBoundary...'
  if (config.data instanceof FormData && config.headers) {
    delete config.headers['Content-Type'];
  }
  return config;
});

// ============================================================
// Response interceptor — handle 401 (token refresh) and 403
// ============================================================
let isRefreshing = false;
let refreshSubscribers: Array<(token: string) => void> = [];

function subscribeTokenRefresh(cb: (token: string) => void) {
  refreshSubscribers.push(cb);
}

function onRefreshed(token: string) {
  refreshSubscribers.forEach(cb => cb(token));
  refreshSubscribers = [];
}

apiClient.interceptors.response.use(
  response => {
    return response;
  },
  async (error: AxiosError) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    // 401 — attempt token refresh
    if (error.response?.status === 401 && !originalRequest._retry) {
      const storedRefresh = tokenStore.getRefresh();

      if (!storedRefresh) {
        return Promise.reject(error);
      }

      if (isRefreshing) {
        // Queue this request until refresh completes
        return new Promise(resolve => {
          subscribeTokenRefresh(token => {
            if (originalRequest.headers) {
              originalRequest.headers.Authorization = `Bearer ${token}`;
            }
            resolve(apiClient(originalRequest));
          });
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const { data } = await axios.post<AuthTokens>(
          `${(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '')}/api/v1/auth/token/refresh/`,
          { refresh: storedRefresh },
          { withCredentials: true, timeout: 30000 }
        );
        tokenStore.set(data.access);
        if (data.refresh) {
          tokenStore.setRefresh(data.refresh);
        }
        onRefreshed(data.access);
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${data.access}`;
        }
        return apiClient(originalRequest);
      } catch (refreshErr: any) {
        const isAuthRejection =
          refreshErr?.response?.status === 401 ||
          (refreshErr?.response?.status === 400 &&
            String(JSON.stringify(refreshErr?.response?.data || '')).toLowerCase().includes('token'));

        if (isAuthRejection) {
          tokenStore.clear();
          // Redirect to login — fire event so AdminAuthContext can react
          window.dispatchEvent(new CustomEvent('auth:logout'));
        }
        return Promise.reject(error);
      } finally {
        isRefreshing = false;
      }
    }

    // 403 — access denied
    if (error.response?.status === 403) {
      window.dispatchEvent(new CustomEvent('auth:forbidden'));
    }

    return Promise.reject(error);
  }
);

// ============================================================
// Error normalizer
// Converts any Axios error into a consistent APIError shape
// ============================================================
export function normalizeApiError(error: unknown): APIError {
  if (axios.isAxiosError(error)) {
    if (error.response) {
      let data = error.response.data as Record<string, unknown> | null;
      const status = error.response.status;
      const requestUrl = error.config?.url || '';
      const isAuthEndpoint = requestUrl.includes('/auth/login/') || requestUrl.includes('/auth/token/');

      const isCredentialError =
        (isAuthEndpoint && (status === 400 || status === 401 || status === 403)) ||
        (data &&
          typeof data === 'object' &&
          Boolean(
            JSON.stringify(data)
              .toLowerCase()
              .match(/(credentials|password|username|no active account|unable to log in|invalid email or password)/i)
          ));

      if (isCredentialError) {
        return {
          error: true,
          message: 'Wrong credentials',
          code: 'INVALID_CREDENTIALS',
          details: data?.details as Record<string, string[]> | undefined,
        };
      }

      if (data && typeof data === 'object') {
        // Handle nested "error" wrapper object or string
        if (data.error) {
          if (typeof data.error === 'string') {
            return {
              error: true,
              message: data.error,
              code: (data.code as string) ?? 'API_ERROR',
            };
          }
          if (typeof data.error === 'object' && data.error !== null) {
            data = data.error as Record<string, unknown>;
          }
        }

        // If the response already has our APIError shape, use it
        if (typeof data.message === 'string' && data.error === true) {
          return {
            error: true,
            message: data.message,
            code: (data.code as string) ?? 'UNKNOWN_ERROR',
            details: data.details as Record<string, string[]> | undefined,
          };
        }

        // Django REST Framework returns flat objects like detail string
        if (typeof data.detail === 'string') {
          return {
            error: true,
            message: data.detail,
            code: 'API_ERROR',
          };
        }

        // Collect all field errors
        const details: Record<string, string[]> = {};
        let firstMessage = '';

        if (data.details) {
          if (Array.isArray(data.details)) {
            for (const item of data.details) {
              if (item && typeof item === 'object') {
                for (const [key, value] of Object.entries(item)) {
                  if (Array.isArray(value)) {
                    details[key] = value.map(String);
                    if (!firstMessage) firstMessage = `${key}: ${value[0]}`;
                  } else if (typeof value === 'string') {
                    details[key] = [value];
                    if (!firstMessage) firstMessage = `${key}: ${value}`;
                  }
                }
              }
            }
          } else if (typeof data.details === 'object' && data.details !== null) {
            for (const [key, value] of Object.entries(data.details)) {
              if (Array.isArray(value)) {
                details[key] = value.map(String);
                if (!firstMessage) firstMessage = `${key}: ${value[0]}`;
              } else if (typeof value === 'string') {
                details[key] = [value];
                if (!firstMessage) firstMessage = `${key}: ${value}`;
              }
            }
          }
        }

        if (Object.keys(details).length === 0) {
          for (const [key, value] of Object.entries(data)) {
            if (key === 'details' || key === 'error' || key === 'message' || key === 'code' || key === 'request_id') {
              continue;
            }
            if (Array.isArray(value)) {
              details[key] = value.map(String);
              if (!firstMessage) firstMessage = key === 'non_field_errors' ? value[0] : `${key}: ${value[0]}`;
            } else if (typeof value === 'string') {
              details[key] = [value];
              if (!firstMessage) firstMessage = `${key}: ${value}`;
            }
          }
        }

        if (Object.keys(details).length > 0) {
          return {
            error: true,
            message: details.non_field_errors?.[0] ?? firstMessage ?? (typeof data.message === 'string' ? data.message : 'Validation error.'),
            code: 'VALIDATION_ERROR',
            details,
          };
        }

        if (typeof data.message === 'string') {
          return {
            error: true,
            message: data.message,
            code: typeof data.code === 'string' ? data.code : 'UNKNOWN_ERROR',
          };
        }
      }

      if (status === 429) {
        return {
          error: true,
          message: 'Too many requests or edge rate-limiting on backend. Please wait a moment and retry.',
          code: 'RATE_LIMITED',
        };
      }
      if (status >= 500) {
        return {
          error: true,
          message: 'Server error. Please try again later.',
          code: 'SERVER_ERROR',
        };
      }
      if (status === 404) {
        return {
          error: true,
          message: 'Resource or endpoint unavailable.',
          code: 'NOT_FOUND',
        };
      }
      if (status === 403) {
        return {
          error: true,
          message: 'Access denied. Administrator privileges required.',
          code: 'FORBIDDEN',
        };
      }
      if (status === 401) {
        return {
          error: true,
          message: 'Session expired. Please log in again.',
          code: 'UNAUTHORIZED',
        };
      }
      return {
        error: true,
        message: `Request failed with status ${status}.`,
        code: 'HTTP_ERROR',
      };
    } else if (error.request || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      const isTimeout = error.code === 'ECONNABORTED' || (error.message && error.message.toLowerCase().includes('timeout'));

      if (isOffline) {
        return {
          error: true,
          message: 'You appear to be offline. Please check your internet connection.',
          code: 'OFFLINE',
        };
      }

      if (isTimeout) {
        return {
          error: true,
          message: 'The server took too long to respond. Please try again.',
          code: 'TIMEOUT',
        };
      }

      return {
        error: true,
        message: "We're having trouble connecting to the administration service. Please try again in a moment.",
        code: 'SERVER_UNAVAILABLE',
      };
    }
  }

  // General JS exception
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  return {
    error: true,
    message: isOffline ? 'No internet signal' : error instanceof Error ? error.message : 'Connection failed',
    code: 'NETWORK_ERROR',
  };
}

export default apiClient;
