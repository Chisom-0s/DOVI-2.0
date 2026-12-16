import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  homepageRotationApi,
  INTERVAL_PRESET_OPTIONS,
  type AdminSectionRotationConfig,
  type RotationMode,
} from '@/api/homepageRotation';

interface SectionRotationControlsProps {
  sectionId: string;
  sectionKey: string;
  sectionTitle: string;
  poolVersion: number;
  onDisplayCountSynced?: (nextLimit: number) => void;
}

const NON_ROTATABLE_KEYS = new Set([
  'SPECIAL_PROMO',
  'SAVE2OWN',
  'ALL_PRODUCTS',
  'FEATURED_CATEGORIES',
  'TOP_VENDORS',
]);

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Not scheduled yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatCountdown(targetIso: string | null | undefined, serverOffsetMs: number, nowMs: number): string {
  if (!targetIso) return '—';
  const targetMs = new Date(targetIso).getTime();
  if (Number.isNaN(targetMs)) return '—';
  const serverNowMs = nowMs + serverOffsetMs;
  const remainingSec = Math.max(0, Math.floor((targetMs - serverNowMs) / 1000));
  if (remainingSec === 0) return 'Due now (rotating on next sync)';
  const hrs = Math.floor(remainingSec / 3600);
  const mins = Math.floor((remainingSec % 3600) / 60);
  const secs = remainingSec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export default function SectionRotationControls({
  sectionId,
  sectionKey,
  sectionTitle,
  poolVersion,
  onDisplayCountSynced,
}: SectionRotationControlsProps) {
  const isRotatable = !NON_ROTATABLE_KEYS.has((sectionKey || '').toUpperCase().trim());

  const [config, setConfig] = useState<AdminSectionRotationConfig | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isReshuffling, setIsReshuffling] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  // Editable form state
  const [rotationEnabled, setRotationEnabled] = useState(true);
  const [rotationMode, setRotationMode] = useState<RotationMode>('TIMER');
  const [intervalPreset, setIntervalPreset] = useState<string>('5');
  const [customIntervalMinutes, setCustomIntervalMinutes] = useState<string>('5');
  const [displayCount, setDisplayCount] = useState<string>('8');

  // Server-time offset so countdown uses authoritative server clock
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());

  const presetValues = useMemo(
    () => new Set(INTERVAL_PRESET_OPTIONS.map((o) => String(o.minutes))),
    []
  );

  const hydrateFromServer = useCallback(
    (data: AdminSectionRotationConfig) => {
      setConfig(data);
      setRotationEnabled(Boolean(data.rotation_enabled));
      setRotationMode(data.rotation_mode === 'REFRESH' ? 'REFRESH' : 'TIMER');
      const minsStr = String(data.rotation_interval_minutes || 5);
      if (presetValues.has(minsStr)) {
        setIntervalPreset(minsStr);
      } else {
        setIntervalPreset('CUSTOM');
      }
      setCustomIntervalMinutes(minsStr);
      setDisplayCount(String(data.display_count || data.section_display_limit || 8));

      if (data.server_time) {
        const srvMs = new Date(data.server_time).getTime();
        if (!Number.isNaN(srvMs)) {
          setServerOffsetMs(srvMs - Date.now());
        }
      }
    },
    [presetValues]
  );

  const fetchRotationDetail = useCallback(async () => {
    if (!isRotatable || !sectionId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const detail = await homepageRotationApi.getDetail(sectionId);
      hydrateFromServer(detail);
    } catch (err: any) {
      setLoadError(err?.message || 'Could not load rotation settings from the server.');
    } finally {
      setIsLoading(false);
    }
  }, [isRotatable, sectionId, hydrateFromServer]);

  useEffect(() => {
    void fetchRotationDetail();
  }, [fetchRotationDetail, poolVersion]);

  // 1-second UI tick for the server-synced next-rotation countdown when TIMER mode is active
  useEffect(() => {
    if (!config?.rotation_enabled || config.rotation_mode !== 'TIMER' || !config.next_rotation_at) {
      return;
    }
    const timer = setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [config?.rotation_enabled, config?.rotation_mode, config?.next_rotation_at]);

  if (!isRotatable) {
    return null;
  }

  const effectiveIntervalMinutes =
    intervalPreset === 'CUSTOM' ? Number(customIntervalMinutes) : Number(intervalPreset);

  const handleSaveSettings = async () => {
    const parsedDisplay = Number(displayCount);
    if (!Number.isInteger(parsedDisplay) || parsedDisplay < 1 || parsedDisplay > 50) {
      toast.error('Number of displayed products must be a whole number between 1 and 50.');
      return;
    }
    if (
      rotationMode === 'TIMER' &&
      (!Number.isInteger(effectiveIntervalMinutes) ||
        effectiveIntervalMinutes < 1 ||
        effectiveIntervalMinutes > 10080)
    ) {
      toast.error('Rotation interval must be between 1 and 10,080 minutes (7 days).');
      return;
    }

    setIsSaving(true);
    try {
      const updated = await homepageRotationApi.updateSettings(sectionId, {
        rotation_enabled: rotationEnabled,
        rotation_mode: rotationMode,
        rotation_interval_minutes:
          rotationMode === 'TIMER' ? effectiveIntervalMinutes : config?.rotation_interval_minutes || 5,
        display_count: parsedDisplay,
      });
      hydrateFromServer(updated);
      onDisplayCountSynced?.(updated.display_count);
      toast.success(`Rotation settings saved for ${sectionTitle}.`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save rotation settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleManualReshuffle = async () => {
    setIsReshuffling(true);
    try {
      const res = await homepageRotationApi.reshuffleNow(sectionId);
      if (res?.rotation) {
        hydrateFromServer(res.rotation);
      } else {
        await fetchRotationDetail();
      }
      toast.success(res?.message || `Reshuffled ${sectionTitle} successfully.`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to reshuffle products.');
    } finally {
      setIsReshuffling(false);
    }
  };

  return (
    <div style={panelWrapperStyles}>
      {/* Top Header */}
      <div style={panelHeaderStyles}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
              Dynamic Product Rotation Engine
            </h4>
            {config && (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  backgroundColor: config.rotation_enabled ? '#ecfdf5' : '#f1f5f9',
                  color: config.rotation_enabled ? '#047857' : '#475569',
                  border: `1px solid ${config.rotation_enabled ? '#a7f3d0' : '#cbd5e1'}`,
                }}
              >
                {config.rotation_enabled
                  ? config.rotation_mode === 'TIMER'
                    ? `Timer Active · Every ${config.rotation_interval_minutes}m`
                    : 'Refresh Mode Active'
                  : 'Rotation Paused'}
              </span>
            )}
            {config && (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  backgroundColor:
                    config.last_rotation_status === 'OK'
                      ? '#eff6ff'
                      : config.last_rotation_status === 'SKIPPED'
                      ? '#fffbeb'
                      : '#fef2f2',
                  color:
                    config.last_rotation_status === 'OK'
                      ? '#1d4ed8'
                      : config.last_rotation_status === 'SKIPPED'
                      ? '#b45309'
                      : '#b91c1c',
                }}
              >
                Last Run: {config.last_rotation_status} · Cycle #{config.rotation_cycle}
              </span>
            )}
          </div>
          <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: '#475569' }}>
            Automatically rotates products from your approved pool below so {sectionTitle} stays fresh across desktop, mobile, and installed PWAs.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={isLoading || isReshuffling}
            onClick={() => void fetchRotationDetail()}
            style={secondaryBtnStyles}
          >
            {isLoading ? 'Syncing...' : 'Refresh Status'}
          </button>
          <button
            type="button"
            disabled={isReshuffling || isLoading}
            onClick={() => void handleManualReshuffle()}
            style={reshuffleBtnStyles}
          >
            {isReshuffling ? 'Reshuffling...' : 'Manually Reshuffle Now'}
          </button>
        </div>
      </div>

      {loadError && (
        <div style={errorBoxStyles}>
          <strong>Unable to sync rotation settings:</strong> {loadError}
        </div>
      )}

      {/* Configuration Controls Grid */}
      <div style={controlsGridStyles}>
        {/* 1. Enabled / Disabled */}
        <div style={fieldBoxStyles}>
          <label style={labelStyles}>Rotation Status</label>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer',
              fontSize: '13px',
              fontWeight: 600,
              color: '#0f172a',
              marginTop: '4px',
            }}
          >
            <input
              type="checkbox"
              checked={rotationEnabled}
              onChange={(e) => setRotationEnabled(e.target.checked)}
              style={{ width: '17px', height: '17px', accentColor: '#ff7a00' }}
            />
            <span>{rotationEnabled ? 'Enabled (Automatic Rotation On)' : 'Disabled (Keep Active Selection Fixed)'}</span>
          </label>
        </div>

        {/* 2. Rotation Mode */}
        <div style={fieldBoxStyles}>
          <label htmlFor={`rot-mode-${sectionId}`} style={labelStyles}>
            Rotation Mode
          </label>
          <select
            id={`rot-mode-${sectionId}`}
            value={rotationMode}
            onChange={(e) => setRotationMode(e.target.value as RotationMode)}
            style={inputStyles}
          >
            <option value="TIMER">Timer-Based Rotation (Default — Global Sync)</option>
            <option value="REFRESH">Refresh-Based Rotation (Session-Specific)</option>
          </select>
          <span style={helperTextStyles}>
            {rotationMode === 'TIMER'
              ? 'All customers see the same active batch until the server timer advances.'
              : 'Each customer gets a fresh eligible batch on genuine page refresh without affecting other shoppers.'}
          </span>
        </div>

        {/* 3. Rotation Interval (Timer Mode) */}
        {rotationMode === 'TIMER' && (
          <div style={fieldBoxStyles}>
            <label htmlFor={`rot-interval-${sectionId}`} style={labelStyles}>
              Rotation Interval
            </label>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <select
                id={`rot-interval-${sectionId}`}
                value={intervalPreset}
                onChange={(e) => {
                  const val = e.target.value;
                  setIntervalPreset(val);
                  if (val !== 'CUSTOM') setCustomIntervalMinutes(val);
                }}
                style={{ ...inputStyles, flex: 1 }}
              >
                {INTERVAL_PRESET_OPTIONS.map((opt) => (
                  <option key={opt.minutes} value={String(opt.minutes)}>
                    {opt.label}
                  </option>
                ))}
                <option value="CUSTOM">Custom interval (minutes)...</option>
              </select>
              {intervalPreset === 'CUSTOM' && (
                <input
                  type="number"
                  min={1}
                  max={10080}
                  value={customIntervalMinutes}
                  onChange={(e) => setCustomIntervalMinutes(e.target.value)}
                  placeholder="Mins"
                  aria-label="Custom interval in minutes"
                  style={{ ...inputStyles, width: '92px' }}
                />
              )}
            </div>
            <span style={helperTextStyles}>
              Authoritative server clock (1–10,080 minutes). Persists across restarts &amp; refreshes.
            </span>
          </div>
        )}

        {/* 4. Number of Products Displayed */}
        <div style={fieldBoxStyles}>
          <label htmlFor={`rot-count-${sectionId}`} style={labelStyles}>
            Products Displayed Per Rotation
          </label>
          <input
            id={`rot-count-${sectionId}`}
            type="number"
            min={1}
            max={50}
            value={displayCount}
            onChange={(e) => setDisplayCount(e.target.value)}
            style={inputStyles}
          />
          <span style={helperTextStyles}>
            Eligible approved pool: <strong>{config?.eligible_pool_count ?? 0}</strong> products
          </span>
        </div>
      </div>

      {/* Save Action + Schedule Telemetry Row */}
      <div style={telemetryBarStyles}>
        <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', fontSize: '12px', color: '#334155' }}>
          <div>
            <span style={{ color: '#64748b', display: 'block' }}>Last Rotation</span>
            <strong>{formatTimestamp(config?.last_rotated_at)}</strong>
          </div>
          {config?.rotation_enabled && config?.rotation_mode === 'TIMER' && (
            <>
              <div>
                <span style={{ color: '#64748b', display: 'block' }}>Next Scheduled Rotation</span>
                <strong>{formatTimestamp(config?.next_rotation_at)}</strong>
              </div>
              <div>
                <span style={{ color: '#64748b', display: 'block' }}>Next Rotation In</span>
                <strong style={{ color: '#ea580c' }}>
                  {formatCountdown(config?.next_rotation_at, serverOffsetMs, nowTickMs)}
                </strong>
              </div>
            </>
          )}
          {config?.last_rotation_error && (
            <div style={{ color: '#b91c1c' }}>
              <span style={{ display: 'block', fontWeight: 700 }}>Note</span>
              <span>{config.last_rotation_error}</span>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={isSaving || isLoading}
          onClick={() => void handleSaveSettings()}
          style={saveBtnStyles}
        >
          {isSaving ? 'Saving Settings...' : 'Save Rotation Settings'}
        </button>
      </div>

      {/* Live Preview of Currently Active Rotated Selection */}
      {config && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f172a' }}>
              Current Active Selection Preview ({config.active_products_preview?.length || 0} of{' '}
              {config.eligible_pool_count} approved products)
            </span>
            <button
              type="button"
              onClick={() => setShowHistory((prev) => !prev)}
              style={linkToggleBtnStyles}
            >
              {showHistory
                ? 'Hide Rotation History'
                : `View Rotation History (${config.history?.length || 0})`}
            </button>
          </div>

          {!config.active_products_preview || config.active_products_preview.length === 0 ? (
            <div style={emptyPreviewStyles}>
              No active products selected yet. Add published, in-stock products to {sectionTitle} below.
            </div>
          ) : (
            <div style={previewGridStyles}>
              {config.active_products_preview.map((item, idx) => (
                <div key={item.id} style={previewCardStyles}>
                  <span style={slotBadgeStyles}>#{idx + 1}</span>
                  <img
                    src={item.primary_image_url || '/logo.jpg'}
                    alt={item.name}
                    style={previewImgStyles}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = '/logo.jpg';
                    }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#0f172a',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                      title={item.name}
                    >
                      {item.name}
                    </div>
                    <div style={{ fontSize: '11px', color: '#ea580c', fontWeight: 700 }}>
                      {item.price ? `₦${Number(item.price).toLocaleString()}` : '—'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Rotation History Table */}
      {showHistory && config?.history && (
        <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
          <h5 style={{ margin: '0 0 8px 0', fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
            Recent Rotation History
          </h5>
          {config.history.length === 0 ? (
            <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>No rotation events recorded yet.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={historyTableStyles}>
                <thead>
                  <tr>
                    <th style={thStyles}>Time</th>
                    <th style={thStyles}>Trigger</th>
                    <th style={thStyles}>Mode</th>
                    <th style={thStyles}>Status</th>
                    <th style={thStyles}>Selected Products</th>
                  </tr>
                </thead>
                <tbody>
                  {config.history.map((entry) => (
                    <tr key={entry.id}>
                      <td style={tdStyles}>{formatTimestamp(entry.rotated_at)}</td>
                      <td style={tdStyles}>
                        <strong>{entry.trigger_type}</strong>
                        {entry.triggered_by_email ? ` (${entry.triggered_by_email})` : ''}
                      </td>
                      <td style={tdStyles}>{entry.rotation_mode}</td>
                      <td style={tdStyles}>{entry.status}</td>
                      <td style={tdStyles}>
                        {(entry.products || []).map((p) => p.name).join(', ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const panelWrapperStyles: React.CSSProperties = {
  backgroundColor: '#f8fafc',
  border: '1px solid #fed7aa',
  borderRadius: '10px',
  padding: '18px',
  display: 'flex',
  flexDirection: 'column',
  gap: '14px',
};

const panelHeaderStyles: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'flex-start',
  flexWrap: 'wrap',
  gap: '12px',
};

const controlsGridStyles: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: '12px',
};

const fieldBoxStyles: React.CSSProperties = {
  backgroundColor: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '8px',
  padding: '10px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
};

const labelStyles: React.CSSProperties = {
  fontSize: '11.5px',
  fontWeight: 700,
  color: '#475569',
  textTransform: 'uppercase',
  letterSpacing: '0.03em',
};

const inputStyles: React.CSSProperties = {
  padding: '7px 10px',
  borderRadius: '6px',
  border: '1px solid #cbd5e1',
  fontSize: '13px',
  color: '#0f172a',
  backgroundColor: '#ffffff',
};

const helperTextStyles: React.CSSProperties = {
  fontSize: '11px',
  color: '#64748b',
  lineHeight: 1.35,
};

const telemetryBarStyles: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '12px',
  padding: '10px 12px',
  backgroundColor: '#ffffff',
  borderRadius: '8px',
  border: '1px solid #e2e8f0',
};

const saveBtnStyles: React.CSSProperties = {
  backgroundColor: '#ff7a00',
  color: '#ffffff',
  border: 'none',
  borderRadius: '8px',
  padding: '9px 16px',
  fontSize: '12.5px',
  fontWeight: 700,
  cursor: 'pointer',
};

const reshuffleBtnStyles: React.CSSProperties = {
  backgroundColor: '#059669',
  color: '#ffffff',
  border: 'none',
  borderRadius: '7px',
  padding: '8px 14px',
  fontSize: '12px',
  fontWeight: 700,
  cursor: 'pointer',
};

const secondaryBtnStyles: React.CSSProperties = {
  backgroundColor: '#ffffff',
  color: '#334155',
  border: '1px solid #cbd5e1',
  borderRadius: '7px',
  padding: '8px 12px',
  fontSize: '12px',
  fontWeight: 600,
  cursor: 'pointer',
};

const linkToggleBtnStyles: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#ea580c',
  fontSize: '12px',
  fontWeight: 700,
  cursor: 'pointer',
  textDecoration: 'underline',
};

const errorBoxStyles: React.CSSProperties = {
  backgroundColor: '#fef2f2',
  border: '1px solid #fecaca',
  color: '#991b1b',
  borderRadius: '8px',
  padding: '10px 12px',
  fontSize: '12.5px',
};

const previewGridStyles: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))',
  gap: '8px',
};

const previewCardStyles: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  padding: '8px',
  backgroundColor: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '8px',
  position: 'relative',
};

const slotBadgeStyles: React.CSSProperties = {
  fontSize: '10px',
  fontWeight: 800,
  color: '#ea580c',
  backgroundColor: '#fff7ed',
  border: '1px solid #fed7aa',
  borderRadius: '4px',
  padding: '1px 5px',
};

const previewImgStyles: React.CSSProperties = {
  width: '36px',
  height: '36px',
  borderRadius: '6px',
  objectFit: 'cover',
  flexShrink: 0,
  border: '1px solid #e2e8f0',
};

const emptyPreviewStyles: React.CSSProperties = {
  padding: '12px',
  backgroundColor: '#ffffff',
  border: '1px dashed #cbd5e1',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#64748b',
};

const historyTableStyles: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: '12px',
  backgroundColor: '#ffffff',
  borderRadius: '8px',
  overflow: 'hidden',
};

const thStyles: React.CSSProperties = {
  textAlign: 'left',
  padding: '8px 10px',
  backgroundColor: '#f1f5f9',
  color: '#334155',
  fontWeight: 700,
  borderBottom: '1px solid #e2e8f0',
};

const tdStyles: React.CSSProperties = {
  padding: '8px 10px',
  borderBottom: '1px solid #f1f5f9',
  color: '#334155',
  verticalAlign: 'top',
};
