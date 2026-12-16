import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import HeroBannerCarousel from '@/components/home/HeroBannerCarousel';
import ProductCard from '@/components/product/ProductCard';
import ProgressiveProductGrid from '@/components/home/ProgressiveProductGrid';
import DealsAndDiscountsSection from '@/components/home/DealsAndDiscountsSection';
import TrendingNowCarousel from '@/components/home/TrendingNowCarousel';
import {
  homepageApi,
  getCachedHomepageSections,
  subscribeToCatalogueAutoRefresh,
  applyActiveRotationsToSections,
} from '@/api/homepage';
import {
  broadcastRotationSync,
  computeNextRotationDelayMs,
  fetchActiveFeaturedRotations,
  hasDueTimerRotation,
  subscribeToRotationBroadcast,
  type ActiveRotationsResponse,
} from '@/api/homepageRotation';
import type { HomepageSection, ProductSummary } from '@/types';
import {
  ProductCardSkeleton,
  SectionSkeleton,
} from '@/components/common/Skeleton';

// Mandatory Homepage Section Ordering Specification:
// 1. Hero Banner
// 2. Best Sellers
// 3. Deals & Discounts
// 4. Trending Now
// 5. Save2Own
// 6. New Arrivals
// 7. Hot Sales
// 8. Featured Products

interface SectionSlotConfig {
  key: string;
  alternateKeys?: string[];
  defaultTitle: string;
  defaultSubtitle: string;
  defaultLayout: 'PRODUCT_GRID' | 'HORIZONTAL_CAROUSEL' | 'BANNER';
  ctaUrl: string;
  ctaText: string;
}

const ORDERED_SECTION_SLOTS: SectionSlotConfig[] = [
  {
    key: 'BEST_SELLERS',
    alternateKeys: ['sec-best-sellers'],
    defaultTitle: 'Best Sellers',
    defaultSubtitle: 'Top performing products in the catalog',
    defaultLayout: 'PRODUCT_GRID',
    ctaUrl: '/products?section=best-sellers',
    ctaText: 'View All',
  },
  {
    key: 'DISCOUNTS',
    alternateKeys: ['DEALS_AND_DISCOUNTS', 'sec-discounts'],
    defaultTitle: 'Deals & Discounts',
    defaultSubtitle: 'Exclusive markdowns and limited-time discounts',
    defaultLayout: 'HORIZONTAL_CAROUSEL',
    ctaUrl: '/products?section=deals-and-discounts',
    ctaText: 'View All',
  },
  {
    key: 'TRENDING_NOW',
    alternateKeys: ['TRENDING', 'sec-trending'],
    defaultTitle: 'Trending Now',
    defaultSubtitle: 'High demand products right now',
    defaultLayout: 'HORIZONTAL_CAROUSEL',
    ctaUrl: '/products?section=trending',
    ctaText: 'View All',
  },
  {
    key: 'SPECIAL_PROMO',
    alternateKeys: ['SAVE2OWN', 'sec-special-promo'],
    defaultTitle: 'Unlock Save2Own Benefits',
    defaultSubtitle: 'Contribute in bits towards purchasing high-value items without any interest.',
    defaultLayout: 'BANNER',
    ctaUrl: '/save2own',
    ctaText: 'Start Saving',
  },
  {
    key: 'NEW_ARRIVALS',
    alternateKeys: ['sec-new-arrivals'],
    defaultTitle: 'New Arrivals',
    defaultSubtitle: 'Freshly added to the catalog',
    defaultLayout: 'PRODUCT_GRID',
    ctaUrl: '/products?section=new-arrivals',
    ctaText: 'View All',
  },
  {
    key: 'HOT_SALES',
    alternateKeys: ['sec-hot-sales'],
    defaultTitle: 'Hot Sales',
    defaultSubtitle: 'Most popular purchases this week',
    defaultLayout: 'HORIZONTAL_CAROUSEL',
    ctaUrl: '/products?section=hot-sales',
    ctaText: 'View All',
  },
  {
    key: 'FEATURED_PRODUCTS',
    alternateKeys: ['FEATURED', 'sec-featured'],
    defaultTitle: 'Featured Products',
    defaultSubtitle: 'Hand-picked essentials curated for you',
    defaultLayout: 'PRODUCT_GRID',
    ctaUrl: '/products?section=featured',
    ctaText: 'View All',
  },
  {
    key: 'ALL_PRODUCTS',
    alternateKeys: ['sec-all-products'],
    defaultTitle: 'All Products',
    defaultSubtitle: 'Browse the complete DOVI catalogue',
    defaultLayout: 'PRODUCT_GRID',
    ctaUrl: '/products',
    ctaText: 'View Marketplace',
  },
];

function buildSectionsMap(sections: HomepageSection[]): Record<string, HomepageSection> {
  const map: Record<string, HomepageSection> = {};
  for (const s of sections) {
    map[s.key] = s;
    if (s.id) map[s.id] = s;
  }
  return map;
}

function getSectionsSignature(sections: HomepageSection[]): string {
  return sections
    .map((s) => {
      const pSig = (s.products || [])
        .map((p) => `${p.id}:${p.price ?? p.base_price ?? ''}:${p.stock_quantity ?? ''}`)
        .join(',');
      return `${s.key}[${pSig}]`;
    })
    .join('|');
}

export default function HomePage() {
  // Mount with cached sections hydrated once lazily (never re-runs during re-renders)
  const [sectionsMap, setSectionsMap] = useState<Record<string, HomepageSection>>(() =>
    buildSectionsMap(getCachedHomepageSections())
  );
  const lastSectionsSigRef = useRef<string>('');
  if (!lastSectionsSigRef.current && Object.keys(sectionsMap).length > 0) {
    lastSectionsSigRef.current = getSectionsSignature(
      Array.from(new Set(Object.values(sectionsMap)))
    );
  }

  const [isLoading, setIsLoading] = useState<boolean>(() => Object.keys(sectionsMap).length === 0);
  const tabIdRef = useRef<string>(`home-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
  const sectionsListRef = useRef<HomepageSection[]>(Array.from(new Set(Object.values(sectionsMap))));
  sectionsListRef.current = Array.from(new Set(Object.values(sectionsMap)));

  useEffect(() => {
    let isMounted = true;
    let inFlightLoad: Promise<void> | null = null;

    const commitSectionsIfChanged = (sections: HomepageSection[]) => {
      const nextSig = getSectionsSignature(sections);
      if (nextSig === lastSectionsSigRef.current) return;
      lastSectionsSigRef.current = nextSig;
      setSectionsMap(buildSectionsMap(sections));
    };

    const applyRotationPayload = (payload: ActiveRotationsResponse | null, shouldBroadcast = false) => {
      if (!isMounted || !payload) return;
      const currentUnique = sectionsListRef.current;
      if (currentUnique.length === 0) return;
      const updated = applyActiveRotationsToSections(currentUnique, payload);
      if (updated !== currentUnique) {
        // Update ONLY changed sections; preserves scrollY and avoids full-page flicker
        lastSectionsSigRef.current = getSectionsSignature(updated);
        setSectionsMap(buildSectionsMap(updated));
        if (shouldBroadcast) {
          broadcastRotationSync(payload, tabIdRef.current);
        }
      }
    };

    const syncDueRotations = async (force = false) => {
      if (!isMounted) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const rotations = sectionsListRef.current.map((s) => s.rotation);
      if (!force && !hasDueTimerRotation(rotations)) return;
      const payload = await fetchActiveFeaturedRotations({ includeProducts: true });
      applyRotationPayload(payload, true);
    };

    const loadHomeData = async (forceRefresh = false) => {
      if (inFlightLoad && !forceRefresh) return inFlightLoad;
      inFlightLoad = (async () => {
        try {
          const data = await homepageApi.getData({ forceRefresh });
          if (isMounted && data && Array.isArray(data.sections)) {
            commitSectionsIfChanged(data.sections);
          }
        } catch (err) {
          console.error('Failed to load homepage data:', err);
        } finally {
          inFlightLoad = null;
          if (isMounted) {
            setIsLoading(false);
            if (typeof window !== 'undefined') {
              (window as any).__DOVI_HOMEPAGE_READY__ = true;
              window.dispatchEvent(new CustomEvent('dovi-homepage-ready'));
            }
          }
        }
      })();
      return inFlightLoad;
    };

    const syncFromCachedCatalogue = () => {
      if (!isMounted) return;
      const latest = getCachedHomepageSections(false);
      if (latest.length > 0) {
        commitSectionsIfChanged(latest);
        setIsLoading(false);
      }
    };

    const handleMerchandisingUpdated = () => {
      void loadHomeData(false);
    };

    const handleProductsUpdated = () => {
      void loadHomeData(true);
    };

    void loadHomeData(false);
    const unsubscribeAutoRefresh = subscribeToCatalogueAutoRefresh();
    const unsubscribeRotationBroadcast = subscribeToRotationBroadcast(
      tabIdRef.current,
      (payload) => applyRotationPayload(payload, false)
    );

    const handleResumeSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void syncDueRotations(false);
    };

    window.addEventListener('dovi-catalogue-synced', syncFromCachedCatalogue);
    window.addEventListener('dovi-merchandising-updated', handleMerchandisingUpdated);
    window.addEventListener('dovi-homepage-placements-updated', handleMerchandisingUpdated);
    window.addEventListener('dovi-products-updated', handleProductsUpdated);
    window.addEventListener('focus', handleResumeSync);
    window.addEventListener('online', handleResumeSync);
    document.addEventListener('visibilitychange', handleResumeSync);

    return () => {
      isMounted = false;
      unsubscribeAutoRefresh();
      unsubscribeRotationBroadcast();
      window.removeEventListener('dovi-catalogue-synced', syncFromCachedCatalogue);
      window.removeEventListener('dovi-merchandising-updated', handleMerchandisingUpdated);
      window.removeEventListener('dovi-homepage-placements-updated', handleMerchandisingUpdated);
      window.removeEventListener('dovi-products-updated', handleProductsUpdated);
      window.removeEventListener('focus', handleResumeSync);
      window.removeEventListener('online', handleResumeSync);
      document.removeEventListener('visibilitychange', handleResumeSync);
    };
  }, []);

  // Schedule one authoritative server-time-synced timer for the earliest due TIMER section
  // (never resets on rerender, never fires unnecessary polling, preserves scroll position).
  const rotationScheduleKey = Array.from(new Set(Object.values(sectionsMap)))
    .map((s) => `${s.key}:${s.rotation?.rotation_mode || ''}:${s.rotation?.rotation_cycle ?? 0}:${s.rotation?.next_rotation_at || ''}`)
    .join('|');

  useEffect(() => {
    const uniqueSections = Array.from(new Set(Object.values(sectionsMap)));
    const delayMs = computeNextRotationDelayMs(uniqueSections.map((s) => s.rotation));
    if (delayMs === null) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const payload = await fetchActiveFeaturedRotations({ includeProducts: true });
      if (cancelled || !payload) return;
      const currentUnique = sectionsListRef.current;
      const updated = applyActiveRotationsToSections(currentUnique, payload);
      if (updated !== currentUnique) {
        lastSectionsSigRef.current = getSectionsSignature(updated);
        setSectionsMap(buildSectionsMap(updated));
        broadcastRotationSync(payload, tabIdRef.current);
      }
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rotationScheduleKey]);

  const findSection = (slot: SectionSlotConfig): HomepageSection | null => {
    if (sectionsMap[slot.key]) return sectionsMap[slot.key];
    if (slot.alternateKeys) {
      for (const k of slot.alternateKeys) {
        if (sectionsMap[k]) return sectionsMap[k];
      }
    }
    return null;
  };

  const renderSectionContent = (slot: SectionSlotConfig, section: HomepageSection | null) => {
    const products: ProductSummary[] = section?.products || [];
    const layout = section?.configuration?.layout || slot.defaultLayout;

    // Loading State
    if (isLoading && products.length === 0 && layout !== 'BANNER') {
      return (
        <div style={{ marginTop: '12px' }}>
          {layout === 'HORIZONTAL_CAROUSEL' ? (
            <SectionSkeleton layout="HORIZONTAL_CAROUSEL" count={4} />
          ) : (
            <div className="marketplace-product-grid">
              {Array.from({ length: 4 }).map((_, idx) => (
                <ProductCardSkeleton key={idx} />
              ))}
            </div>
          )}
        </div>
      );
    }

    // Save2Own / Special Promo Banner
    if (layout === 'BANNER' || slot.key === 'SPECIAL_PROMO') {
      return (
        <div
          style={{
            ...bannerStyles,
            backgroundColor: section?.configuration?.background_color || 'rgba(255, 122, 0, 0.05)',
          }}
        >
          <div style={bannerContentStyles}>
            <h3 style={bannerTitleStyles}>{section?.title || slot.defaultTitle}</h3>
            <p style={bannerSubtitleStyles}>{section?.subtitle || slot.defaultSubtitle}</p>
            <Link to={section?.configuration?.cta_url || slot.ctaUrl} style={bannerCtaStyles}>
              {section?.configuration?.cta_text || slot.ctaText} →
            </Link>
          </div>
        </div>
      );
    }

    // Deals & Discounts Dedicated Component
    if (slot.key === 'DISCOUNTS' || slot.key === 'DEALS_AND_DISCOUNTS') {
      return (
        <DealsAndDiscountsSection
          products={products}
          title={section?.title || slot.defaultTitle}
          subtitle={section?.subtitle || slot.defaultSubtitle}
          viewAllUrl={section?.configuration?.cta_url || slot.ctaUrl}
        />
      );
    }

    // Trending Now Dedicated Carousel
    if (slot.key === 'TRENDING_NOW') {
      return <TrendingNowCarousel products={products} />;
    }

    // Horizontal Carousel Layout
    if (layout === 'HORIZONTAL_CAROUSEL') {
      if (products.length === 0) {
        return (
          <div style={emptySectionStyles}>
            <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
              No items currently listed in this collection. Check back soon!
            </p>
          </div>
        );
      }
      return (
        <div
          className="homepage-carousel-container"
          style={{
            display: 'flex',
            gap: '16px',
            overflowX: 'auto',
            paddingBottom: '16px',
            paddingTop: '4px',
            scrollSnapType: 'x proximity',
            touchAction: 'pan-x pan-y',
            WebkitOverflowScrolling: 'touch',
            scrollbarWidth: 'thin',
          }}
        >
          {products.map((p) => (
            <div key={p.id} style={{ flex: '0 0 230px', minWidth: '220px', scrollSnapAlign: 'start' }}>
              <ProductCard product={p} />
            </div>
          ))}
        </div>
      );
    }

    // Product Grid Layout (Default)
    if (products.length === 0) {
      return (
        <div style={emptySectionStyles}>
          <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
            No items currently listed in this collection. Check back soon!
          </p>
        </div>
      );
    }

    return (
      <ProgressiveProductGrid
        products={products}
        resetKey={slot.key}
      />
    );
  };

  return (
    <div style={pageStyles}>
      {/* SECTION 1: Hero Banner */}
      <div className="container" style={topBannerWrapperStyles}>
        <HeroBannerCarousel />
      </div>

      {/* STRICT HOMEPAGE SECTION SLOTS (Sections 2 through 8 in immutable order) */}
      <div className="container" style={sectionsListStyles}>
        {ORDERED_SECTION_SLOTS.map((slot, index) => {
          const section = findSection(slot);
          const hasProducts = Boolean(section?.products && section.products.length > 0);
          const isBanner = slot.defaultLayout === 'BANNER';

          // Gracefully omit empty product collections so no blank space or empty boxes appear
          if (!isBanner && !hasProducts && !isLoading) {
            return null;
          }
                    const isCustomSpecial = slot.key === 'DISCOUNTS' || slot.key === 'DEALS_AND_DISCOUNTS' || slot.key === 'TRENDING_NOW';
          const title = section?.title || slot.defaultTitle;
          const subtitle = section?.subtitle || slot.defaultSubtitle;
          const ctaUrl = section?.configuration?.cta_url || slot.ctaUrl;
          const ctaText = section?.configuration?.cta_text || slot.ctaText;

          return (
            <section
              key={slot.key}
              data-section-order={index + 2}
              data-section-key={slot.key}
              style={sectionWrapperStyles}
            >
              {/* Section Header (rendered for standard product grid / carousel sections) */}
              {!isBanner && !isCustomSpecial && (
                <div style={sectionHeaderStyles}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    <h2 style={sectionTitleStyles}>{title}</h2>
                    {subtitle && <p style={sectionSubtitleStyles}>{subtitle}</p>}
                  </div>
                  <Link to={ctaUrl} style={seeAllStyles}>
                    {ctaText} &gt;
                  </Link>
                </div>
              )}

              {/* Section Content */}
              {renderSectionContent(slot, section)}
            </section>
          );
        })}
      </div>
    </div>
  );
}

// ----------------------------------------------------------
// Styling Tokens
// ----------------------------------------------------------
const pageStyles: React.CSSProperties = {
  backgroundColor: 'var(--color-bg)',
  paddingTop: 'var(--space-4)',
  paddingBottom: 'var(--space-12)',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-8)',
};

const topBannerWrapperStyles: React.CSSProperties = {
  width: '100%',
};

const sectionsListStyles: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-8)',
  width: '100%',
  minWidth: 0,
};

const sectionWrapperStyles: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-4)',
  width: '100%',
  minWidth: 0,
};

const sectionHeaderStyles: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: '4px',
};

const sectionTitleStyles: React.CSSProperties = {
  fontSize: 'var(--text-xl)',
  fontWeight: 'var(--font-bold)',
  color: 'var(--color-text)',
  margin: 0,
  lineHeight: 'var(--leading-tight)',
};

const sectionSubtitleStyles: React.CSSProperties = {
  fontSize: 'var(--text-sm)',
  color: 'var(--color-text-muted)',
  margin: '4px 0 0 0',
  lineHeight: 'var(--leading-normal)',
};

const seeAllStyles: React.CSSProperties = {
  fontSize: 'var(--text-sm)',
  fontWeight: 'var(--font-semibold)',
  color: 'var(--color-primary)',
  textDecoration: 'none',
  whiteSpace: 'nowrap',
};

const bannerStyles: React.CSSProperties = {
  display: 'flex',
  borderRadius: '12px',
  padding: '24px',
  border: '1px solid var(--color-border)',
  position: 'relative',
  overflow: 'hidden',
};

const bannerContentStyles: React.CSSProperties = {
  flex: 1,
  zIndex: 2,
};

const bannerTitleStyles: React.CSSProperties = {
  fontSize: 'clamp(1.1rem, 2.5vw, 1.375rem)',
  fontWeight: 'var(--font-bold)',
  color: 'var(--color-text)',
  margin: 0,
  lineHeight: 'var(--leading-tight)',
};

const bannerSubtitleStyles: React.CSSProperties = {
  fontSize: 'var(--text-sm)',
  color: 'var(--color-text-muted)',
  marginTop: '8px',
  lineHeight: 'var(--leading-normal)',
};

const bannerCtaStyles: React.CSSProperties = {
  display: 'inline-block',
  marginTop: '16px',
  backgroundColor: 'var(--color-primary)',
  color: '#ffffff',
  padding: '8px 18px',
  borderRadius: '6px',
  textDecoration: 'none',
  fontWeight: 'var(--font-bold)',
  fontSize: 'var(--text-xs)',
};

const emptySectionStyles: React.CSSProperties = {
  padding: '24px',
  backgroundColor: '#f8fafc',
  borderRadius: '8px',
  border: '1px dashed #cbd5e1',
  textAlign: 'center',
};
