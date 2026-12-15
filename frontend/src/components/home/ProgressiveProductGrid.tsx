import { useEffect, useRef, useState } from 'react';
import type { ProductSummary } from '@/types';
import ProductCard from '@/components/product/ProductCard';

export const DEFAULT_PROGRESSIVE_BATCH_SIZE = 24;

interface ProgressiveProductGridProps {
  products: ProductSummary[];
  /**
   * Optional key that resets the progressive render window ONLY when active
   * filters/search/sort change — never on background catalogue updates so the
   * customer's scroll position stays completely stable.
   */
  resetKey?: string;
  initialBatchSize?: number;
  batchSize?: number;
  className?: string;
}

/**
 * Seamlessly renders large product catalogues in progressive DOM batches as the
 * customer scrolls, using an IntersectionObserver with a 1200px lookahead margin.
 *
 * - Keeps initial mobile/desktop mount lightweight (no 150+ card main-thread stall).
 * - Never hides or omits products and never shows pagination or Load More buttons.
 * - Renders 100% of products immediately in SSR/non-browser environments or when
 *   the product count is already within a single batch.
 */
export default function ProgressiveProductGrid({
  products,
  resetKey = '',
  initialBatchSize = DEFAULT_PROGRESSIVE_BATCH_SIZE,
  batchSize = DEFAULT_PROGRESSIVE_BATCH_SIZE,
  className = 'marketplace-product-grid',
}: ProgressiveProductGridProps) {
  const supportsObserver =
    typeof window !== 'undefined' && typeof IntersectionObserver !== 'undefined';

  const [visibleCount, setVisibleCount] = useState<number>(() =>
    supportsObserver ? Math.min(products.length, initialBatchSize) : products.length
  );

  const prevResetKeyRef = useRef<string>(resetKey);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Only reset the window when explicit filter/search criteria change (not on live data syncs)
  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      setVisibleCount(
        supportsObserver ? Math.min(products.length, initialBatchSize) : products.length
      );
    }
  }, [resetKey, products.length, initialBatchSize, supportsObserver]);

  // If products arrive after initial empty mount (or list shrinks), keep visibleCount valid
  useEffect(() => {
    if (!supportsObserver) {
      setVisibleCount(products.length);
      return;
    }
    setVisibleCount((prev) => {
      if (products.length === 0) return 0;
      if (prev === 0) return Math.min(products.length, initialBatchSize);
      return Math.min(Math.max(prev, Math.min(products.length, initialBatchSize)), products.length);
    });
  }, [products.length, initialBatchSize, supportsObserver]);

  const hasMoreToRender = supportsObserver && visibleCount < products.length;

  useEffect(() => {
    if (!hasMoreToRender || !sentinelRef.current) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + batchSize, products.length));
        }
      },
      { rootMargin: '1200px 0px' }
    );

    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [hasMoreToRender, batchSize, products.length, visibleCount]);

  const visibleProducts = hasMoreToRender ? products.slice(0, visibleCount) : products;

  return (
    <>
      <div className={className}>
        {visibleProducts.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </div>
      {hasMoreToRender && (
        <div
          ref={sentinelRef}
          aria-hidden="true"
          style={{ width: '100%', height: '1px', pointerEvents: 'none' }}
        />
      )}
    </>
  );
}
