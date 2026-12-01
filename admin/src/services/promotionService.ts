import apiClient, { normalizeApiError } from '@/api/client';
import type { PromotionalCampaign, CampaignAuditLog } from '@/types';

let memoryCampaigns: PromotionalCampaign[] = [];
let memoryAuditLogs: CampaignAuditLog[] = [];

export const DEFAULT_CAMPAIGN: PromotionalCampaign = {
  id: 'promo-launch-giveaway',
  name: 'DOVI Launch Giveaway',
  headline: 'SHOP ₦30,000 OR MORE AND GET A FREE EARPOD!',
  description: '',
  badge_text: 'Launch Giveaway',
  cta_text: 'Shop & Claim Gift',
  cta_url: '/products',
  secondary_text: '',
  image_url: '',
  theme: {
    primary_bg: '#ff7a00',
    secondary_bg: '#059669',
    bg_style: 'gradient',
    text_color: '#ffffff',
    button_bg: '#ffffff',
    button_text_color: '#ea580c',
    badge_bg: 'rgba(255, 255, 255, 0.22)',
    badge_text_color: '#ffffff',
    image_position: 'right',
    layout_variant: 'standard',
  },
  placements: { homepage_banner: true, recurring_popup: true },
  popup_frequency_seconds: 20,
  status: 'ACTIVE',
  start_date: '',
  end_date: '',
  priority: 1,
  is_giveaway: true,
  created_at: '',
  updated_at: '',
};

export function computeCampaignStatus(campaign: PromotionalCampaign): PromotionalCampaign['status'] {
  if (campaign.status === 'ARCHIVED') return 'ARCHIVED';
  if (campaign.status === 'PAUSED') return 'PAUSED';
  if (campaign.status === 'DRAFT') return 'DRAFT';

  const now = new Date();
  if (campaign.start_date) {
    const start = new Date(campaign.start_date);
    if (!isNaN(start.getTime()) && now < start) return 'SCHEDULED';
  }
  if (campaign.end_date) {
    const end = new Date(campaign.end_date);
    if (!isNaN(end.getTime()) && now > end) return 'EXPIRED';
  }
  if (campaign.is_giveaway && campaign.giveaway_config && Number(campaign.giveaway_config.available_stock) <= 0) {
    return 'EXPIRED';
  }
  return 'ACTIVE';
}

export function getLocalCampaigns(): PromotionalCampaign[] {
  return memoryCampaigns;
}

export function getLocalAuditLogs(): CampaignAuditLog[] {
  return memoryAuditLogs;
}

export async function fetchAuthoritativeCampaigns(): Promise<PromotionalCampaign[]> {
  try {
    const { data } = await apiClient.get('/api/v1/admin/promotions/campaigns/');
    const list: PromotionalCampaign[] = Array.isArray(data?.campaigns)
      ? data.campaigns
      : Array.isArray(data?.results)
      ? data.results
      : Array.isArray(data)
      ? data
      : [];
    const evaluated = list.map((c) => ({ ...c, status: computeCampaignStatus(c) }));
    memoryCampaigns = evaluated;
    memoryAuditLogs = Array.isArray(data?.audit_logs) ? data.audit_logs : [];
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dovi-campaigns-updated', { detail: evaluated }));
    }
    return evaluated;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function pushAuthoritativeCampaigns(
  campaigns: PromotionalCampaign[],
  auditLogAction?: { campaign_id: string; campaign_name: string; action: string; admin_user?: string; details?: any }
): Promise<void> {
  try {
    const targetId = auditLogAction?.campaign_id;
    const target = targetId ? campaigns.find((c) => c.id === targetId) : campaigns[0];
    if (!target) return;

    const existing = memoryCampaigns.some((c) => c.id === target.id);
    if (existing && auditLogAction?.action !== 'CREATED') {
      await apiClient.patch(`/api/v1/admin/promotions/campaigns/${encodeURIComponent(target.id)}/`, target);
    } else {
      await apiClient.post('/api/v1/admin/promotions/campaigns/', target);
    }
    await fetchAuthoritativeCampaigns();
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function pauseCampaign(id: string): Promise<PromotionalCampaign | null> {
  try {
    const { data } = await apiClient.post(`/api/v1/admin/promotions/campaigns/${encodeURIComponent(id)}/pause/`);
    await fetchAuthoritativeCampaigns();
    return data?.campaign || null;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function resumeCampaign(id: string): Promise<PromotionalCampaign | null> {
  try {
    const { data } = await apiClient.post(`/api/v1/admin/promotions/campaigns/${encodeURIComponent(id)}/resume/`);
    await fetchAuthoritativeCampaigns();
    return data?.campaign || null;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function duplicateCampaign(id: string): Promise<PromotionalCampaign | null> {
  try {
    const { data } = await apiClient.post(`/api/v1/admin/promotions/campaigns/${encodeURIComponent(id)}/duplicate/`);
    await fetchAuthoritativeCampaigns();
    return data?.campaign || null;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function archiveCampaign(id: string): Promise<boolean> {
  try {
    await apiClient.delete(`/api/v1/admin/promotions/campaigns/${encodeURIComponent(id)}/`);
    await fetchAuthoritativeCampaigns();
    return true;
  } catch (err) {
    throw normalizeApiError(err);
  }
}
