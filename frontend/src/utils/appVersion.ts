// ============================================================
// DOVI 2.0 — Semantic Application Version & Release Helpers
// ============================================================

declare const __DOVI_APP_VERSION__: string | undefined;
declare const __DOVI_BUILD_ID__: string | undefined;
declare const __DOVI_BUILT_AT__: string | undefined;

export const APP_VERSION: string =
  typeof __DOVI_APP_VERSION__ !== 'undefined' && __DOVI_APP_VERSION__
    ? __DOVI_APP_VERSION__
    : '1.1.0';

export const APP_BUILD_ID: string =
  typeof __DOVI_BUILD_ID__ !== 'undefined' && __DOVI_BUILD_ID__
    ? __DOVI_BUILD_ID__
    : 'dev';

export const APP_BUILT_AT: string =
  typeof __DOVI_BUILT_AT__ !== 'undefined' && __DOVI_BUILT_AT__
    ? __DOVI_BUILT_AT__
    : '';

export const APP_VERSION_HEADER = 'X-Dovi-App-Version';
export const APP_BUILD_HEADER = 'X-Dovi-Build-Id';

export interface DeployedVersionManifest {
  version: string;
  buildId: string;
  builtAt: string;
  app?: 'storefront' | 'admin';
  swCacheName?: string;
  /**
   * Optional release metadata (populated when Stage B backend policy or CI release metadata provides it)
   */
  releaseType?: 'normal' | 'important' | 'critical';
  minSupportedVersion?: string;
  releaseNotes?: string;
}

export interface UpgradeRequiredDetail {
  currentVersion: string;
  requiredVersion?: string;
  minSupportedVersion?: string;
  message?: string;
  releaseNotes?: string;
  source: 'backend-426' | 'policy';
}

export const UPGRADE_REQUIRED_EVENT = 'dovi-upgrade-required';

/**
 * Parses a semantic version string (e.g. "1.2.3" or "v1.2.3-rc.1") into numeric [major, minor, patch].
 */
export function parseSemver(version?: string | null): [number, number, number] {
  if (!version || typeof version !== 'string') return [0, 0, 0];
  const cleaned = version.trim().replace(/^v/i, '').split('-')[0].split('+')[0];
  const parts = cleaned.split('.').map((n) => {
    const parsed = parseInt(n, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

/**
 * Compares two semantic versions.
 * Returns -1 if a < b, 0 if a === b, 1 if a > b.
 */
export function compareSemver(a?: string | null, b?: string | null): -1 | 0 | 1 {
  const [aMaj, aMin, aPat] = parseSemver(a);
  const [bMaj, bMin, bPat] = parseSemver(b);
  if (aMaj !== bMaj) return aMaj < bMaj ? -1 : 1;
  if (aMin !== bMin) return aMin < bMin ? -1 : 1;
  if (aPat !== bPat) return aPat < bPat ? -1 : 1;
  return 0;
}

/**
 * Returns true if `current` is strictly below `minimum`.
 */
export function isVersionBelow(current?: string | null, minimum?: string | null): boolean {
  if (!minimum) return false;
  return compareSemver(current, minimum) < 0;
}

/**
 * Returns true when the deployed manifest represents a newer version or newer build
 * than the currently running bundle.
 */
export function isNewerDeployedBuild(
  deployed: Pick<DeployedVersionManifest, 'version' | 'buildId'> | null | undefined,
  currentVersion: string = APP_VERSION,
  currentBuildId: string = APP_BUILD_ID
): boolean {
  if (!deployed || !deployed.version) return false;
  const cmp = compareSemver(deployed.version, currentVersion);
  if (cmp > 0) return true;
  if (
    cmp === 0 &&
    Boolean(deployed.buildId) &&
    Boolean(currentBuildId) &&
    currentBuildId !== 'dev' &&
    deployed.buildId !== 'dev' &&
    deployed.buildId !== currentBuildId
  ) {
    return true;
  }
  return false;
}

/**
 * Protects active checkout, payment, and Save2Own checkout routes from being
 * interrupted by automatic reloads or background SW activation.
 */
export function isProtectedTransactionRoute(
  pathname: string = typeof window !== 'undefined' ? window.location.pathname : ''
): boolean {
  const path = (pathname || '').toLowerCase();
  if (path.startsWith('/checkout')) return true;
  if (path.startsWith('/payment')) return true;
  if (/^\/save2own\/.*\/checkout/.test(path)) return true;
  if (/^\/save2own\/goals\/[^/]+/.test(path)) return true;
  return false;
}

/**
 * CORS-safe header gate:
 * - Always attaches X-Dovi-App-Version / X-Dovi-Build-Id on same-origin requests.
 * - For cross-origin requests (e.g. Render backend), attaches them ONLY when
 *   VITE_ENABLE_CROSS_ORIGIN_VERSION_HEADERS='true' (enabled in Stage B once
 *   Render's CORS_ALLOW_HEADERS whitelists x-dovi-app-version and x-dovi-build-id).
 */
export function shouldAttachAppVersionHeaders(
  requestUrl?: string,
  baseURL?: string,
  allowCrossOriginEnv?: string
): boolean {
  const envFlag =
    allowCrossOriginEnv !== undefined
      ? allowCrossOriginEnv
      : (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_ENABLE_CROSS_ORIGIN_VERSION_HEADERS);
  if (String(envFlag).toLowerCase() === 'true') {
    return true;
  }
  if (typeof window === 'undefined' || !window.location?.origin) {
    return false;
  }
  try {
    const resolved = new URL(requestUrl || '', baseURL || window.location.origin);
    return resolved.origin === window.location.origin;
  } catch {
    return false;
  }
}

/**
 * Emits a standardized global event when the backend rejects a request with
 * HTTP 426 Upgrade Required (or explicit UPGRADE_REQUIRED error code).
 */
export function dispatchUpgradeRequired(detail: Omit<UpgradeRequiredDetail, 'currentVersion'>): void {
  if (typeof window === 'undefined') return;
  const payload: UpgradeRequiredDetail = {
    currentVersion: APP_VERSION,
    ...detail,
  };
  window.dispatchEvent(new CustomEvent<UpgradeRequiredDetail>(UPGRADE_REQUIRED_EVENT, { detail: payload }));
}
