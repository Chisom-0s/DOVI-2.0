import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  adminReleasesApi,
  type ActiveReleasePolicy,
  type AdoptionMetricsResponse,
  type AppReleaseRecord,
  type DeployedManifestProbe,
  type ReleaseType,
} from '@/api/releases';

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export default function AppUpdatesPage() {
  const [releases, setReleases] = useState<AppReleaseRecord[]>([]);
  const [deployedManifest, setDeployedManifest] = useState<DeployedManifestProbe | null>(null);
  const [activePolicy, setActivePolicy] = useState<ActiveReleasePolicy | null>(null);
  const [adoption, setAdoption] = useState<AdoptionMetricsResponse | null>(null);
  const [staleDays, setStaleDays] = useState<number>(7);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [backendError, setBackendError] = useState<string | null>(null);

  // Release draft/edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [version, setVersion] = useState('');
  const [releaseId, setReleaseId] = useState('');
  const [releaseType, setReleaseType] = useState<ReleaseType>('NORMAL');
  const [minSupportedVersion, setMinSupportedVersion] = useState('');
  const [isMandatory, setIsMandatory] = useState(false);
  const [releaseNotes, setReleaseNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Per-row action state & critical confirmation dialog
  const [busyReleaseId, setBusyReleaseId] = useState<string | null>(null);
  const [confirmCriticalTarget, setConfirmCriticalTarget] = useState<AppReleaseRecord | null>(null);

  const loadAll = useCallback(async (selectedStaleDays = staleDays) => {
    setIsLoading(true);
    setBackendError(null);
    try {
      const [listData, adoptionData] = await Promise.all([
        adminReleasesApi.list(true),
        adminReleasesApi.getAdoption(selectedStaleDays),
      ]);
      setReleases(listData.releases || []);
      setDeployedManifest(listData.deployed_manifest || null);
      setActivePolicy(listData.active_policy || null);
      setAdoption(adoptionData);
    } catch (err: any) {
      const msg = err?.message || 'Unable to load release management data from the production backend.';
      setBackendError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [staleDays]);

  useEffect(() => {
    void loadAll(staleDays);
  }, [loadAll, staleDays]);

  const resetForm = () => {
    setEditingId(null);
    setVersion('');
    setReleaseId('');
    setReleaseType('NORMAL');
    setMinSupportedVersion('');
    setIsMandatory(false);
    setReleaseNotes('');
  };

  const prefillFromDeployed = () => {
    if (!deployedManifest?.reachable || !deployedManifest.version) {
      toast.error('Live deployed version manifest is not reachable right now.');
      return;
    }
    setEditingId(null);
    setVersion(deployedManifest.version);
    setReleaseId(deployedManifest.build_id || '');
    toast.success(`Prefilled deployed version v${deployedManifest.version}`);
  };

  const handleEditRelease = (rel: AppReleaseRecord) => {
    setEditingId(rel.id);
    setVersion(rel.version);
    setReleaseId(rel.release_id || rel.verified_build_id || '');
    setReleaseType(rel.release_type);
    setMinSupportedVersion(rel.min_supported_version || '');
    setIsMandatory(rel.is_mandatory);
    setReleaseNotes(rel.release_notes || '');
  };

  const handleSaveRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!version.trim()) {
      toast.error('Please enter a semantic version number (e.g. 1.1.0).');
      return;
    }
    setIsSaving(true);
    try {
      const payload = {
        version: version.trim(),
        release_id: releaseId.trim(),
        release_type: releaseType,
        release_notes: releaseNotes.trim(),
        min_supported_version: minSupportedVersion.trim(),
        is_mandatory: releaseType === 'CRITICAL' ? isMandatory : false,
        confirm_critical: releaseType === 'CRITICAL' && isMandatory,
      };
      if (editingId) {
        await adminReleasesApi.update(editingId, payload);
        toast.success(`Release v${version.trim()} updated.`);
      } else {
        await adminReleasesApi.createDraft(payload);
        toast.success(`Draft release v${version.trim()} saved.`);
      }
      resetForm();
      await loadAll(staleDays);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save release.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleVerifyBuild = async (rel: AppReleaseRecord) => {
    setBusyReleaseId(rel.id);
    try {
      const res = await adminReleasesApi.verifyBuild(rel.id);
      if (res.verified) {
        toast.success(`Verified v${rel.version} is live on dovishop.com!`);
      } else {
        toast.error(res.reason || 'Build verification failed.');
      }
      await loadAll(staleDays);
    } catch (err: any) {
      toast.error(err?.message || 'Build verification failed.');
      await loadAll(staleDays);
    } finally {
      setBusyReleaseId(null);
    }
  };

  const executePublish = async (rel: AppReleaseRecord, confirmCritical: boolean) => {
    setBusyReleaseId(rel.id);
    try {
      await adminReleasesApi.publish(rel.id, { confirm_critical: confirmCritical });
      toast.success(`Release v${rel.version} published to DOVI customers.`);
      setConfirmCriticalTarget(null);
      await loadAll(staleDays);
    } catch (err: any) {
      toast.error(err?.message || 'Could not publish release.');
    } finally {
      setBusyReleaseId(null);
    }
  };

  const handlePublishClick = (rel: AppReleaseRecord) => {
    if (rel.release_type === 'CRITICAL' || rel.is_mandatory) {
      setConfirmCriticalTarget(rel);
      return;
    }
    void executePublish(rel, false);
  };

  const handleArchive = async (rel: AppReleaseRecord) => {
    if (!window.confirm(`Archive release v${rel.version}? This will pause its update notification and disable any mandatory enforcement for this release.`)) {
      return;
    }
    setBusyReleaseId(rel.id);
    try {
      await adminReleasesApi.archive(rel.id);
      toast.success(`Release v${rel.version} archived.`);
      await loadAll(staleDays);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to archive release.');
    } finally {
      setBusyReleaseId(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '1240px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 800, color: '#0f172a' }}>
            App Update Management
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
            Manage DOVI storefront &amp; PWA releases, verify live builds before publishing, control mandatory critical updates, and monitor genuine device adoption.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll(staleDays)}
          disabled={isLoading}
          style={secondaryBtnStyles}
        >
          {isLoading ? 'Refreshing...' : 'Refresh Live Status'}
        </button>
      </div>

      {/* Honest Error Notice (no fake metrics) */}
      {backendError && (
        <div style={errorBannerStyles} role="alert">
          <strong>Backend Release Service Unavailable:</strong> {backendError}
          <div style={{ fontSize: '12px', marginTop: '4px', color: '#7f1d1d' }}>
            Ensure the latest backend release migration (<code>apps.releases</code>) is deployed and migrated on Render. No placeholder metrics are shown.
          </div>
        </div>
      )}

      {/* Top Status KPI Cards */}
      <div style={kpiGridStyles}>
        <div style={kpiCardStyles}>
          <div style={kpiLabelStyles}>Deployed Storefront Build</div>
          <div style={kpiValueStyles}>
            {deployedManifest?.reachable && deployedManifest.version ? `v${deployedManifest.version}` : 'Not detected'}
          </div>
          <div style={kpiSubStyles}>
            {deployedManifest?.reachable
              ? `Build ${deployedManifest.build_id || 'n/a'} · verified from dovishop.com/version.json`
              : deployedManifest?.error || 'Deploy Stage A version.json to enable live probe'}
          </div>
        </div>

        <div style={kpiCardStyles}>
          <div style={kpiLabelStyles}>Latest Published Release</div>
          <div style={kpiValueStyles}>
            {activePolicy?.has_published_release && activePolicy.latest_version
              ? `v${activePolicy.latest_version}`
              : 'None published'}
          </div>
          <div style={kpiSubStyles}>
            {activePolicy?.has_published_release
              ? `${activePolicy.release_type} · Published ${formatDateTime(activePolicy.published_at)}`
              : 'Draft and verify a deployed build to publish'}
          </div>
        </div>

        <div style={kpiCardStyles}>
          <div style={kpiLabelStyles}>Minimum Supported Version</div>
          <div style={kpiValueStyles}>
            {activePolicy?.min_supported_version ? `v${activePolicy.min_supported_version}` : 'Unrestricted'}
          </div>
          <div style={kpiSubStyles}>
            {activePolicy?.has_mandatory_critical
              ? 'Backend HTTP 426 mandatory enforcement ACTIVE'
              : 'No mandatory critical block currently active'}
          </div>
        </div>

        <div style={kpiCardStyles}>
          <div style={kpiLabelStyles}>Active Update Adoption</div>
          <div style={{ ...kpiValueStyles, color: '#15803d' }}>
            {adoption ? `${adoption.adoption_percentage}%` : '—'}
          </div>
          <div style={kpiSubStyles}>
            {adoption
              ? `${adoption.on_latest_count} of ${adoption.active_reported_installations} active devices on latest`
              : 'Waiting for device check-ins'}
          </div>
        </div>
      </div>

      {/* Release Draft & Classification Composer */}
      <section style={cardStyles}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
          <div>
            <h2 style={sectionTitleStyles}>
              {editingId ? `Edit Release v${version}` : 'Create Release Draft'}
            </h2>
            <p style={sectionSubStyles}>
              Save a release as a draft first, verify the deployed storefront build, then publish the notification to customers.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            {deployedManifest?.reachable && deployedManifest.version && !editingId && (
              <button type="button" onClick={prefillFromDeployed} style={secondaryBtnStyles}>
                Use Live Deployed v{deployedManifest.version}
              </button>
            )}
            {editingId && (
              <button type="button" onClick={resetForm} style={secondaryBtnStyles}>
                Cancel Edit
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleSaveRelease} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
          <div>
            <label style={fieldLabelStyles}>Semantic Version *</label>
            <input
              type="text"
              placeholder="e.g. 1.1.0"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              disabled={Boolean(editingId)}
              required
              style={inputStyles}
            />
          </div>

          <div>
            <label style={fieldLabelStyles}>Release / Build ID (optional)</label>
            <input
              type="text"
              placeholder="e.g. 1.1.0-abc123"
              value={releaseId}
              onChange={(e) => setReleaseId(e.target.value)}
              style={inputStyles}
            />
          </div>

          <div>
            <label style={fieldLabelStyles}>Release Classification *</label>
            <select
              value={releaseType}
              onChange={(e) => {
                const next = e.target.value as ReleaseType;
                setReleaseType(next);
                if (next !== 'CRITICAL') setIsMandatory(false);
              }}
              style={inputStyles}
            >
              <option value="NORMAL">Normal Update (Silent / Safe Background)</option>
              <option value="IMPORTANT">Important Update (Discreet Banner)</option>
              <option value="CRITICAL">Critical Update (Mandatory Security / Integrity)</option>
            </select>
          </div>

          <div>
            <label style={fieldLabelStyles}>Minimum Supported Version</label>
            <input
              type="text"
              placeholder="e.g. 1.1.0"
              value={minSupportedVersion}
              onChange={(e) => setMinSupportedVersion(e.target.value)}
              style={inputStyles}
            />
          </div>

          <div style={{ gridColumn: '1 / -1' }}>
            <label style={fieldLabelStyles}>Release Notes (shown to customers for Important / Critical updates)</label>
            <textarea
              rows={3}
              placeholder="Describe what improved or was fixed in this release..."
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
              style={{ ...inputStyles, resize: 'vertical', minHeight: '76px' }}
            />
          </div>

          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600, color: releaseType === 'CRITICAL' ? '#991b1b' : '#94a3b8' }}>
              <input
                type="checkbox"
                checked={releaseType === 'CRITICAL' && isMandatory}
                disabled={releaseType !== 'CRITICAL'}
                onChange={(e) => setIsMandatory(e.target.checked)}
              />
              <span>Require Mandatory Update Enforcement (Backend HTTP 426 on protected checkout/payment routes — CRITICAL only)</span>
            </label>

            <button type="submit" disabled={isSaving} style={primaryBtnStyles}>
              {isSaving ? 'Saving...' : editingId ? 'Save Changes' : 'Save Release as Draft'}
            </button>
          </div>
        </form>
      </section>

      {/* Release History & Publication Controls */}
      <section style={cardStyles}>
        <h2 style={sectionTitleStyles}>Release History &amp; Publication</h2>
        <p style={sectionSubStyles}>
          Administrators cannot publish a version until its live production build is verified at <code>dovishop.com/version.json</code>. Every action is recorded in the Audit Log.
        </p>

        {releases.length === 0 ? (
          <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: '13.5px' }}>
            No releases recorded yet. Create your first release draft above.
          </div>
        ) : (
          <div style={{ overflowX: 'auto', marginTop: '12px' }}>
            <table style={tableStyles}>
              <thead>
                <tr>
                  <th style={thStyles}>Version</th>
                  <th style={thStyles}>Type</th>
                  <th style={thStyles}>Deployment</th>
                  <th style={thStyles}>Status</th>
                  <th style={thStyles}>Min Supported</th>
                  <th style={thStyles}>Published</th>
                  <th style={thStyles}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {releases.map((rel) => {
                  const isBusy = busyReleaseId === rel.id;
                  return (
                    <tr key={rel.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={tdStyles}>
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>v{rel.version}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>
                          {rel.verified_build_id || rel.release_id || 'No build ID'}
                        </div>
                        {rel.release_notes && (
                          <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '3px', maxWidth: '280px' }}>
                            {rel.release_notes}
                          </div>
                        )}
                      </td>
                      <td style={tdStyles}>
                        <span style={getReleaseTypeBadge(rel.release_type)}>{rel.release_type}</span>
                        {rel.is_mandatory && (
                          <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#dc2626', marginTop: '4px' }}>
                            MANDATORY
                          </div>
                        )}
                      </td>
                      <td style={tdStyles}>
                        <span style={getDeploymentBadge(rel.deployment_status)}>{rel.deployment_status}</span>
                        {rel.verified_at && (
                          <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '3px' }}>
                            {formatDateTime(rel.verified_at)}
                          </div>
                        )}
                      </td>
                      <td style={tdStyles}>
                        <span style={getStatusBadge(rel.status)}>{rel.status}</span>
                      </td>
                      <td style={tdStyles}>
                        {rel.min_supported_version ? `v${rel.min_supported_version}` : '—'}
                      </td>
                      <td style={tdStyles}>
                        <div>{formatDateTime(rel.published_at)}</div>
                        {rel.published_by_email && (
                          <div style={{ fontSize: '11px', color: '#64748b' }}>{rel.published_by_email}</div>
                        )}
                      </td>
                      <td style={tdStyles}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleVerifyBuild(rel)}
                            style={miniBtnStyles}
                          >
                            Verify Build
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleEditRelease(rel)}
                            style={miniBtnStyles}
                          >
                            Edit
                          </button>
                          {rel.status !== 'PUBLISHED' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handlePublishClick(rel)}
                              style={{
                                ...miniBtnStyles,
                                backgroundColor: rel.release_type === 'CRITICAL' ? '#dc2626' : '#ff7a00',
                                color: '#ffffff',
                                borderColor: 'transparent',
                              }}
                            >
                              Publish
                            </button>
                          )}
                          {rel.status === 'PUBLISHED' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleArchive(rel)}
                              style={{ ...miniBtnStyles, color: '#b91c1c', borderColor: '#fecaca' }}
                            >
                              Archive
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Update Adoption Monitoring Dashboard */}
      <section style={cardStyles}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
          <div>
            <h2 style={sectionTitleStyles}>Update Adoption Monitoring</h2>
            <p style={sectionSubStyles}>
              Live counts from anonymous device check-ins. Customer accounts, active devices, and inactive devices are reported separately.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px' }}>
            <label htmlFor="stale-days-select" style={{ color: '#475569', fontWeight: 600 }}>Active window:</label>
            <select
              id="stale-days-select"
              value={staleDays}
              onChange={(e) => setStaleDays(Number(e.target.value))}
              style={{ ...inputStyles, width: 'auto', padding: '6px 10px' }}
            >
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
            </select>
          </div>
        </div>

        {adoption ? (
          <>
            <div style={adoptionGridStyles}>
              <div style={miniStatStyles}>
                <span style={miniStatLabelStyles}>Registered Customers</span>
                <strong style={miniStatValueStyles}>{adoption.total_registered_customers}</strong>
                <span style={miniStatSubStyles}>{adoption.distinct_linked_customers} signed-in accounts checked in</span>
              </div>
              <div style={miniStatStyles}>
                <span style={miniStatLabelStyles}>Distinct Installations / Devices</span>
                <strong style={miniStatValueStyles}>{adoption.distinct_installations}</strong>
                <span style={miniStatSubStyles}>
                  {adoption.standalone_pwa_count} Installed PWA · {adoption.browser_count} Web Browser
                </span>
              </div>
              <div style={miniStatStyles}>
                <span style={miniStatLabelStyles}>On Latest Version</span>
                <strong style={{ ...miniStatValueStyles, color: '#15803d' }}>{adoption.on_latest_count}</strong>
                <span style={miniStatSubStyles}>Adoption: {adoption.adoption_percentage}% of active devices</span>
              </div>
              <div style={miniStatStyles}>
                <span style={miniStatLabelStyles}>On Older Versions</span>
                <strong style={{ ...miniStatValueStyles, color: '#c2410c' }}>{adoption.on_older_count}</strong>
                <span style={miniStatSubStyles}>{adoption.below_minimum_count} below minimum supported</span>
              </div>
              <div style={miniStatStyles}>
                <span style={miniStatLabelStyles}>Not Recently Checked In</span>
                <strong style={{ ...miniStatValueStyles, color: '#64748b' }}>{adoption.not_recently_checked_in_count}</strong>
                <span style={miniStatSubStyles}>Inactive &gt;{adoption.stale_after_days}d (not failures)</span>
              </div>
              <div style={miniStatStyles}>
                <span style={miniStatLabelStyles}>Reported Update Failures</span>
                <strong style={{ ...miniStatValueStyles, color: adoption.failed_updates_count > 0 ? '#dc2626' : '#0f172a' }}>
                  {adoption.failed_updates_count}
                </strong>
                <span style={miniStatSubStyles}>Last check-in: {formatDateTime(adoption.last_check_in_at)}</span>
              </div>
            </div>

            {adoption.version_breakdown.length > 0 ? (
              <div style={{ overflowX: 'auto', marginTop: '16px' }}>
                <table style={tableStyles}>
                  <thead>
                    <tr>
                      <th style={thStyles}>Version</th>
                      <th style={thStyles}>Total Devices</th>
                      <th style={thStyles}>Active ({adoption.stale_after_days}d)</th>
                      <th style={thStyles}>Inactive</th>
                      <th style={thStyles}>Installed PWA</th>
                      <th style={thStyles}>Failures</th>
                      <th style={thStyles}>Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adoption.version_breakdown.map((row) => (
                      <tr key={row.version} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ ...tdStyles, fontWeight: 700 }}>v{row.version}</td>
                        <td style={tdStyles}>{row.total_installations}</td>
                        <td style={tdStyles}>{row.active_installations}</td>
                        <td style={tdStyles}>{row.stale_installations}</td>
                        <td style={tdStyles}>{row.standalone_installations}</td>
                        <td style={tdStyles}>{row.failed_updates}</td>
                        <td style={tdStyles}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div style={{ width: '90px', height: '7px', borderRadius: '999px', backgroundColor: '#e2e8f0', overflow: 'hidden' }}>
                              <div style={{ width: `${Math.min(100, row.share_percentage)}%`, height: '100%', background: 'linear-gradient(90deg, #ff7a00, #27ae60)' }} />
                            </div>
                            <span style={{ fontSize: '12px', fontWeight: 700 }}>{row.share_percentage}%</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ padding: '18px', textAlign: 'center', color: '#64748b', fontSize: '13px', marginTop: '10px', backgroundColor: '#f8fafc', borderRadius: '10px' }}>
                No device check-ins recorded yet. Once customers open the updated storefront/PWA, real version check-ins will appear here automatically.
              </div>
            )}
          </>
        ) : null}
      </section>

      {/* Critical Update Confirmation Modal */}
      {confirmCriticalTarget && (
        <div
          style={modalBackdropStyles}
          onClick={() => setConfirmCriticalTarget(null)}
          role="dialog"
          aria-modal="true"
        >
          <div style={modalCardStyles} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 8px', fontSize: '17px', fontWeight: 800, color: '#991b1b' }}>
              Confirm Critical Release Publication
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: '13.5px', color: '#374151', lineHeight: 1.5 }}>
              You are about to publish <strong>v{confirmCriticalTarget.version}</strong> as a{' '}
              <strong>CRITICAL</strong>{' '}
              {confirmCriticalTarget.is_mandatory ? 'mandatory' : ''} release.
              {confirmCriticalTarget.is_mandatory && (
                <>
                  {' '}
                  Customers below{' '}
                  <strong>v{confirmCriticalTarget.min_supported_version || confirmCriticalTarget.version}</strong>{' '}
                  will be required to update before completing checkout, payment, or order actions (enforced by the backend with HTTP 426).
                </>
              )}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px' }}>
              <button
                type="button"
                onClick={() => setConfirmCriticalTarget(null)}
                style={secondaryBtnStyles}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyReleaseId === confirmCriticalTarget.id}
                onClick={() => void executePublish(confirmCriticalTarget, true)}
                style={{ ...primaryBtnStyles, backgroundColor: '#dc2626' }}
              >
                {busyReleaseId === confirmCriticalTarget.id ? 'Publishing...' : 'Confirm & Publish Critical Update'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------
// Styling Tokens
// ----------------------------------------------------------
const kpiGridStyles: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: '14px',
};

const kpiCardStyles: React.CSSProperties = {
  backgroundColor: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '12px',
  padding: '16px',
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
};

const kpiLabelStyles: React.CSSProperties = {
  fontSize: '12px',
  fontWeight: 600,
  color: '#64748b',
  textTransform: 'uppercase',
  letterSpacing: '0.03em',
};

const kpiValueStyles: React.CSSProperties = {
  fontSize: '22px',
  fontWeight: 800,
  color: '#0f172a',
};

const kpiSubStyles: React.CSSProperties = {
  fontSize: '12px',
  color: '#64748b',
  lineHeight: 1.4,
};

const cardStyles: React.CSSProperties = {
  backgroundColor: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '14px',
  padding: '20px',
};

const sectionTitleStyles: React.CSSProperties = {
  margin: 0,
  fontSize: '16px',
  fontWeight: 800,
  color: '#0f172a',
};

const sectionSubStyles: React.CSSProperties = {
  margin: '4px 0 0',
  fontSize: '12.5px',
  color: '#64748b',
};

const fieldLabelStyles: React.CSSProperties = {
  display: 'block',
  fontSize: '12px',
  fontWeight: 700,
  color: '#334155',
  marginBottom: '6px',
};

const inputStyles: React.CSSProperties = {
  width: '100%',
  padding: '9px 12px',
  borderRadius: '8px',
  border: '1px solid #cbd5e1',
  fontSize: '13.5px',
  color: '#0f172a',
  backgroundColor: '#ffffff',
  boxSizing: 'border-box',
};

const primaryBtnStyles: React.CSSProperties = {
  padding: '9px 18px',
  borderRadius: '10px',
  border: 'none',
  backgroundColor: '#ff7a00',
  color: '#ffffff',
  fontSize: '13.5px',
  fontWeight: 700,
  cursor: 'pointer',
};

const secondaryBtnStyles: React.CSSProperties = {
  padding: '8px 14px',
  borderRadius: '10px',
  border: '1px solid #cbd5e1',
  backgroundColor: '#ffffff',
  color: '#334155',
  fontSize: '13px',
  fontWeight: 600,
  cursor: 'pointer',
};

const miniBtnStyles: React.CSSProperties = {
  padding: '5px 10px',
  borderRadius: '7px',
  border: '1px solid #cbd5e1',
  backgroundColor: '#ffffff',
  color: '#334155',
  fontSize: '12px',
  fontWeight: 600,
  cursor: 'pointer',
};

const tableStyles: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: '13px',
};

const thStyles: React.CSSProperties = {
  textAlign: 'left',
  padding: '10px 12px',
  fontSize: '11.5px',
  fontWeight: 700,
  textTransform: 'uppercase',
  color: '#64748b',
  borderBottom: '1px solid #e2e8f0',
  backgroundColor: '#f8fafc',
};

const tdStyles: React.CSSProperties = {
  padding: '12px',
  verticalAlign: 'top',
  color: '#1e293b',
};

const adoptionGridStyles: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
  gap: '12px',
};

const miniStatStyles: React.CSSProperties = {
  padding: '14px',
  borderRadius: '10px',
  backgroundColor: '#f8fafc',
  border: '1px solid #e2e8f0',
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
};

const miniStatLabelStyles: React.CSSProperties = {
  fontSize: '11.5px',
  fontWeight: 700,
  color: '#64748b',
};

const miniStatValueStyles: React.CSSProperties = {
  fontSize: '20px',
  fontWeight: 800,
  color: '#0f172a',
};

const miniStatSubStyles: React.CSSProperties = {
  fontSize: '11px',
  color: '#64748b',
};

const errorBannerStyles: React.CSSProperties = {
  padding: '14px 16px',
  borderRadius: '12px',
  backgroundColor: '#fef2f2',
  border: '1px solid #fecaca',
  color: '#991b1b',
  fontSize: '13.5px',
};

const modalBackdropStyles: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(15, 23, 42, 0.55)',
  zIndex: 1000,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '16px',
};

const modalCardStyles: React.CSSProperties = {
  width: '100%',
  maxWidth: '460px',
  backgroundColor: '#ffffff',
  borderRadius: '16px',
  padding: '22px',
  boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
};

function getReleaseTypeBadge(type: ReleaseType): React.CSSProperties {
  const base: React.CSSProperties = {
    display: 'inline-block',
    padding: '3px 8px',
    borderRadius: '999px',
    fontSize: '11px',
    fontWeight: 700,
  };
  if (type === 'CRITICAL') return { ...base, backgroundColor: '#fee2e2', color: '#991b1b' };
  if (type === 'IMPORTANT') return { ...base, backgroundColor: '#ffedd5', color: '#9a3412' };
  return { ...base, backgroundColor: '#e0f2fe', color: '#075985' };
}

function getDeploymentBadge(status: string): React.CSSProperties {
  const base: React.CSSProperties = {
    display: 'inline-block',
    padding: '3px 8px',
    borderRadius: '999px',
    fontSize: '11px',
    fontWeight: 700,
  };
  if (status === 'VERIFIED') return { ...base, backgroundColor: '#dcfce7', color: '#166534' };
  if (status === 'FAILED') return { ...base, backgroundColor: '#fee2e2', color: '#991b1b' };
  return { ...base, backgroundColor: '#f1f5f9', color: '#475569' };
}

function getStatusBadge(status: string): React.CSSProperties {
  const base: React.CSSProperties = {
    display: 'inline-block',
    padding: '3px 8px',
    borderRadius: '999px',
    fontSize: '11px',
    fontWeight: 700,
  };
  if (status === 'PUBLISHED') return { ...base, backgroundColor: '#dcfce7', color: '#166534' };
  if (status === 'ARCHIVED') return { ...base, backgroundColor: '#f1f5f9', color: '#64748b' };
  return { ...base, backgroundColor: '#fef9c3', color: '#854d0e' };
}
