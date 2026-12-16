// ============================================================
// DOVI 2.0 — Storefront Dynamic Featured Rotation Sync Client
// Supports globally consistent TIMER rotation and session-stable
// REFRESH rotation across Desktop Web, Mobile Web, and Installed PWAs.
// ============================================================

import apiClient from './client';
import type { ProductSummary, SectionRotationMetadata } from '@/types';

export const ROTATION_BROADCAST_CHANNEL = 'dovi-featured-rotation-sync';
const REFRESH_PREV_STORAGE_KEY = 'dovi_featured_refresh_prev_v1';

export interface ActiveRotationSectionPayload extends SectionRotationMetadata {
  section_title?: string;
  section_name?: string;
  products?: any[];
}

export interface ActiveRotationsResponse {
  server_time: string;
  earliest_next_rotation_at: string | null;
  sections: ActiveRotationSectionPayload[];
}

// ---------------------------------------------------------------------------
// Session-scoped Refresh Seed (created ONCE per genuine document load)
// Stays constant across React rerenders, in-app navigation, and background
// syncs; regenerates ONLY on a genuine page refresh or fresh PWA launch.
// ---------------------------------------------------------------------------
let pageSessionRefreshSeed: string | null = null;
let initialRefreshPrevSnapshot: Record<string, string[]> | null = null;
let serverClockOffsetMs = 0;

function generateRandomSeed(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(8);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // fallback below
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getPageSessionRefreshSeed(): string {
  if (!pageSessionRefreshSeed) {
    pageSessionRefreshSeed = generateRandomSeed();
  }
  return pageSessionRefreshSeed;
}

/**
 * Returns the previous page load's shown product IDs per Refresh-mode section
 * (captured once at document load so background polls within the same page
 * session send the exact same anti-repetition hint and never reshuffle).
 */
export function getInitialRefreshPrevMap(): Record<string, string[]> {
  if (initialRefreshPrevSnapshot !== null) {
    return initialRefreshPrevSnapshot;
  }
  const parsed: Record<string, string[]> = {};
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(REFRESH_PREV_STORAGE_KEY);
      if (raw) {
        const obj = JSON.parse(raw);
        if (obj && typeof obj === 'object') {
          for (const [key, val] of Object.entries(obj)) {
            if (Array.isArray(val)) {
              parsed[String(key)] = val.map(String).slice(0, 50);
            }
          }
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  initialRefreshPrevSnapshot = parsed;
  return initialRefreshPrevSnapshot;
}

/**
 * Saves the current page session's shown product IDs for Refresh-mode sections
 * so the NEXT genuine browser/PWA refresh avoids repeating the same products.
 */
export function recordRefreshShownSelection(sectionKey: string, productIds: string[]): void {
  if (!sectionKey || !Array.isArray(productIds) || productIds.length === 0) return;
  try {
    if (typeof sessionStorage === 'undefined') return;
    let current: Record<string, string[]> = {};
    const raw = sessionStorage.getItem(REFRESH_PREV_STORAGE_KEY);
    if (raw) {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === 'object') current = obj;
    }
    current[sectionKey] = productIds.map(String).slice(0, 50);
    sessionStorage.setItem(REFRESH_PREV_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

export function buildRotationQueryParams(extra?: Record<string, any>): Record<string, any> {
  const params: Record<string, any> = {
    refresh_seed: getPageSessionRefreshSeed(),
    ...(extra || {}),
  };
  const prevMap = getInitialRefreshPrevMap();
  if (Object.keys(prevMap).length > 0) {
    try {
      const serialized = JSON.stringify(prevMap);
      if (serialized.length <= 4096) {
        params.prev = serialized;
      }
    } catch {
      // ignore
    }
  }
  return params;
}

export function updateServerClockOffset(serverTimeIso?: string | null): number {
  if (!serverTimeIso) return serverClockOffsetMs;
  const serverMs = new Date(serverTimeIso).getTime();
  if (Number.isFinite(serverMs)) {
    serverClockOffsetMs = serverMs - Date.now();
  }
  return serverClockOffsetMs;
}

export function getServerNowMs(): number {
  return Date.now() + serverClockOffsetMs;
}

/**
 * Computes milliseconds until the earliest active TIMER-mode section's next
 * scheduled rotation using authoritative server time (never customer clock).
 * Returns null if no TIMER-mode section is active.
 */
export function computeNextRotationDelayMs(
  rotations: Array<SectionRotationMetadata | null | undefined>,
  serverTimeIso?: string | null
): number | null {
  if (serverTimeIso) {
    updateServerClockOffset(serverTimeIso);
  }
  let earliestMs: number | null = null;
  for (const rot of rotations) {
    if (!rot || !rot.rotation_enabled || rot.rotation_mode !== 'TIMER' || !rot.next_rotation_at) {
      continue;
    }
    const ts = new Date(rot.next_rotation_at).getTime();
    if (!Number.isFinite(ts)) continue;
    if (earliestMs === null || ts < earliestMs) {
      earliestMs = ts;
    }
  }
  if (earliestMs === null) return null;

  const serverNow = getServerNowMs();
  // Fire 1.2s after the authoritative boundary so server rotation is guaranteed ready
  const rawDelay = earliestMs - serverNow + 1200;
  // Clamp safely to prevent tight loops or excessively long timers
  const MIN_DELAY_MS = 5_000;
  const MAX_DELAY_MS = 30 * 60 * 1000;
  return Math.max(MIN_DELAY_MS, Math.min(MAX_DELAY_MS, rawDelay));
}

export function hasDueTimerRotation(
  rotations: Array<SectionRotationMetadata | null | undefined>
): boolean {
  const serverNow = getServerNowMs();
  for (const rot of rotations) {
    if (!rot || !rot.rotation_enabled || rot.rotation_mode !== 'TIMER' || !rot.next_rotation_at) {
      continue;
    }
    const ts = new Date(rot.next_rotation_at).getTime();
    if (Number.isFinite(ts) && serverNow >= ts) {
      return true;
    }
  }
  return false;
}

let pendingActiveRotationFetch: Promise<ActiveRotationsResponse | null> | null = null;

/**
 * Fetches the authoritative active rotated selections from
 * GET /api/v1/homepage/rotations/active/ (never cached).
 */
export async function fetchActiveFeaturedRotations(options?: {
  includeProducts?: boolean;
}): Promise<ActiveRotationsResponse | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }
  if (pendingActiveRotationFetch) {
    return pendingActiveRotationFetch;
  }

  pendingActiveRotationFetch = (async () => {
    try {
      const params = buildRotationQueryParams({
        include_products: options?.includeProducts ? 'true' : undefined,
        _ts: Date.now(),
      });
      const { data } = await apiClient.get<ActiveRotationsResponse>(
        '/api/v1/homepage/rotations/active/',
        { params }
      );
      if (data?.server_time) {
        updateServerClockOffset(data.server_time);
      }
      if (Array.isArray(data?.sections)) {
        for (const sec of data.sections) {
          if (sec.rotation_enabled && sec.rotation_mode === 'REFRESH' && Array.isArray(sec.active_product_ids)) {
            recordRefreshShownSelection(sec.section_key, sec.active_product_ids);
          }
        }
      }
      return data || null;
    } catch {
      return null;
    } finally {
      pendingActiveRotationFetch = null;
    }
  })();

  return pendingActiveRotationFetch;
}

/**
 * Broadcasts fresh timer-based rotation updates across sibling tabs so open
 * tabs stay synchronized without duplicate backend requests.
 */
export function broadcastRotationSync(payload: ActiveRotationsResponse, senderId: string): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const channel = new BroadcastChannel(ROTATION_BROADCAST_CHANNEL);
    channel.postMessage({ type: 'ROTATION_SYNC', senderId, payload, timestamp: Date.now() });
    channel.close();
  } catch {
    // ignore BroadcastChannel failures
  }
}

export function subscribeToRotationBroadcast(
  senderId: string,
  onSync: (payload: ActiveRotationsResponse) => void
): () => void {
  if (typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  try {
    const channel = new BroadcastChannel(ROTATION_BROADCAST_CHANNEL);
    channel.onmessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (msg?.type === 'ROTATION_SYNC' && msg.senderId !== senderId && msg.payload) {
        onSync(msg.payload as ActiveRotationsResponse);
      }
    };
    return () => {
      try {
        channel.close();
      } catch {
        // ignore
      }
    };
  } catch {
    return () => {};
  }
}

export function __resetRotationSessionForTests(): void {
  pageSessionRefreshSeed = null;
  initialRefreshPrevSnapshot = null;
  serverClockOffsetMs = 0;
}

export type RotatedProductResolver = (raw: any) => ProductSummary;
