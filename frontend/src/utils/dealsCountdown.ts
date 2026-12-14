// ============================================================
// DOVI 2.0 — Authoritative Deals & Discounts Campaign Countdown
// Single consistent campaign end date: 1 January 2027 (WAT / UTC+1)
// Dynamically computes remaining time and expired state; never negative.
// ============================================================

export const DEALS_CAMPAIGN_END_ISO = '2027-01-01T23:59:59+01:00';
export const LEGACY_BUGGY_END_DATE_PREFIX = '2028-12-31';

export interface DealsCountdownUnit {
  value: string;
  label: 'DAYS' | 'HRS' | 'MINS' | 'SECS';
}

export interface DealsCountdownState {
  endDateIso: string;
  remainingMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  paddedDays: string;
  paddedHours: string;
  paddedMinutes: string;
  paddedSeconds: string;
  units: DealsCountdownUnit[];
  isExpired: boolean;
  /** Compact 4-unit countdown string (e.g. "05 DAYS : 12 HRS : 34 MINS : 56 SECS") or "Offer Ended" when expired */
  formatted: string;
  /** Short badge label matching the 4-unit countdown without "Ends in" prefix, or "Offer Ended" when expired */
  badgeText: string;
}

/**
 * Normalizes a deal end_time string so legacy 2028-12-31 placeholder dates
 * (the 750-day bug) and empty values resolve to the consistent 1 January 2027
 * campaign end date, while respecting intentional admin-configured dates.
 */
export function normalizeDealsEndTime(endTime?: string | null): string {
  const raw = typeof endTime === 'string' ? endTime.trim() : '';
  if (!raw || raw.startsWith(LEGACY_BUGGY_END_DATE_PREFIX)) {
    return DEALS_CAMPAIGN_END_ISO;
  }
  const parsed = new Date(raw).getTime();
  if (Number.isNaN(parsed)) {
    return DEALS_CAMPAIGN_END_ISO;
  }
  return raw;
}

/**
 * Computes the dynamic real-time countdown state from an end date relative to `asOfDate`.
 * Always outputs all 4 compact units (DAYS, HRS, MINS, SECS) and is guaranteed
 * never to return negative values.
 */
export function getDealsCountdownState(
  endTime?: string | null,
  asOfDate: Date = new Date()
): DealsCountdownState {
  const endDateIso = normalizeDealsEndTime(endTime);
  const endMs = new Date(endDateIso).getTime();
  const nowMs = asOfDate.getTime();
  const diff = endMs - nowMs;

  if (Number.isNaN(endMs) || diff <= 0) {
    return {
      endDateIso,
      remainingMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      paddedDays: '00',
      paddedHours: '00',
      paddedMinutes: '00',
      paddedSeconds: '00',
      units: [
        { value: '00', label: 'DAYS' },
        { value: '00', label: 'HRS' },
        { value: '00', label: 'MINS' },
        { value: '00', label: 'SECS' },
      ],
      isExpired: true,
      formatted: 'Offer Ended',
      badgeText: 'Offer Ended',
    };
  }

  const totalHours = Math.floor(diff / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diff % (1000 * 60)) / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');

  const paddedDays = pad(days);
  const paddedHours = pad(hours);
  const paddedMinutes = pad(minutes);
  const paddedSeconds = pad(seconds);

  const formatted = `${paddedDays} DAYS : ${paddedHours} HRS : ${paddedMinutes} MINS : ${paddedSeconds} SECS`;

  return {
    endDateIso,
    remainingMs: diff,
    days,
    hours,
    minutes,
    seconds,
    paddedDays,
    paddedHours,
    paddedMinutes,
    paddedSeconds,
    units: [
      { value: paddedDays, label: 'DAYS' },
      { value: paddedHours, label: 'HRS' },
      { value: paddedMinutes, label: 'MINS' },
      { value: paddedSeconds, label: 'SECS' },
    ],
    isExpired: false,
    formatted,
    badgeText: formatted,
  };
}
