import React, { memo, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ProductSummary } from '@/types';
import ProductCard from '@/components/product/ProductCard';
import { isDiscountActiveNow } from '@/services/homepagePlacementService';
import { useSharedClock } from '@/utils/clock';
import { DEALS_CAMPAIGN_END_ISO, getDealsCountdownState } from '@/utils/dealsCountdown';

interface DealsAndDiscountsSectionProps {
  products: ProductSummary[];
  title?: string;
  subtitle?: string;
  viewAllUrl?: string;
}

/**
 * Isolated 1-second campaign header timer so ticking seconds never force
 * all product cards inside DealsAndDiscountsSection to re-render every second.
 */
const CampaignHeaderCountdown = memo(function CampaignHeaderCountdown({
  onExpire,
}: {
  onExpire: () => void;
}) {
  const now = useSharedClock(true);
  const campaignCountdown = getDealsCountdownState(DEALS_CAMPAIGN_END_ISO, now);

  useEffect(() => {
    if (campaignCountdown.isExpired) {
      onExpire();
    }
  }, [campaignCountdown.isExpired, onExpire]);

  if (campaignCountdown.isExpired) return null;

  return (
    <span
      style={campaignCountdownPillStyles}
      aria-label={campaignCountdown.formatted}
    >
      {campaignCountdown.formatted}
    </span>
  );
});

export default function DealsAndDiscountsSection({
  products,
  title = 'Deals & Discounts',
  subtitle = 'Exclusive markdowns and limited-time discounts',
  viewAllUrl = '/products?section=deals-and-discounts',
}: DealsAndDiscountsSectionProps) {
  const [isCampaignExpired, setIsCampaignExpired] = useState(
    () => getDealsCountdownState(DEALS_CAMPAIGN_END_ISO).isExpired
  );

  // Filter for valid active discounts (re-evaluates when products change or campaign expires)
  const activeDealProducts = useMemo(() => {
    const now = new Date();
    return (products || []).filter((p) => {
      const discountConfig = (p as any).discount_config;
      if (discountConfig) {
        return isDiscountActiveNow(discountConfig, now);
      }
      return Boolean((p as any).is_discount) || ((p as any).discount_percentage && (p as any).discount_percentage > 0);
    });
  }, [products, isCampaignExpired]);

  const hasConfiguredDeals = useMemo(
    () =>
      (products || []).some(
        (p) => Boolean((p as any).discount_config) || Boolean((p as any).is_discount)
      ),
    [products]
  );

  if ((!activeDealProducts || activeDealProducts.length === 0) && !hasConfiguredDeals) {
    return null;
  }

  if (activeDealProducts.length === 0 && hasConfiguredDeals && isCampaignExpired) {
    return (
      <div className="deals-and-discounts-section" style={{ width: '100%' }}>
        <div style={sectionHeaderStyles}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h2 style={sectionTitleStyles}>
              <span style={{ marginRight: '6px' }}>🏷️</span>
              {title}
            </h2>
            <span style={expiredBannerPillStyles}>Campaign Ended</span>
          </div>
          <Link to="/products" style={seeAllStyles}>
            Browse Marketplace &gt;
          </Link>
        </div>
        <div style={expiredCardStyles}>
          This Deals &amp; Discounts campaign ended on 1 January 2027. Regular store pricing is now active across the catalogue.
        </div>
      </div>
    );
  }

  if (activeDealProducts.length === 0) {
    return null;
  }

  return (
    <div className="deals-and-discounts-section" style={{ width: '100%' }}>
      {/* Clean standard section header matching other homepage collections */}
      <div style={sectionHeaderStyles}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <h2 style={sectionTitleStyles}>
            <span style={{ marginRight: '6px' }}>🏷️</span>
            {title}
          </h2>
          {!isCampaignExpired && (
            <CampaignHeaderCountdown onExpire={() => setIsCampaignExpired(true)} />
          )}
          {subtitle && <p style={sectionSubtitleStyles}>{subtitle}</p>}
        </div>
        <Link to={viewAllUrl} style={seeAllStyles}>
          View All &gt;
        </Link>
      </div>

      {/* Horizontal Carousel of standard compact Product Cards */}
      <div
        className="homepage-carousel-container"
        style={{
          display: 'flex',
          gap: '12px',
          overflowX: 'auto',
          paddingBottom: '12px',
          paddingTop: '2px',
          scrollSnapType: 'x proximity',
          touchAction: 'pan-x pan-y',
          WebkitOverflowScrolling: 'touch',
          scrollbarWidth: 'thin',
        }}
      >
        {activeDealProducts.map((p) => (
          <div
            key={p.id}
            style={{
              flex: '0 0 170px',
              minWidth: '160px',
              maxWidth: '200px',
              scrollSnapAlign: 'start',
            }}
          >
            <ProductCard product={p} />
          </div>
        ))}
      </div>
    </div>
  );
}

const sectionHeaderStyles: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: '12px',
  gap: '12px',
  flexWrap: 'wrap',
};

const sectionTitleStyles: React.CSSProperties = {
  fontSize: '16px',
  fontWeight: 700,
  color: '#0f172a',
  margin: 0,
  lineHeight: 1.25,
};

const sectionSubtitleStyles: React.CSSProperties = {
  fontSize: '12px',
  color: '#64748b',
  margin: 0,
};

const seeAllStyles: React.CSSProperties = {
  fontSize: '12px',
  fontWeight: 700,
  color: '#ff7a00',
  textDecoration: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
};

const campaignCountdownPillStyles: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '3px 9px',
  borderRadius: '999px',
  backgroundColor: '#fff7ed',
  border: '1px solid #fed7aa',
  color: '#c2410c',
  fontSize: '11px',
  fontWeight: 700,
  whiteSpace: 'nowrap',
  fontVariantNumeric: 'tabular-nums',
  letterSpacing: '0.02em',
};

const expiredBannerPillStyles: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '3px 9px',
  borderRadius: '999px',
  backgroundColor: '#f1f5f9',
  border: '1px solid #cbd5e1',
  color: '#475569',
  fontSize: '11px',
  fontWeight: 700,
};

const expiredCardStyles: React.CSSProperties = {
  padding: '14px 16px',
  borderRadius: '10px',
  backgroundColor: '#f8fafc',
  border: '1px solid #e2e8f0',
  color: '#475569',
  fontSize: '13px',
};
