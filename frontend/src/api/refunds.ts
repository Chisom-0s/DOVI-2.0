// Refunds API — /api/v1/refunds/*
import apiClient, { normalizeApiError } from './client';
import type { PaginatedResponse, Refund } from '@/types';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface RefundSubmitInput {
  order?: string;
  order_reference?: string;
  reason: string;
  description: string;
  amount?: string;
}

export function buildRefundRequestPayload(input: RefundSubmitInput): Record<string, string> {
  const rawOrder = String(input.order || '').trim();
  const rawOrderRef = String(input.order_reference || '').trim();
  const reason = String(input.reason || '').trim();
  const description = String(input.description || '').trim();
  const rawAmount = input.amount !== undefined && input.amount !== null ? String(input.amount).trim() : '';

  if (!rawOrder && !rawOrderRef) {
    throw { error: true, message: 'Please select or enter an order reference.', code: 'VALIDATION_ERROR' };
  }
  if (!reason) {
    throw { error: true, message: 'Please select a reason for your refund request.', code: 'VALIDATION_ERROR' };
  }
  if (!description) {
    throw { error: true, message: 'Please provide a description of the issue.', code: 'VALIDATION_ERROR' };
  }

  const body: Record<string, string> = {
    reason,
    description,
  };

  // Production RefundRequest serializer accepts either `order` (UUID) or `order_reference` (e.g. DOV-ORD-2026-XXXX).
  if (rawOrder && UUID_REGEX.test(rawOrder)) {
    body.order = rawOrder;
  } else if (!rawOrder && rawOrderRef && UUID_REGEX.test(rawOrderRef)) {
    body.order = rawOrderRef;
  }

  if (rawOrderRef && !UUID_REGEX.test(rawOrderRef)) {
    body.order_reference = rawOrderRef;
  }

  // Only include `amount` when the customer explicitly enters a positive amount.
  // When blank, omit `amount` so the backend resolves the full completed payment amount
  // (never send "0", which fails backend decimal > 0 validation).
  if (rawAmount !== '') {
    const parsedAmount = Number(rawAmount.replace(/,/g, ''));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      throw {
        error: true,
        message: 'Refund amount must be greater than ₦0 (or leave blank for a full refund).',
        code: 'VALIDATION_ERROR',
      };
    }
    body.amount = parsedAmount.toFixed(2);
  }

  return body;
}

function normalizeRefundRecord(raw: any): Refund {
  return {
    ...raw,
    id: String(raw?.id || raw?.reference_code || ''),
    order_reference: String(raw?.order_reference || raw?.reference_code || raw?.order || ''),
    status: (raw?.status || 'PENDING') as Refund['status'],
    reason: String(raw?.reason || ''),
    description: String(raw?.description || ''),
    amount: raw?.amount !== undefined && raw?.amount !== null ? String(raw.amount) : '0',
    evidence: Array.isArray(raw?.evidence) ? raw.evidence : [],
    admin_note: raw?.admin_note ?? raw?.admin_notes ?? null,
    created_at: raw?.created_at || new Date().toISOString(),
    resolved_at: raw?.resolved_at ?? raw?.reviewed_at ?? null,
  };
}

export const refundsApi = {
  list: async (page?: number): Promise<PaginatedResponse<Refund>> => {
    try {
      const { data } = await apiClient.get('/api/v1/refunds/', {
        params: page ? { page } : undefined,
      });
      const rawResults = Array.isArray(data) ? data : (Array.isArray(data?.results) ? data.results : []);
      const results = rawResults.map(normalizeRefundRecord);
      return {
        count: typeof data?.count === 'number' ? data.count : results.length,
        next: data?.next ?? null,
        previous: data?.previous ?? null,
        results,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  submit: async (payload: RefundSubmitInput): Promise<Refund> => {
    const requestBody = buildRefundRequestPayload(payload);
    try {
      const { data } = await apiClient.post('/api/v1/refunds/', requestBody);
      if (!data || (!data.id && !data.reference_code)) {
        throw {
          error: true,
          message: 'Server did not confirm refund creation. Please check your refund history before retrying.',
          code: 'INVALID_RESPONSE',
        };
      }
      return normalizeRefundRecord(data);
    } catch (err: any) {
      if (err && err.error === true && typeof err.message === 'string') {
        throw err;
      }
      throw normalizeApiError(err);
    }
  },

  uploadEvidence: async (refundId: string, formData: FormData): Promise<Refund> => {
    try {
      // Do not manually force Content-Type: multipart/form-data; Axios + browser set the boundary automatically.
      const { data } = await apiClient.post(
        `/api/v1/refunds/${encodeURIComponent(refundId)}/evidence/`,
        formData
      );
      return normalizeRefundRecord(data || { id: refundId });
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getById: async (refundId: string): Promise<Refund> => {
    try {
      const { data } = await apiClient.get(`/api/v1/refunds/${encodeURIComponent(refundId)}/`);
      return normalizeRefundRecord(data);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },
};
