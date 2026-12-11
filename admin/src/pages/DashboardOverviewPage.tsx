import { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import { adminApi } from '@/api/admin';
import { adminCache } from '@/services/adminCache';
import type { AnalyticsOverviewResult, AnalyticsSourceStatus, AnalyticsRange } from '@/services/analyticsAggregator';
import { Skeleton } from '@/components/common/Skeleton';
import { ApiErrorMessage } from '@/components/common/ApiErrorMessage';
import type { APIError } from '@/types';

type DashboardData = AnalyticsOverviewResult & {
  sources: AnalyticsSourceStatus[];
  discrepancies: string[];
};

const RANGES: Array<{ id: AnalyticsRange; label: string }> = [
  { id: 'TODAY', label: 'Today' },
  { id: '7D', label: 'Last 7 Days' },
  { id: '30D', label: 'Last 30 Days' },
  { id: 'ALL', label: 'All Time' },
];

export default function DashboardOverviewPage() {
  const [range, setRange] = useState<AnalyticsRange>('ALL');
  const [data, setData] = useState<DashboardData | null>(
    () => adminCache.get<DashboardData>('analytics:overview:ALL')?.data || null
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !adminCache.get<DashboardData>('analytics:overview:ALL')
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<APIError | null>(null);

  const fetchOverview = useCallback(async (selectedRange: AnalyticsRange, showToast = false, force = false) => {
    const cached = adminCache.get<DashboardData>('analytics:overview:' + selectedRange);
    if (showToast) {
      setIsRefreshing(true);
    } else if (!cached) {
      setIsLoading(true);
    }
    setError(null);
    try {
      const res = await adminApi.getAnalyticsOverview(selectedRange, showToast || force);
      setData(res);
      if (showToast) {
        toast.success('Analytics refreshed');
      }
    } catch (err: any) {
      setError(err);
      if (showToast) {
        toast.error('Failed to load dashboard analytics.');
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview(range);
  }, [range, fetchOverview]);

  useEffect(() => {
    const handleProductsUpdated = () => {
      void fetchOverview(range, false, true);
    };
    window.addEventListener('dovi-products-updated', handleProductsUpdated);
    return () => {
      window.removeEventListener('dovi-products-updated', handleProductsUpdated);
    };
  }, [range, fetchOverview]);

  const formatCurrency = (val: string | number | null | undefined) => {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency: 'NGN',
      minimumFractionDigits: 0,
    }).format(parseFloat(val?.toString() || '0'));
  };

  if (isLoading && !data) {
    return (
      <div style={containerStyles}>
        <div style={headerRowStyles}>
          <h2 style={titleStyles}>Dashboard Overview</h2>
        </div>
        <div style={gridStyles}>
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} height="130px" borderRadius="12px" />
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginTop: '24px' }}>
          <Skeleton height="320px" borderRadius="12px" />
          <Skeleton height="320px" borderRadius="12px" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div style={containerStyles}>
        <h2 style={titleStyles}>Dashboard Overview</h2>
        <ApiErrorMessage error={error} />
        <button
          onClick={() => fetchOverview(range)}
          style={primaryButtonStyles}
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const orders = data.orders || {
    total: 0,
    pending: 0,
    in_fulfilment: 0,
    completed: 0,
    cancelled: 0,
    refund_related: 0,
    other: 0,
    by_status: {},
  };

  const productsOverview = data.products || {
    total: 0,
    published: 0,
    draft: 0,
    paused: 0,
    archived: 0,
    inactive_or_unpublished: 0,
    other: 0,
    by_status: {},
    source_ok: false,
    truncated: false,
    source: 'unavailable' as const,
  };

  const revenueLabel =
    range === 'TODAY'
      ? 'Revenue (Today)'
      : range === '7D'
      ? 'Revenue (7 Days)'
      : range === '30D'
      ? 'Revenue (30 Days)'
      : 'Revenue (Fulfilled)';

  const primaryCards = [
    {
      label: 'Total Products',
      value: productsOverview.source_ok
        ? `${productsOverview.total.toLocaleString()} Products`
        : 'Unavailable',
      sub: productsOverview.source_ok
        ? `${productsOverview.published} published · ${productsOverview.draft} draft · ${productsOverview.inactive_or_unpublished} inactive`
        : 'Unable to load product totals from backend',
      icon: '🛍️',
      color: 'linear-gradient(135deg, #ff7a00 0%, #ea580c 100%)',
      href: '/products',
    },
    {
      label: 'Total Customers',
      value: data.users?.total ?? 0,
      sub: `+${data.users?.new_today ?? 0} joined today · ${data.users?.total ?? 0} registered`,
      icon: '👥',
      color: 'linear-gradient(135deg, #0ea5e9 0%, #0284c7 100%)',
      href: '/users',
    },
    {
      label: 'Total Orders',
      value: `${orders.total} Orders`,
      sub: `${orders.in_fulfilment} in fulfilment · ${orders.completed} completed`,
      icon: '📦',
      color: 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)',
      href: '/orders',
    },
    {
      label: 'Pending Payments',
      value: `${data.payments_summary?.pending ?? 0} To Verify`,
      sub: `Bank transfers awaiting admin verification`,
      icon: '⏳',
      color: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
      href: '/payments?status=PENDING_VERIFICATION',
    },
    {
      label: 'Confirmed Payments',
      value: `${data.payments_summary?.successful ?? orders.completed} Verified`,
      sub: `${formatCurrency(data.payments_summary?.verified_amount ?? data.revenue?.range_total)} collected`,
      icon: '✅',
      color: 'linear-gradient(135deg, #10b981 0%, #047857 100%)',
      href: '/payments?status=PAID',
    },
    {
      label: revenueLabel,
      value: formatCurrency(data.revenue?.range_total),
      sub: `Month: ${formatCurrency(data.revenue?.month)} · Today: ${formatCurrency(data.revenue?.today)}`,
      icon: '💰',
      color: 'linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)',
      href: '/orders',
    },
    {
      label: 'Save2Own Goals',
      value: `${data.save2own?.total_goals ?? data.save2own?.active_goals ?? 0} Goals`,
      sub: `${data.save2own?.active_goals ?? 0} active · ${formatCurrency(data.save2own?.confirmed_amount)} saved`,
      icon: '🎯',
      color: 'linear-gradient(135deg, #ec4899 0%, #be185d 100%)',
      href: '/save2own',
    },
  ];

  const allWarnings = [
    ...(data.warnings || []),
    ...(data.discrepancies || []),
  ];

  return (
    <div style={containerStyles}>
      {/* Header with Title and Range Selector */}
      <div style={headerRowStyles}>
        <div>
          <h2 style={titleStyles}>Dashboard Overview</h2>
          <p style={subtitleStyles}>
            Accurate, real-time activity and revenue synchronized with backend database records.
          </p>
        </div>

        <div style={controlsRowStyles}>
          <div style={rangeToggleGroupStyles}>
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                style={range === r.id ? activeRangeBtnStyles : inactiveRangeBtnStyles}
              >
                {r.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => fetchOverview(range, true)}
            disabled={isRefreshing}
            style={refreshBtnStyles}
            title="Refresh analytics data"
          >
            {isRefreshing ? 'Refreshing...' : '🔄 Refresh'}
          </button>
        </div>
      </div>

      {/* Data Health / Warnings Notice */}
      {allWarnings.length > 0 && (
        <div style={warningNoticeStyles}>
          <span style={{ fontSize: '18px' }}>⚠️</span>
          <div style={{ flex: 1, fontSize: '12px', color: '#92400e' }}>
            <strong>Data Health Notice:</strong>
            <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
              {allWarnings.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={() => fetchOverview(range, true)}
            style={{
              padding: '6px 12px',
              backgroundColor: '#d97706',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              alignSelf: 'center',
            }}
          >
            🔄 Retry Sources
          </button>
        </div>
      )}

      {/* Operational Attention Required Banner */}
      {((data.payments_summary?.pending ?? 0) > 0 || (data.vendors?.pending ?? 0) > 0 || (data.refunds?.pending ?? 0) > 0) && (
        <div style={operationalBannerStyles}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '24px' }}>🔔</span>
            <div>
              <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#92400e' }}>
                Operational Attention Required
              </h4>
              <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: '#b45309' }}>
                {data.payments_summary?.pending ?? 0} payment submissions awaiting verification · {data.vendors?.pending ?? 0} vendor applications pending review · {data.refunds?.pending ?? 0} pending refunds
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {(data.payments_summary?.pending ?? 0) > 0 && (
              <a
                href="/payments?status=PENDING_VERIFICATION"
                style={actionNoticeBtnStyles('#b45309', '#fef3c7')}
              >
                Verify Payments ({data.payments_summary?.pending}) →
              </a>
            )}
            {(data.vendors?.pending ?? 0) > 0 && (
              <a
                href="/users"
                style={actionNoticeBtnStyles('#0369a1', '#e0f2fe')}
              >
                Review Vendors ({data.vendors?.pending}) →
              </a>
            )}
            {(data.refunds?.pending ?? 0) > 0 && (
              <a
                href="/refunds"
                style={actionNoticeBtnStyles('#991b1b', '#fee2e2')}
              >
                Review Refunds ({data.refunds?.pending}) →
              </a>
            )}
          </div>
        </div>
      )}

      {/* KPI Cards Grid */}
      <div style={gridStyles}>
        {primaryCards.map((c, i) => (
          <a
            key={i}
            href={c.href}
            style={widgetCardLinkStyles}
          >
            <div style={widgetInfoStyles}>
              <span style={widgetLabelStyles}>{c.label}</span>
              <span style={widgetValueStyles}>{c.value}</span>
              <span style={widgetSubStyles}>{c.sub}</span>
            </div>
            <div style={{ ...widgetIconStyles, background: c.color }}>{c.icon}</div>
          </a>
        ))}
      </div>

      {/* Product Catalogue Overview */}
      <div style={cardStyles}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h3 style={cardTitleStyles}>
            Product Catalogue Overview (
            {productsOverview.source_ok ? `${productsOverview.total.toLocaleString()} Total Products` : 'Unavailable'}
            )
          </h3>
          <a href="/products" style={{ fontSize: '12px', color: '#ff7a00', fontWeight: 600, textDecoration: 'none' }}>
            Manage Products →
          </a>
        </div>
        {productsOverview.source_ok ? (
          <div style={statusBreakdownGridStyles}>
            <div style={{ ...statusPillCardStyles, borderLeft: '4px solid #ff7a00' }}>
              <span style={statusPillLabelStyles}>Total Products</span>
              <span style={statusPillValueStyles}>{productsOverview.total.toLocaleString()}</span>
              <span style={statusPillHintStyles}>All product records on DOVI</span>
            </div>
            <div style={{ ...statusPillCardStyles, borderLeft: '4px solid #10b981' }}>
              <span style={statusPillLabelStyles}>Published Products</span>
              <span style={statusPillValueStyles}>{productsOverview.published.toLocaleString()}</span>
              <span style={statusPillHintStyles}>Live &amp; visible on storefront</span>
            </div>
            <div style={{ ...statusPillCardStyles, borderLeft: '4px solid #f59e0b' }}>
              <span style={statusPillLabelStyles}>Draft Products</span>
              <span style={statusPillValueStyles}>{productsOverview.draft.toLocaleString()}</span>
              <span style={statusPillHintStyles}>Saved drafts awaiting publication</span>
            </div>
            <div style={{ ...statusPillCardStyles, borderLeft: '4px solid #6b7280' }}>
              <span style={statusPillLabelStyles}>Inactive / Unpublished</span>
              <span style={statusPillValueStyles}>{productsOverview.inactive_or_unpublished.toLocaleString()}</span>
              <span style={statusPillHintStyles}>
                {productsOverview.paused} paused · {productsOverview.archived} archived
              </span>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', borderRadius: '8px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '13px', gap: '12px', flexWrap: 'wrap' }}>
            <span>Unable to retrieve authoritative product totals from the backend right now.</span>
            <button
              type="button"
              onClick={() => fetchOverview(range, true, true)}
              style={{
                padding: '6px 12px',
                backgroundColor: '#dc2626',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              🔄 Retry
            </button>
          </div>
        )}
      </div>

      {/* Order Status Lifecycle Breakdown */}
      <div style={cardStyles}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={cardTitleStyles}>Order Lifecycle Breakdown ({orders.total} Total Orders)</h3>
          <a href="/orders" style={{ fontSize: '12px', color: '#ff7a00', fontWeight: 600, textDecoration: 'none' }}>
            View All in Orders →
          </a>
        </div>
        <div style={statusBreakdownGridStyles}>
          <div style={{ ...statusPillCardStyles, borderLeft: '4px solid #f59e0b' }}>
            <span style={statusPillLabelStyles}>Pending Payment</span>
            <span style={statusPillValueStyles}>{orders.pending}</span>
            <span style={statusPillHintStyles}>Unpaid checkout sessions</span>
          </div>
          <div style={{ ...statusPillCardStyles, borderLeft: '4px solid #3b82f6' }}>
            <span style={statusPillLabelStyles}>In Fulfilment</span>
            <span style={statusPillValueStyles}>{orders.in_fulfilment}</span>
            <span style={statusPillHintStyles}>Paid, processing or in transit</span>
          </div>
          <div style={{ ...statusPillCardStyles, borderLeft: '4px solid #10b981' }}>
            <span style={statusPillLabelStyles}>Completed / Delivered</span>
            <span style={statusPillValueStyles}>{orders.completed}</span>
            <span style={statusPillHintStyles}>Successfully received by buyer</span>
          </div>
          <div style={{ ...statusPillCardStyles, borderLeft: '4px solid #ef4444' }}>
            <span style={statusPillLabelStyles}>Cancelled / Refunded</span>
            <span style={statusPillValueStyles}>{orders.cancelled + orders.refund_related}</span>
            <span style={statusPillHintStyles}>{orders.refund_related} refund requests</span>
          </div>
        </div>
      </div>

      {/* Save2Own & Delivery Analytics Summary Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px', marginBottom: '24px' }}>
        {/* Save2Own Lifecycle & Participants */}
        <div style={cardStyles}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={cardTitleStyles}>Save2Own Goals &amp; Participants</h3>
            <a href="/save2own" style={{ fontSize: '12px', color: '#ff7a00', fontWeight: 600, textDecoration: 'none' }}>
              Participants ({data.save2own?.total_participants ?? 0}) →
            </a>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
            <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#f9fafb', border: '1px solid #e5e7eb' }}>
              <div style={{ fontSize: '11px', color: '#6b7280', textTransform: 'uppercase', fontWeight: 600 }}>Active Goals</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#10b981', marginTop: '2px' }}>{data.save2own?.active_goals ?? 0}</div>
              <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '2px' }}>Accumulating savings</div>
            </div>
            <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#f9fafb', border: '1px solid #e5e7eb' }}>
              <div style={{ fontSize: '11px', color: '#6b7280', textTransform: 'uppercase', fontWeight: 600 }}>Paused Goals</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#f59e0b', marginTop: '2px' }}>{data.save2own?.paused_goals ?? 0}</div>
              <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '2px' }}>Temporary hold</div>
            </div>
            <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#f9fafb', border: '1px solid #e5e7eb' }}>
              <div style={{ fontSize: '11px', color: '#6b7280', textTransform: 'uppercase', fontWeight: 600 }}>Completed</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#8b5cf6', marginTop: '2px' }}>{data.save2own?.completed_goals ?? 0}</div>
              <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '2px' }}>100% Funded &amp; Ordered</div>
            </div>
            <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#f9fafb', border: '1px solid #e5e7eb' }}>
              <div style={{ fontSize: '11px', color: '#6b7280', textTransform: 'uppercase', fontWeight: 600 }}>Draft / New</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#6b7280', marginTop: '2px' }}>{data.save2own?.draft_goals ?? 0}</div>
              <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '2px' }}>Pending activation</div>
            </div>
          </div>
          <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid #f3f4f6', display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
            <span>Verified Savings Capital: <strong style={{ color: '#10b981' }}>{formatCurrency(data.save2own?.confirmed_amount)}</strong></span>
            <span>Pending Review: <strong style={{ color: '#f59e0b' }}>{formatCurrency(data.save2own?.pending_amount)}</strong></span>
          </div>
        </div>

        {/* Deliveries & Fulfillment Status */}
        <div style={cardStyles}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={cardTitleStyles}>Delivery &amp; Logistics Overview</h3>
            <a href="/delivery/routes" style={{ fontSize: '12px', color: '#ff7a00', fontWeight: 600, textDecoration: 'none' }}>
              Delivery Routes →
            </a>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
            <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#f9fafb', border: '1px solid #e5e7eb' }}>
              <div style={{ fontSize: '11px', color: '#6b7280', textTransform: 'uppercase', fontWeight: 600 }}>Total Deliveries</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#3b82f6', marginTop: '2px' }}>{data.deliveries?.total ?? orders.total}</div>
              <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '2px' }}>Direct to destination</div>
            </div>
            <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#f9fafb', border: '1px solid #e5e7eb' }}>
              <div style={{ fontSize: '11px', color: '#6b7280', textTransform: 'uppercase', fontWeight: 600 }}>In Transit</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#0ea5e9', marginTop: '2px' }}>{data.deliveries?.in_transit ?? orders.in_fulfilment}</div>
              <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '2px' }}>Dispatched &amp; En Route</div>
            </div>
            <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#f9fafb', border: '1px solid #e5e7eb' }}>
              <div style={{ fontSize: '11px', color: '#6b7280', textTransform: 'uppercase', fontWeight: 600 }}>Delivered</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#10b981', marginTop: '2px' }}>{data.deliveries?.delivered ?? orders.completed}</div>
              <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '2px' }}>Successfully fulfilled</div>
            </div>
            <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#f9fafb', border: '1px solid #e5e7eb' }}>
              <div style={{ fontSize: '11px', color: '#6b7280', textTransform: 'uppercase', fontWeight: 600 }}>Fees Collected</div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: '#1f2937', marginTop: '4px' }}>{formatCurrency(data.deliveries?.fees_collected ?? 0)}</div>
              <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '2px' }}>Admin route rates</div>
            </div>
          </div>
          <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid #f3f4f6', fontSize: '12px', color: '#6b7280' }}>
            <span>Fulfillment Model: <strong>Direct to Customer Destination</strong> (Strictly No Hubs)</span>
          </div>
        </div>
      </div>

      {/* Payment Verification & Financial Integrity Summary */}
      <div style={{ ...cardStyles, marginBottom: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h3 style={cardTitleStyles}>Payment Analytics &amp; Financial Verification</h3>
          <span style={{ fontSize: '12px', color: '#10b981', fontWeight: 600 }}>
            🛡️ Verified Revenue Basis: Actual Transactions
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
          <div style={{ padding: '14px', borderRadius: '8px', backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0' }}>
            <div style={{ fontSize: '11px', color: '#065f46', textTransform: 'uppercase', fontWeight: 700 }}>Verified Collections</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#047857', marginTop: '4px' }}>
              {formatCurrency(data.payments_summary?.verified_amount ?? data.revenue?.range_total)}
            </div>
            <div style={{ fontSize: '11px', color: '#059669', marginTop: '2px' }}>
              {data.payments_summary?.successful ?? orders.completed} successful transactions
            </div>
          </div>
          <div style={{ padding: '14px', borderRadius: '8px', backgroundColor: '#fffbeb', border: '1px solid #fde68a' }}>
            <div style={{ fontSize: '11px', color: '#92400e', textTransform: 'uppercase', fontWeight: 700 }}>Pending Payment Value</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#b45309', marginTop: '4px' }}>
              {formatCurrency(data.payments_summary?.outstanding_amount ?? 0)}
            </div>
            <div style={{ fontSize: '11px', color: '#d97706', marginTop: '2px' }}>
              {data.payments_summary?.pending ?? orders.pending} sessions awaiting confirmation
            </div>
          </div>
          <div style={{ padding: '14px', borderRadius: '8px', backgroundColor: '#fef2f2', border: '1px solid #fecaca' }}>
            <div style={{ fontSize: '11px', color: '#991b1b', textTransform: 'uppercase', fontWeight: 700 }}>Failed / Rejected Attempts</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#dc2626', marginTop: '4px' }}>
              {data.payments_summary?.failed ?? 0}
            </div>
            <div style={{ fontSize: '11px', color: '#b91c1c', marginTop: '2px' }}>
              Excluded from revenue totals
            </div>
          </div>
          <div style={{ padding: '14px', borderRadius: '8px', backgroundColor: '#f5f3ff', border: '1px solid #ddd6fe' }}>
            <div style={{ fontSize: '11px', color: '#5b21b6', textTransform: 'uppercase', fontWeight: 700 }}>Refunds Processed</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#6d28d9', marginTop: '4px' }}>
              {formatCurrency(data.revenue?.refunded_in_range ?? 0)}
            </div>
            <div style={{ fontSize: '11px', color: '#7c3aed', marginTop: '2px' }}>
              {data.refunds?.pending ?? 0} pending review
            </div>
          </div>
        </div>
      </div>

      {/* Lists Row: Recent Orders & Recent Users */}
      <div style={listsGridStyles}>
        {/* Recent Orders */}
        <div style={cardStyles}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={cardTitleStyles}>Recent Marketplace Orders</h3>
            <a href="/orders" style={{ fontSize: '12px', color: '#ff7a00', fontWeight: 600, textDecoration: 'none' }}>
              All Orders →
            </a>
          </div>
          {data.recent_orders && data.recent_orders.length > 0 ? (
            <div style={tableWrapperStyles}>
              <table style={tableStyles}>
                <thead>
                  <tr style={tableHeaderRowStyles}>
                    <th style={tableHeaderStyles}>Reference</th>
                    <th style={tableHeaderStyles}>Amount</th>
                    <th style={tableHeaderStyles}>Status</th>
                    <th style={tableHeaderStyles}>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent_orders.map((o: any) => (
                    <tr key={o.reference} style={tableRowStyles}>
                      <td style={{ ...tableCellStyles, fontWeight: 700 }}>
                        <a href={`/orders?ref=${o.reference}`} style={{ color: '#ff7a00', textDecoration: 'none' }}>
                          {o.reference}
                        </a>
                      </td>
                      <td style={tableCellStyles}>{formatCurrency(o.total)}</td>
                      <td style={tableCellStyles}>
                        <span style={statusBadgeStyles(o.status)}>{o.status}</span>
                      </td>
                      <td style={tableCellStyles}>{new Date(o.created_at).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={emptyLabelStyles}>No recent orders recorded.</p>
          )}
        </div>

        {/* Recent Users */}
        <div style={cardStyles}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={cardTitleStyles}>Recent User Registrations</h3>
            <a href="/users" style={{ fontSize: '12px', color: '#ff7a00', fontWeight: 600, textDecoration: 'none' }}>
              All Users →
            </a>
          </div>
          {data.recent_users && data.recent_users.length > 0 ? (
            <div style={listWrapperStyles}>
              {data.recent_users.map((u: any) => (
                <div key={u.id} style={userItemStyles}>
                  <div style={userAvatarStyles}>
                    {u.first_name?.[0]?.toUpperCase() ?? u.email?.[0]?.toUpperCase() ?? 'U'}
                  </div>
                  <div style={{ flex: 1 }}>
                    <span style={userNameStyles}>
                      {u.first_name || u.last_name ? `${u.first_name || ''} ${u.last_name || ''}`.trim() : 'Registered User'}
                    </span>
                    <span style={userEmailStyles}>{u.email}</span>
                  </div>
                  <span style={userDateStyles}>
                    {new Date(u.date_joined).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p style={emptyLabelStyles}>No recent registrations recorded.</p>
          )}
        </div>
      </div>
    </div>
  );
}

// Status badge styling helper
const statusBadgeStyles = (status: string): React.CSSProperties => {
  let backgroundColor = '#e5e7eb';
  let color = '#4b5563';

  if (status === 'PAID' || status === 'COMPLETED' || status === 'DELIVERED' || status === 'RECEIVED') {
    backgroundColor = '#d1fae5';
    color = '#065f46';
  } else if (status === 'PENDING_PAYMENT' || status === 'PROCESSING' || status === 'SHIPPED' || status === 'IN_TRANSIT') {
    backgroundColor = '#fef3c7';
    color = '#92400e';
  } else if (status === 'CANCELLED' || status === 'REFUNDED') {
    backgroundColor = '#fee2e2';
    color = '#991b1b';
  }

  return {
    backgroundColor,
    color,
    padding: '3px 8px',
    borderRadius: '4px',
    fontSize: '11px',
    fontWeight: 700,
    textTransform: 'uppercase',
  };
};

// ----------------------------------------------------------
// Styling Tokens
// ----------------------------------------------------------
const containerStyles: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '24px',
};

const headerRowStyles: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '16px',
};

const titleStyles: React.CSSProperties = {
  fontSize: '22px',
  fontWeight: 800,
  color: '#111827',
  margin: 0,
};

const subtitleStyles: React.CSSProperties = {
  fontSize: '13px',
  color: '#6b7280',
  margin: '4px 0 0 0',
};

const controlsRowStyles: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  flexWrap: 'wrap',
};

const rangeToggleGroupStyles: React.CSSProperties = {
  display: 'inline-flex',
  backgroundColor: '#f3f4f6',
  borderRadius: '8px',
  padding: '3px',
  gap: '4px',
};

const baseRangeBtn: React.CSSProperties = {
  border: 'none',
  padding: '6px 14px',
  borderRadius: '6px',
  fontSize: '12px',
  fontWeight: 600,
  cursor: 'pointer',
  transition: 'all 0.15s ease',
};

const activeRangeBtnStyles: React.CSSProperties = {
  ...baseRangeBtn,
  backgroundColor: '#ffffff',
  color: '#111827',
  boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
};

const inactiveRangeBtnStyles: React.CSSProperties = {
  ...baseRangeBtn,
  backgroundColor: 'transparent',
  color: '#6b7280',
};

const refreshBtnStyles: React.CSSProperties = {
  border: '1px solid #d1d5db',
  backgroundColor: '#ffffff',
  color: '#374151',
  padding: '7px 14px',
  borderRadius: '8px',
  fontSize: '12px',
  fontWeight: 600,
  cursor: 'pointer',
};

const primaryButtonStyles: React.CSSProperties = {
  backgroundColor: '#ff7a00',
  color: '#ffffff',
  border: 'none',
  padding: '8px 18px',
  borderRadius: '8px',
  fontWeight: 700,
  cursor: 'pointer',
  alignSelf: 'flex-start',
};

const warningNoticeStyles: React.CSSProperties = {
  display: 'flex',
  gap: '12px',
  alignItems: 'flex-start',
  backgroundColor: '#fffbeb',
  border: '1px solid #fef3c7',
  borderRadius: '8px',
  padding: '12px 16px',
};

const gridStyles: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
  gap: '18px',
};

const widgetCardLinkStyles: React.CSSProperties = {
  backgroundColor: '#ffffff',
  borderRadius: '12px',
  border: '1px solid #e5e7eb',
  padding: '20px',
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  textDecoration: 'none',
  color: 'inherit',
  boxShadow: '0 1px 4px rgba(0,0,0,0.03)',
  transition: 'transform 0.15s ease, box-shadow 0.15s ease',
};

const widgetInfoStyles: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
};

const widgetLabelStyles: React.CSSProperties = {
  fontSize: '12px',
  color: '#6b7280',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.4px',
};

const widgetValueStyles: React.CSSProperties = {
  fontSize: '22px',
  fontWeight: 800,
  color: '#111827',
};

const widgetSubStyles: React.CSSProperties = {
  fontSize: '12px',
  color: '#9ca3af',
};

const widgetIconStyles: React.CSSProperties = {
  width: '46px',
  height: '46px',
  borderRadius: '10px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: '20px',
  color: '#ffffff',
  flexShrink: 0,
};

const statusBreakdownGridStyles: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
  gap: '14px',
  marginTop: '8px',
};

const statusPillCardStyles: React.CSSProperties = {
  backgroundColor: '#f9fafb',
  borderRadius: '8px',
  padding: '14px 16px',
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
};

const statusPillLabelStyles: React.CSSProperties = {
  fontSize: '12px',
  fontWeight: 600,
  color: '#4b5563',
  textTransform: 'uppercase',
  letterSpacing: '0.4px',
};

const statusPillValueStyles: React.CSSProperties = {
  fontSize: '20px',
  fontWeight: 800,
  color: '#111827',
};

const statusPillHintStyles: React.CSSProperties = {
  fontSize: '11px',
  color: '#9ca3af',
};

const listsGridStyles: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
  gap: '24px',
};

const cardStyles: React.CSSProperties = {
  backgroundColor: '#ffffff',
  borderRadius: '12px',
  border: '1px solid #e5e7eb',
  padding: '22px',
  boxShadow: '0 1px 4px rgba(0,0,0,0.03)',
  display: 'flex',
  flexDirection: 'column',
  gap: '16px',
};

const cardTitleStyles: React.CSSProperties = {
  fontSize: '15px',
  fontWeight: 700,
  color: '#1f2937',
  margin: 0,
};

const tableWrapperStyles: React.CSSProperties = {
  overflowX: 'auto',
};

const tableStyles: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  textAlign: 'left',
};

const tableHeaderRowStyles: React.CSSProperties = {
  borderBottom: '2px solid #f3f4f6',
};

const tableHeaderStyles: React.CSSProperties = {
  padding: '10px 12px',
  fontSize: '11px',
  fontWeight: 700,
  color: '#6b7280',
  textTransform: 'uppercase',
};

const tableRowStyles: React.CSSProperties = {
  borderBottom: '1px solid #f3f4f6',
  fontSize: '13px',
};

const tableCellStyles: React.CSSProperties = {
  padding: '12px',
  color: '#374151',
};

const listWrapperStyles: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
};

const userItemStyles: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  paddingBottom: '12px',
  borderBottom: '1px solid #f3f4f6',
};

const userAvatarStyles: React.CSSProperties = {
  width: '36px',
  height: '36px',
  borderRadius: '50%',
  backgroundColor: 'rgba(255,122,0,0.12)',
  color: '#ff7a00',
  fontSize: '14px',
  fontWeight: 700,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const userNameStyles: React.CSSProperties = {
  display: 'block',
  fontSize: '13px',
  fontWeight: 700,
  color: '#1f2937',
};

const userEmailStyles: React.CSSProperties = {
  display: 'block',
  fontSize: '11px',
  color: '#9ca3af',
};

const userDateStyles: React.CSSProperties = {
  fontSize: '11px',
  color: '#6b7280',
};

const emptyLabelStyles: React.CSSProperties = {
  textAlign: 'center',
  color: '#9ca3af',
  fontSize: '13px',
  margin: '24px 0',
};

const operationalBannerStyles: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '16px 20px',
  backgroundColor: '#fffbeb',
  border: '1px solid #fde68a',
  borderRadius: '12px',
  marginBottom: '24px',
  flexWrap: 'wrap',
  gap: '12px',
  boxShadow: '0 1px 3px rgba(245, 158, 11, 0.08)',
};

const actionNoticeBtnStyles = (textColor: string, bgColor: string): React.CSSProperties => ({
  fontSize: '12px',
  fontWeight: 700,
  color: textColor,
  backgroundColor: bgColor,
  padding: '6px 14px',
  borderRadius: '6px',
  textDecoration: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  transition: 'opacity 150ms ease',
});
