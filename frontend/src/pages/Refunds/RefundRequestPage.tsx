import { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { refundsApi } from '@/api/refunds';
import { ordersApi } from '@/api/orders';
import type { OrderSummary, Refund } from '@/types';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIVE_REFUND_STATUSES = new Set(['PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSED']);

// ----------------------------------------------------------
// RefundRequestPage — Submit refund request via API
// ----------------------------------------------------------
export default function RefundRequestPage() {
  const [searchParams] = useSearchParams();
  const orderRef = searchParams.get('order') || '';
  const navigate = useNavigate();

  const [selectedOrderRef, setSelectedOrderRef] = useState(orderRef);
  const [customOrderRef, setCustomOrderRef] = useState(orderRef);
  const [isManualInput, setIsManualInput] = useState(!orderRef);
  const [userOrders, setUserOrders] = useState<OrderSummary[]>([]);

  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [evidence, setEvidence] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [myRefunds, setMyRefunds] = useState<Refund[]>([]);
  const [isLoadingRefunds, setIsLoadingRefunds] = useState(true);
  const submitLockRef = useRef(false);

  const loadRefunds = useCallback(async () => {
    setIsLoadingRefunds(true);
    try {
      const resp = await refundsApi.list();
      setMyRefunds(resp?.results || []);
    } catch {
      // Non-blocking: customer can still submit a refund request even if list fails transiently
    } finally {
      setIsLoadingRefunds(false);
    }
  }, []);

  useEffect(() => {
    if (orderRef) {
      setSelectedOrderRef(orderRef);
      setCustomOrderRef(orderRef);
      setIsManualInput(false);
    }
    const loadOrders = async () => {
      try {
        const resp = await ordersApi.list();
        const list = resp?.results || [];
        setUserOrders(list);
        if (!orderRef && list.length > 0) {
          const firstRef = list[0].reference_code || list[0].reference || list[0].order_reference || list[0].id || '';
          setSelectedOrderRef(firstRef);
          setCustomOrderRef(firstRef);
          setIsManualInput(false);
        } else if (!orderRef) {
          setIsManualInput(true);
        }
      } catch {
        setIsManualInput(true);
      }
    };
    void loadOrders();
    void loadRefunds();
  }, [orderRef, loadRefunds]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      setEvidence(Array.from<File>(e.target.files).slice(0, 5));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;

    setSubmitError(null);
    const finalOrderRef = (isManualInput ? customOrderRef : selectedOrderRef).trim();
    const trimmedReason = reason.trim();
    const trimmedDescription = description.trim();
    const trimmedAmount = amount.trim();

    if (!finalOrderRef) {
      const msg = 'Please enter or select an order reference.';
      setSubmitError(msg);
      toast.error(msg);
      return;
    }
    if (!trimmedReason || !trimmedDescription) {
      const msg = 'Please select a reason and enter a detailed description.';
      setSubmitError(msg);
      toast.error(msg);
      return;
    }

    if (trimmedAmount !== '') {
      const parsedAmount = Number(trimmedAmount.replace(/,/g, ''));
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        const msg = 'Refund amount must be greater than ₦0 (or leave blank for a full refund).';
        setSubmitError(msg);
        toast.error(msg);
        return;
      }
    }

    // Match against loaded customer orders so we pass the authoritative order UUID + reference_code
    const matchedOrder = userOrders.find((o) => {
      const candidates = [o.reference_code, o.reference, o.order_reference, o.id]
        .filter(Boolean)
        .map((v) => String(v).trim().toLowerCase());
      return candidates.includes(finalOrderRef.toLowerCase());
    });

    // Prevent duplicate active refund requests for the same order when already visible in refund history
    const normalizedTarget = finalOrderRef.toLowerCase();
    const existingActiveRefund = myRefunds.find((r) => {
      const status = String(r.status || '').toUpperCase();
      if (!ACTIVE_REFUND_STATUSES.has(status)) return false;
      const refundOrderRef = String(r.order_reference || '').trim().toLowerCase();
      const refundOrderId = String((r as any).order || '').trim().toLowerCase();
      const matchedId = matchedOrder?.id ? String(matchedOrder.id).trim().toLowerCase() : '';
      return (
        refundOrderRef === normalizedTarget ||
        (matchedId && refundOrderId === matchedId)
      );
    });
    if (existingActiveRefund) {
      const msg = `A refund request (${existingActiveRefund.status}) already exists for order #${finalOrderRef}.`;
      setSubmitError(msg);
      toast.error(msg);
      return;
    }

    const orderUuid =
      matchedOrder?.id && UUID_REGEX.test(String(matchedOrder.id))
        ? String(matchedOrder.id)
        : UUID_REGEX.test(finalOrderRef)
        ? finalOrderRef
        : undefined;
    const resolvedOrderReference =
      matchedOrder?.reference_code ||
      matchedOrder?.reference ||
      matchedOrder?.order_reference ||
      (!UUID_REGEX.test(finalOrderRef) ? finalOrderRef : undefined);

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      // Submit refund request (omit `amount` when blank so backend resolves full payment amount)
      const refund = await refundsApi.submit({
        order: orderUuid,
        order_reference: resolvedOrderReference,
        reason: trimmedReason,
        description: trimmedDescription,
        amount: trimmedAmount || undefined,
      });

      // Upload evidence files if any — failures here do NOT undo the already-persisted refund request
      let evidenceUploadFailed = false;
      if (evidence.length > 0 && refund.id) {
        for (const file of evidence) {
          try {
            const formData = new FormData();
            formData.append('file', file);
            await refundsApi.uploadEvidence(refund.id, formData);
          } catch {
            evidenceUploadFailed = true;
          }
        }
      }

      setMyRefunds((prev) => [refund, ...prev.filter((r) => r.id !== refund.id)]);
      if (evidenceUploadFailed) {
        toast.success('Refund request submitted! One or more evidence files could not be uploaded.');
      } else {
        toast.success('Refund request submitted successfully.');
      }
      navigate(`/dashboard/refunds/${encodeURIComponent(refund.id)}`);
    } catch (err: any) {
      const detailMessage = err?.details
        ? Object.values(err.details).flat().filter(Boolean).join(' ')
        : '';
      const message =
        (typeof err?.message === 'string' && err.message.trim()) ||
        detailMessage ||
        'Failed to submit refund request. Please check your order details and try again.';
      setSubmitError(message);
      toast.error(message);
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const refundReasons = [
    'Item not as described',
    'Item damaged on arrival',
    'Wrong item received',
    'Item not received',
    'Quality not satisfactory',
    'Changed my mind',
    'Other',
  ];

  const currentRef = isManualInput ? customOrderRef : selectedOrderRef;

  return (
    <div className="container" style={pageStyles}>
      <Link to={currentRef ? `/dashboard/orders/${currentRef}` : '/dashboard/orders'} style={backLinkStyles}>
        ← Back to Orders
      </Link>

      <h1 style={titleStyles}>Request Refund</h1>

      <form onSubmit={handleSubmit} style={formStyles}>
        {/* Order Reference Input / Selection */}
        <div style={fieldStyles}>
          <label style={labelStyles}>Order Reference *</label>
          {userOrders.length > 0 && !orderRef ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <select
                value={isManualInput ? '__manual__' : selectedOrderRef}
                onChange={e => {
                  if (e.target.value === '__manual__') {
                    setIsManualInput(true);
                  } else {
                    setIsManualInput(false);
                    setSelectedOrderRef(e.target.value);
                  }
                }}
                style={selectStyles}
              >
                {userOrders.map(o => {
                  const ref = o.reference_code || o.reference || o.order_reference || o.id;
                  return (
                    <option key={o.id || ref} value={ref}>
                      #{ref} ({o.status}) - {new Date(o.created_at).toLocaleDateString()}
                    </option>
                  );
                })}
                <option value="__manual__">-- Enter a different order reference --</option>
              </select>
              {isManualInput && (
                <input
                  type="text"
                  placeholder="e.g. ORD-ABC12345"
                  value={customOrderRef}
                  onChange={e => setCustomOrderRef(e.target.value)}
                  style={inputStyles}
                  required
                />
              )}
            </div>
          ) : (
            <div>
              <input
                type="text"
                placeholder="e.g. ORD-ABC12345"
                value={isManualInput ? customOrderRef : (selectedOrderRef || customOrderRef)}
                onChange={e => {
                  setCustomOrderRef(e.target.value);
                  setSelectedOrderRef(e.target.value);
                }}
                style={inputStyles}
                required
              />
              <span style={hintStyles}>
                {orderRef ? `Pre-filled from order #${orderRef}` : 'Enter the Order Reference from your order receipt.'}
              </span>
            </div>
          )}
        </div>

        {/* Reason */}
        <div style={fieldStyles}>
          <label style={labelStyles}>Reason *</label>
          <select
            value={reason}
            onChange={e => setReason(e.target.value)}
            style={selectStyles}
            required
          >
            <option value="">Select a reason</option>
            {refundReasons.map(r => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>

        {/* Description */}
        <div style={fieldStyles}>
          <label style={labelStyles}>Description *</label>
          <textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            style={textareaStyles}
            placeholder="Describe the issue in detail..."
            rows={5}
            required
          />
        </div>

        {/* Amount */}
        <div style={fieldStyles}>
          <label style={labelStyles}>Refund Amount (₦)</label>
          <input
            type="number"
            value={amount}
            onChange={e => setAmount(e.target.value)}
            style={inputStyles}
            placeholder="Leave blank for full refund"
            min="0"
            step="0.01"
          />
          <span style={hintStyles}>Leave blank to request a full refund.</span>
        </div>

        {/* Evidence Upload */}
        <div style={fieldStyles}>
          <label style={labelStyles}>Evidence (photos/screenshots)</label>
          <div style={uploadZoneStyles}>
            <input
              type="file"
              multiple
              accept="image/*"
              onChange={handleFileChange}
              style={{ display: 'none' }}
              id="evidence-upload"
            />
            <label htmlFor="evidence-upload" style={uploadLabelStyles}>
              📎 Click to upload files (max 5)
            </label>
            {evidence.length > 0 && (
              <div style={fileListStyles}>
                {evidence.map((f, i) => (
                  <span key={i} style={fileTagStyles}>{f.name}</span>
                ))}
              </div>
            )}
          </div>
        </div>

        {submitError && (
          <div
            role="alert"
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#991b1b',
              fontSize: 'var(--text-xs)',
              lineHeight: 1.5,
            }}
          >
            {submitError}
          </div>
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          style={{
            ...submitBtnStyles,
            width: '100%',
            minHeight: '44px',
            touchAction: 'manipulation',
            cursor: isSubmitting ? 'not-allowed' : 'pointer',
            opacity: isSubmitting ? 0.6 : 1,
          }}
        >
          {isSubmitting ? 'Submitting...' : 'Submit Refund Request'}
        </button>
      </form>

      {/* Customer's Submitted Refund Requests */}
      {!isLoadingRefunds && myRefunds.length > 0 && (
        <div style={formStyles}>
          <h2 style={{ margin: 0, fontSize: 'var(--text-base)', fontWeight: 'var(--font-bold)', color: 'var(--color-text)' }}>
            Your Refund Requests
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {myRefunds.map((refItem) => (
              <Link
                key={refItem.id}
                to={`/dashboard/refunds/${encodeURIComponent(refItem.id)}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                  flexWrap: 'wrap',
                  padding: '12px 14px',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  textDecoration: 'none',
                  color: 'inherit',
                  backgroundColor: 'var(--color-bg-subtle)',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <span style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text)' }}>
                    Order #{refItem.order_reference}
                  </span>
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                    {refItem.reason} · {new Date(refItem.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  {Number(refItem.amount) > 0 && (
                    <span style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text)' }}>
                      ₦{Number(refItem.amount).toLocaleString()}
                    </span>
                  )}
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      padding: '3px 10px',
                      borderRadius: '999px',
                      backgroundColor:
                        refItem.status === 'APPROVED' || refItem.status === 'PROCESSED'
                          ? 'rgba(46, 213, 115, 0.14)'
                          : refItem.status === 'REJECTED'
                          ? 'rgba(231, 76, 60, 0.14)'
                          : 'rgba(255, 165, 2, 0.14)',
                      color:
                        refItem.status === 'APPROVED' || refItem.status === 'PROCESSED'
                          ? '#15803d'
                          : refItem.status === 'REJECTED'
                          ? '#b91c1c'
                          : '#b45309',
                    }}
                  >
                    {String(refItem.status || 'PENDING').replace(/_/g, ' ')}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Styling
const pageStyles: React.CSSProperties = {
  paddingTop: 'var(--space-6)',
  paddingBottom: 'var(--space-12)',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-4)',
  maxWidth: '600px',
  margin: '0 auto',
};

const backLinkStyles: React.CSSProperties = {
  fontSize: 'var(--text-xs)',
  color: 'var(--color-text-muted)',
  textDecoration: 'none',
  fontWeight: 'var(--font-medium)',
};

const titleStyles: React.CSSProperties = {
  fontSize: 'var(--text-xl)',
  fontWeight: 'var(--font-bold)',
  color: 'var(--color-text)',
};

const formStyles: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-5)',
  padding: 'var(--space-6)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
  backgroundColor: '#ffffff',
};

const fieldStyles: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-2)',
};

const labelStyles: React.CSSProperties = {
  fontSize: 'var(--text-xs)',
  fontWeight: 'var(--font-semibold)',
  color: 'var(--color-text)',
};

const selectStyles: React.CSSProperties = {
  padding: '10px 12px',
  fontSize: 'var(--text-sm)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontFamily: 'var(--font-sans)',
  backgroundColor: '#ffffff',
};

const textareaStyles: React.CSSProperties = {
  padding: '10px 12px',
  fontSize: 'var(--text-sm)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontFamily: 'var(--font-sans)',
  resize: 'vertical',
};

const inputStyles: React.CSSProperties = {
  padding: '10px 12px',
  fontSize: 'var(--text-sm)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontFamily: 'var(--font-sans)',
};

const hintStyles: React.CSSProperties = {
  fontSize: '10px',
  color: 'var(--color-text-muted)',
};

const uploadZoneStyles: React.CSSProperties = {
  border: '2px dashed var(--color-border)',
  borderRadius: 'var(--radius-md)',
  padding: 'var(--space-4)',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-2)',
};

const uploadLabelStyles: React.CSSProperties = {
  fontSize: 'var(--text-sm)',
  color: 'var(--color-primary)',
  cursor: 'pointer',
  fontWeight: 'var(--font-medium)',
  textAlign: 'center',
};

const fileListStyles: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 'var(--space-2)',
};

const fileTagStyles: React.CSSProperties = {
  fontSize: '10px',
  padding: '2px 8px',
  backgroundColor: 'var(--color-bg-subtle)',
  borderRadius: 'var(--radius-full)',
  color: 'var(--color-text-muted)',
};

const submitBtnStyles: React.CSSProperties = {
  padding: '12px 24px',
  backgroundColor: 'var(--color-primary)',
  color: '#ffffff',
  border: 'none',
  borderRadius: 'var(--radius-md)',
  fontWeight: 'var(--font-bold)',
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
};
