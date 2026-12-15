import apiClient, { normalizeApiError } from './client';

export type ReleaseType = 'NORMAL' | 'IMPORTANT' | 'CRITICAL';
export type ReleaseStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type DeploymentStatus = 'UNVERIFIED' | 'VERIFIED' | 'FAILED';

export interface AppReleaseRecord {
  id: string;
  version: string;
  release_id: string;
  release_type: ReleaseType;
  release_notes: string;
  deployment_status: DeploymentStatus;
  status: ReleaseStatus;
  min_supported_version: string;
  is_mandatory: boolean;
  notification_status: 'PENDING' | 'PUBLISHED' | 'PAUSED';
  verified_build_id: string;
  verified_at: string | null;
  published_at: string | null;
  created_by_email: string | null;
  published_by_email: string | null;
  created_at: string;
  updated_at: string;
}

export interface DeployedManifestProbe {
  reachable: boolean;
  url: string;
  status_code: number | null;
  version?: string;
  build_id?: string;
  built_at?: string;
  sw_cache_name?: string;
  error?: string | null;
}

export interface ActiveReleasePolicy {
  has_published_release: boolean;
  id?: string;
  latest_version: string | null;
  release_id: string | null;
  release_type: ReleaseType;
  release_notes: string;
  min_supported_version: string | null;
  is_mandatory: boolean;
  notification_status: string;
  published_at: string | null;
  has_mandatory_critical: boolean;
}

export interface AdminReleasesListResponse {
  deployed_manifest: DeployedManifestProbe | null;
  active_policy: ActiveReleasePolicy;
  releases: AppReleaseRecord[];
}

export interface VersionAdoptionRow {
  version: string;
  total_installations: number;
  active_installations: number;
  stale_installations: number;
  standalone_installations: number;
  failed_updates: number;
  share_percentage: number;
}

export interface AdoptionMetricsResponse {
  stale_after_days: number;
  latest_version: string | null;
  min_supported_version: string | null;
  total_registered_customers: number;
  distinct_installations: number;
  distinct_linked_customers: number;
  active_reported_installations: number;
  on_latest_count: number;
  on_older_count: number;
  below_minimum_count: number;
  not_recently_checked_in_count: number;
  failed_updates_count: number;
  standalone_pwa_count: number;
  browser_count: number;
  adoption_percentage: number;
  last_check_in_at: string | null;
  platform_breakdown: Record<string, number>;
  version_breakdown: VersionAdoptionRow[];
}

export interface CreateOrUpdateReleasePayload {
  version: string;
  release_id?: string;
  release_type: ReleaseType;
  release_notes: string;
  min_supported_version?: string;
  is_mandatory: boolean;
  confirm_critical?: boolean;
}

export const adminReleasesApi = {
  async list(probeDeployed = true): Promise<AdminReleasesListResponse> {
    try {
      const { data } = await apiClient.get<AdminReleasesListResponse>('/api/v1/admin/app-releases/', {
        params: { probe_deployed: probeDeployed ? 'true' : 'false' },
      });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  async createDraft(payload: CreateOrUpdateReleasePayload): Promise<AppReleaseRecord> {
    try {
      const { data } = await apiClient.post<AppReleaseRecord>('/api/v1/admin/app-releases/', payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  async update(id: string, payload: Partial<CreateOrUpdateReleasePayload>): Promise<AppReleaseRecord> {
    try {
      const { data } = await apiClient.patch<AppReleaseRecord>(`/api/v1/admin/app-releases/${id}/`, payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  async verifyBuild(id: string): Promise<{
    verified: boolean;
    reason?: string | null;
    manifest?: DeployedManifestProbe;
    release: AppReleaseRecord;
  }> {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/app-releases/${id}/verify-build/`, {});
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  async publish(
    id: string,
    options?: { confirm_critical?: boolean }
  ): Promise<{ published: boolean; release: AppReleaseRecord; active_policy: ActiveReleasePolicy }> {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/app-releases/${id}/publish/`, {
        confirm_critical: Boolean(options?.confirm_critical),
      });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  async archive(id: string): Promise<{ archived: boolean; release: AppReleaseRecord; active_policy: ActiveReleasePolicy }> {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/app-releases/${id}/archive/`, {});
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  async getAdoption(staleDays = 7): Promise<AdoptionMetricsResponse> {
    try {
      const { data } = await apiClient.get<AdoptionMetricsResponse>('/api/v1/admin/app-releases/adoption/', {
        params: { stale_days: staleDays },
      });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },
};
