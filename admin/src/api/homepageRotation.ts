import apiClient, { normalizeApiError } from '@/api/client';

export type RotationMode = 'TIMER' | 'REFRESH';
export type RotationStatus = 'OK' | 'SKIPPED' | 'FAILED';
export type RotationTrigger = 'INITIAL' | 'TIMER' | 'MANUAL' | 'REFRESH';

export interface RotationProductPreview {
  id: string;
  name: string;
  price: string | null;
  status?: string;
  primary_image_url: string | null;
  category_name?: string | null;
}

export interface RotationHistoryEntry {
  id: string;
  section_id: string;
  section_key: string;
  section_title: string;
  rotation_mode: RotationMode | string;
  trigger_type: RotationTrigger | string;
  selected_product_ids: string[];
  products: RotationProductPreview[];
  eligible_pool_size: number;
  display_count: number;
  status: RotationStatus | string;
  notes: string;
  triggered_by_email: string;
  rotated_at: string;
}

export interface AdminSectionRotationConfig {
  section_id: string;
  section_database_id?: string;
  section_key: string;
  section_name: string;
  section_title: string;
  section_is_active: boolean;
  section_display_limit: number;
  rotation_enabled: boolean;
  rotation_mode: RotationMode;
  rotation_interval_minutes: number;
  display_count: number;
  eligible_pool_count: number;
  approved_pool_ids: string[];
  active_product_ids: string[];
  active_products_preview: RotationProductPreview[];
  rotation_cycle: number;
  last_rotated_at: string | null;
  next_rotation_at: string | null;
  last_rotation_status: RotationStatus;
  last_rotation_trigger: RotationTrigger;
  last_rotation_error: string;
  server_time: string;
  preset_intervals_minutes: number[];
  history?: RotationHistoryEntry[];
}

export interface UpdateSectionRotationPayload {
  rotation_enabled?: boolean;
  rotation_mode?: RotationMode;
  rotation_interval_minutes?: number;
  display_count?: number;
}

export const INTERVAL_PRESET_OPTIONS: Array<{ minutes: number; label: string }> = [
  { minutes: 1, label: 'Every 1 minute' },
  { minutes: 2, label: 'Every 2 minutes' },
  { minutes: 5, label: 'Every 5 minutes (Default)' },
  { minutes: 10, label: 'Every 10 minutes' },
  { minutes: 15, label: 'Every 15 minutes' },
  { minutes: 30, label: 'Every 30 minutes' },
  { minutes: 60, label: 'Every 1 hour' },
  { minutes: 360, label: 'Every 6 hours' },
  { minutes: 720, label: 'Every 12 hours' },
  { minutes: 1440, label: 'Every 24 hours' },
];

export const homepageRotationApi = {
  list: async (): Promise<{
    server_time: string;
    preset_intervals_minutes: number[];
    rotations: AdminSectionRotationConfig[];
  }> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/homepage/rotations/');
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getDetail: async (sectionIdOrKey: string): Promise<AdminSectionRotationConfig> => {
    try {
      const { data } = await apiClient.get<AdminSectionRotationConfig>(
        `/api/v1/admin/homepage/rotations/${encodeURIComponent(sectionIdOrKey)}/`
      );
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  updateSettings: async (
    sectionIdOrKey: string,
    payload: UpdateSectionRotationPayload
  ): Promise<AdminSectionRotationConfig> => {
    try {
      const { data } = await apiClient.patch<AdminSectionRotationConfig>(
        `/api/v1/admin/homepage/rotations/${encodeURIComponent(sectionIdOrKey)}/`,
        payload
      );
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  reshuffleNow: async (
    sectionIdOrKey: string
  ): Promise<{ success: boolean; message: string; rotation: AdminSectionRotationConfig }> => {
    try {
      const { data } = await apiClient.post(
        `/api/v1/admin/homepage/rotations/${encodeURIComponent(sectionIdOrKey)}/reshuffle/`
      );
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getHistory: async (
    sectionIdOrKey: string,
    limit = 20
  ): Promise<{ count: number; history: RotationHistoryEntry[] }> => {
    try {
      const { data } = await apiClient.get(
        `/api/v1/admin/homepage/rotations/${encodeURIComponent(sectionIdOrKey)}/history/`,
        { params: { limit } }
      );
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },
};
