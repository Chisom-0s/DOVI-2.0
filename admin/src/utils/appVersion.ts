// ============================================================
// DOVI Admin — Semantic Application Version & CORS-Safe Header Helpers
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
