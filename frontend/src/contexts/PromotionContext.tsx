import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import type { PromotionalCampaign } from '@/types';
import {
  fetchAuthoritativeCampaigns,
  computeCampaignStatus,
  DEFAULT_CAMPAIGN,
} from '@/services/promotionService';
import {
  hasUserClaimedGiveawayLocally,
  markGiveawayClaimedLocally,
} from '@/services/giveawayService';
import { useAuth } from './AuthContext';

interface PromotionContextType {
  campaigns: PromotionalCampaign[];
  isLoading: boolean;
  activeBannerCampaign: PromotionalCampaign | null;
  activePopupCampaign: PromotionalCampaign | null;
  isPopupOpen: boolean;
  dismissPopup: () => void;
  rearmPopup: () => void;
  refreshCampaigns: () => Promise<void>;
}

const PromotionContext = createContext<PromotionContextType | null>(null);

const LAST_SHOWN_KEY = 'dovi_last_promo_popup_ms';
const DISMISSED_SESSION_KEY = 'dovi_dismissed_session_popups';

function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDailyDisplayCount(campaignId: string, today: string): number {
  try {
    const raw = localStorage.getItem(`dovi_promo_daily_displays_${campaignId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.date === today) {
        return Math.max(0, Number(parsed.count) || 0);
      }
    }
  } catch {}
  return 0;
}

function incrementDailyDisplayCount(campaignId: string, today: string): number {
  const next = getDailyDisplayCount(campaignId, today) + 1;
  try {
    localStorage.setItem(
      `dovi_promo_daily_displays_${campaignId}`,
      JSON.stringify({ date: today, count: next })
    );
  } catch {}
  return next;
}

function readTimestamp(key: string): number {
  try {
    const val = Number(localStorage.getItem(key) || '0');
    return Number.isFinite(val) && val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

function msUntilLocalMidnight(): number {
  const now = new Date();
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    2,
    0
  );
  return Math.max(5000, nextMidnight.getTime() - now.getTime());
}

export function PromotionProvider({ children }: { children: React.ReactNode }) {
  const [campaigns, setCampaigns] = useState<PromotionalCampaign[]>([DEFAULT_CAMPAIGN]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isPopupOpen, setIsPopupOpen] = useState<boolean>(false);
  const [scheduleRevision, setScheduleRevision] = useState<number>(0);
  const isPopupOpenRef = useRef<boolean>(false);
  isPopupOpenRef.current = isPopupOpen;

  const { user } = useAuth();
  const location = useLocation();

  const loadData = useCallback(async () => {
    try {
      const data = await fetchAuthoritativeCampaigns();
      setCampaigns(data);
    } catch {
      setCampaigns([DEFAULT_CAMPAIGN]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();

    const handler = (e: any) => {
      if (e.detail && Array.isArray(e.detail)) {
        setCampaigns(e.detail);
      } else {
        loadData();
      }
    };

    const claimHandler = (e: any) => {
      if (e?.detail?.claimed) {
        setIsPopupOpen(false);
      }
      setScheduleRevision((v) => v + 1);
    };

    const storageHandler = (e: StorageEvent) => {
      if (
        e.key === 'dovi_giveaway_claimed' ||
        e.key === 'dovi_giveaway_claimed_users' ||
        (e.key && e.key.startsWith('dovi_promo_'))
      ) {
        setScheduleRevision((v) => v + 1);
      }
    };

    window.addEventListener('dovi-campaigns-updated', handler);
    window.addEventListener('dovi-giveaway-claimed', claimHandler);
    window.addEventListener('storage', storageHandler);
    return () => {
      window.removeEventListener('dovi-campaigns-updated', handler);
      window.removeEventListener('dovi-giveaway-claimed', claimHandler);
      window.removeEventListener('storage', storageHandler);
    };
  }, [loadData, user?.id]);

  // Compute active eligible campaigns sorted by priority
  const eligibleActiveCampaigns = useMemo(() => {
    return campaigns
      .map((c) => ({ ...c, status: computeCampaignStatus(c) }))
      .filter((c) => c.status === 'ACTIVE')
      .sort((a, b) => (a.priority || 99) - (b.priority || 99));
  }, [campaigns]);

  // Top priority banner campaign
  const activeBannerCampaign = useMemo(() => {
    return eligibleActiveCampaigns.find((c) => c.placements?.homepage_banner) || null;
  }, [eligibleActiveCampaigns]);

  // Top priority popup campaign
  const activePopupCampaign = useMemo(() => {
    return eligibleActiveCampaigns.find((c) => c.placements?.recurring_popup) || null;
  }, [eligibleActiveCampaigns]);

  // Check if current route is a critical path (checkout, payment, cart, auth) where pop-ups must be suppressed
  const isCriticalPath = useMemo(() => {
    const p = location.pathname.toLowerCase();
    return (
      p.startsWith('/checkout') ||
      p.startsWith('/cart') ||
      p.startsWith('/payment') ||
      p.includes('payment') ||
      p.startsWith('/login') ||
      p.startsWith('/register') ||
      p.startsWith('/reset-password')
    );
  }, [location.pathname]);

  // Recurring Pop-up Timer Engine with Daily Display Cap & Claim Stop Controls
  useEffect(() => {
    if (!activePopupCampaign || isCriticalPath || isLoading) {
      setIsPopupOpen(false);
      return;
    }

    const campaignId = activePopupCampaign.id;
    const config = (activePopupCampaign as any).giveaway_config || (activePopupCampaign as any);
    const stopOnClaim = config.stop_permanently_on_claim !== false;
    const identity = { userId: user?.id, email: user?.email };

    if (stopOnClaim) {
      const claimedRemote = Boolean(config.user_has_claimed);
      if (claimedRemote) {
        markGiveawayClaimedLocally(identity);
      }
      if (claimedRemote || hasUserClaimedGiveawayLocally(identity)) {
        setIsPopupOpen(false);
        return;
      }
    }

    const displayLimit = Number(
      config.display_limit_per_customer ?? (activePopupCampaign.is_giveaway ? 3 : 0)
    );
    const today = getLocalDateKey();
    if (displayLimit > 0 && getDailyDisplayCount(campaignId, today) >= displayLimit) {
      setIsPopupOpen(false);
      const midnightTimer = setTimeout(() => {
        setScheduleRevision((v) => v + 1);
      }, Math.min(msUntilLocalMidnight(), 2_147_483_647));
      return () => clearTimeout(midnightTimer);
    }

    const firstDelaySec = Math.max(5, Number(config.first_display_delay_seconds ?? 12));
    const repeatFrequencyHours = Math.max(0.05, Number(config.repeat_frequency_hours ?? 4));
    const closeSuppressionHours = Math.max(
      0.05,
      Number(config.close_suppression_hours ?? repeatFrequencyHours)
    );
    const repeatIntervalMs = repeatFrequencyHours * 3600 * 1000;
    const closeSuppressionMs = closeSuppressionHours * 3600 * 1000;

    const lastShownAt = readTimestamp(`dovi_promo_last_shown_at_${campaignId}`);
    const dismissedAt = readTimestamp(`dovi_promo_dismissed_at_${campaignId}`);
    const nextAllowedAt = Math.max(
      lastShownAt > 0 ? lastShownAt + repeatIntervalMs : 0,
      dismissedAt > 0 ? dismissedAt + closeSuppressionMs : 0
    );
    const remainingCooldownMs = Math.max(0, nextAllowedAt - Date.now());
    const initialDelayMs = Math.max(firstDelaySec * 1000, remainingCooldownMs);

    const tryOpenPopup = () => {
      if (isCriticalPath || isPopupOpenRef.current) return;

      if (stopOnClaim) {
        const claimedRemote = Boolean(config.user_has_claimed);
        if (claimedRemote || hasUserClaimedGiveawayLocally(identity)) {
          setIsPopupOpen(false);
          return;
        }
      }

      const currentDay = getLocalDateKey();
      if (displayLimit > 0 && getDailyDisplayCount(campaignId, currentDay) >= displayLimit) {
        return;
      }

      const now = Date.now();
      const latestShown = readTimestamp(`dovi_promo_last_shown_at_${campaignId}`);
      const latestDismissed = readTimestamp(`dovi_promo_dismissed_at_${campaignId}`);
      const latestAllowed = Math.max(
        latestShown > 0 ? latestShown + repeatIntervalMs : 0,
        latestDismissed > 0 ? latestDismissed + closeSuppressionMs : 0
      );
      if (now < latestAllowed) return;

      setIsPopupOpen(true);
      sessionStorage.setItem(LAST_SHOWN_KEY, String(now));
      try {
        localStorage.setItem(`dovi_promo_last_shown_at_${campaignId}`, String(now));
        incrementDailyDisplayCount(campaignId, currentDay);

        const impressions = Number(localStorage.getItem('dovi_promo_impressions') || '0');
        localStorage.setItem('dovi_promo_impressions', String(impressions + 1));

        let visitorId = localStorage.getItem('dovi_visitor_id');
        if (!visitorId) {
          visitorId = 'v_' + Math.random().toString(36).substring(2, 9);
          localStorage.setItem('dovi_visitor_id', visitorId);
        }
        const reachedVisitors = JSON.parse(localStorage.getItem('dovi_promo_reached_visitors') || '[]');
        if (!reachedVisitors.includes(visitorId)) {
          reachedVisitors.push(visitorId);
          localStorage.setItem('dovi_promo_reached_visitors', JSON.stringify(reachedVisitors));
        }
      } catch {}
    };

    const initialTimer = setTimeout(tryOpenPopup, Math.min(initialDelayMs, 2_147_483_647));

    return () => {
      clearTimeout(initialTimer);
    };
  }, [activePopupCampaign, isCriticalPath, isLoading, user?.id, user?.email, scheduleRevision]);

  const dismissPopup = useCallback(() => {
    setIsPopupOpen(false);
    const now = Date.now();
    sessionStorage.setItem(LAST_SHOWN_KEY, String(now));

    if (activePopupCampaign) {
      const cid = activePopupCampaign.id;
      try {
        localStorage.setItem(`dovi_promo_last_shown_at_${cid}`, String(now));
        localStorage.setItem(`dovi_promo_dismissed_at_${cid}`, String(now));
        localStorage.removeItem(`dovi_promo_suppress_until_${cid}`);
        const dismissed: string[] = JSON.parse(sessionStorage.getItem(DISMISSED_SESSION_KEY) || '[]');
        if (!dismissed.includes(cid)) {
          dismissed.push(cid);
          sessionStorage.setItem(DISMISSED_SESSION_KEY, JSON.stringify(dismissed));
        }
      } catch {}
    }

    setScheduleRevision((v) => v + 1);
  }, [activePopupCampaign]);

  const rearmPopup = useCallback(() => {
    sessionStorage.removeItem(LAST_SHOWN_KEY);
    sessionStorage.removeItem(DISMISSED_SESSION_KEY);
    if (activePopupCampaign) {
      try {
        localStorage.removeItem(`dovi_promo_last_shown_at_${activePopupCampaign.id}`);
        localStorage.removeItem(`dovi_promo_dismissed_at_${activePopupCampaign.id}`);
        localStorage.removeItem(`dovi_promo_suppress_until_${activePopupCampaign.id}`);
      } catch {}
    }
    setScheduleRevision((v) => v + 1);
  }, [activePopupCampaign]);

  return (
    <PromotionContext.Provider
      value={{
        campaigns,
        isLoading,
        activeBannerCampaign,
        activePopupCampaign,
        isPopupOpen,
        dismissPopup,
        rearmPopup,
        refreshCampaigns: loadData,
      }}
    >
      {children}
    </PromotionContext.Provider>
  );
}

export function usePromotion(): PromotionContextType {
  const context = useContext<PromotionContextType | null>(PromotionContext);
  if (!context) {
    throw new Error('usePromotion must be used within a PromotionProvider');
  }
  return context;
}
