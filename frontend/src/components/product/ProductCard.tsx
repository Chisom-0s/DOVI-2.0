import React, { memo, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useCart } from '@/contexts/CartContext';
import { wishlistApi } from '@/api/wishlist';
import { notificationsApi } from '@/api/notifications';
import { formatPrice } from '@/utils/currency';
import { getProductImageUrl, getProductFallbackImage } from '@/utils/image';
import type { ProductSummary } from '@/types';
import { ItemImageLoader } from '@/components/common/ItemImageLoader';
import { isDiscountActiveNow } from '@/services/homepagePlacementService';
import { useSharedClock } from '@/utils/clock';
import { getDealsCountdownState } from '@/utils/dealsCountdown';

interface ProductCardCountdownProps {
  endTime: string;
  isActiveFlag?: boolean;
  onExpire?: () => void;
}

/**
 * Isolated 1-second timer leaf component so ticking seconds NEVER force
 * the parent ProductCard or ItemImageLoader to re-render while scrolling.
 */
const ProductCardCountdown = memo(function ProductCardCountdown({
  endTime,
  isActiveFlag = true,
  onExpire,
}: ProductCardCountdownProps) {
  const now = useSharedClock(true);
  const countdownState = getDealsCountdownState(endTime, now);

  useEffect(() => {
    if (countdownState.isExpired && onExpire) {
      onExpire();
    }
  }, [countdownState.isExpired, onExpire]);

  if (!countdownState.isExpired && isActiveFlag) {
    return (
      <div
        style={countdownPillStyles}
        aria-label={countdownState.formatted}
        title={countdownState.formatted}
      >
        {countdownState.units.map((unit, idx) => (
          <span key={unit.label} style={{ display: 'contents' }}>
            <span style={countdownUnitStyles}>
              <span style={countdownValueStyles}>{unit.value}</span>
              <span style={countdownLabelStyles}>{unit.label}</span>
            </span>
            {idx < countdownState.units.length - 1 && (
              <span style={countdownSeparatorStyles} aria-hidden="true">:</span>
            )}
          </span>
        ))}
      </div>
    );
  }

  if (countdownState.isExpired && isActiveFlag) {
    return (
      <div style={expiredPillStyles}>
        <span>Offer Ended</span>
      </div>
    );
  }

  return null;
});

interface ProductCardProps {
  key?: string;
  product: ProductSummary;
}

function ProductCardBase({ product }: ProductCardProps) {
  const [isWishlisted, setIsWishlisted] = useState(false);
  const [isWishlistLoading, setIsWishlistLoading] = useState(false);
  const [isCartLoading, setIsCartLoading] = useState(false);
  const [hasExpiredLocally, setHasExpiredLocally] = useState(false);

  const handleDiscountExpire = useCallback(() => {
    setHasExpiredLocally(true);
  }, []);

  const hasTimedDiscount = Boolean(product.discount_config?.end_time);

  const handleWishlistToggle = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    setIsWishlistLoading(true);
    try {
      if (isWishlisted) {
        await wishlistApi.remove(product.id);
        setIsWishlisted(false);
        toast.success('Removed from wishlist');
      } else {
        await wishlistApi.add(product.id);
        setIsWishlisted(true);
        toast.success('Added to wishlist');
        try {
          await notificationsApi.create(
            'Added to Wishlist',
            `${product.name} was added to your wishlist.`,
            'INFO'
          );
        } catch {}
      }
    } catch {
      setIsWishlisted(!isWishlisted);
      toast.success(isWishlisted ? 'Removed from wishlist' : 'Added to wishlist');
    } finally {
      setIsWishlistLoading(false);
    }
  };

  const { addToCart } = useCart();

  const handleAddToCart = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (product.stock_quantity !== undefined && product.stock_quantity <= 0) {
      toast.error('Item is out of stock');
      return;
    }

    setIsCartLoading(true);
    try {
      await addToCart(product, 1);
      toast.success(`Added ${product.name} to cart!`);
    } catch {
      toast.error('Could not add to cart. Please try again.');
    } finally {
      setIsCartLoading(false);
    }
  };

  // Discount validation (only re-evaluates on expiration flip, never every second)
  const isDiscountValid = !hasExpiredLocally && (
    product.discount_config
      ? isDiscountActiveNow(product.discount_config)
      : Boolean(product.is_discount || (product.discount_percentage && product.discount_percentage > 0))
  );

  // Price calculations
  const effectiveSellingPrice = isDiscountValid
    ? (product.discount_config?.discount_price || product.price || product.base_price)
    : (product.original_price || product.base_price || product.price);

  const effectiveOriginalPrice = isDiscountValid
    ? (product.original_price || product.discount_config?.original_price || product.base_price)
    : null;

  const formattedPrice = formatPrice(effectiveSellingPrice);
  const cardImage = getProductImageUrl(product);
  const fallbackImage = getProductFallbackImage(product);

  const discountPct = product.discount_percentage || (
    effectiveOriginalPrice && Number(effectiveOriginalPrice) > Number(effectiveSellingPrice)
      ? Math.round(((Number(effectiveOriginalPrice) - Number(effectiveSellingPrice)) / Number(effectiveOriginalPrice)) * 100)
      : null
  );

  const isOutOfStock = product.stock_quantity !== undefined && product.stock_quantity <= 0;

  return (
    <Link
      to={`/products/${product.id}`}
      state={{ product }}
      style={cardStyles}
      className="dovi-product-card"
    >
      {/* Product Image Container */}
      <div style={imgContainerStyles}>
        <ItemImageLoader
          src={cardImage}
          fallbackSrc={fallbackImage}
          alt={product.name}
          objectFit="cover"
          loading="lazy"
        />

        {/* Wishlist Button */}
        <button
          type="button"
          onClick={handleWishlistToggle}
          disabled={isWishlistLoading}
          style={wishlistBtnStyles}
          aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill={isWishlisted ? '#ef4444' : 'none'}
            stroke={isWishlisted ? '#ef4444' : '#64748b'}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
          </svg>
        </button>

        {/* Status Badges */}
        {isOutOfStock ? (
          <div style={stockBadgeStyles}>Out of Stock</div>
        ) : isDiscountValid ? (
          <div style={dealBadgeStyles}>
            DEAL {discountPct ? `-${discountPct}%` : ''}
          </div>
        ) : product.is_hot_sale ? (
          <div style={hotBadgeStyles}>🔥 Hot</div>
        ) : product.is_new_arrival ? (
          <div style={newBadgeStyles}>✨ New</div>
        ) : null}
      </div>

      {/* Product Content Details */}
      <div style={detailsStyles}>
        {/* Vendor/Brand Tag */}
        <span style={vendorStyles}>
          {product.brand || product.vendor_name || 'Dovi Direct'}
        </span>

        {/* Title */}
        <h3 style={titleStyles} title={product.name}>
          {product.name}
        </h3>

        {/* Deals & Discounts Live 4-Unit Countdown Timer (isolated leaf component to prevent card re-renders) */}
        {hasTimedDiscount && product.discount_config?.end_time && (
          <ProductCardCountdown
            endTime={product.discount_config.end_time}
            isActiveFlag={product.discount_config.is_active !== false}
            onExpire={handleDiscountExpire}
          />
        )}

        {/* Price & Add to Cart Action Row */}
        <div style={footerStyles}>
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <span style={priceStyles}>{formattedPrice}</span>
            {isDiscountValid && effectiveOriginalPrice && Number(effectiveOriginalPrice) > Number(effectiveSellingPrice) && (
              <span style={originalPriceStyles}>
                {formatPrice(effectiveOriginalPrice)}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleAddToCart}
            disabled={isCartLoading || isOutOfStock}
            style={isOutOfStock ? disabledCartBtnStyles : cartBtnStyles}
            aria-label="Add to cart"
            title={isOutOfStock ? 'Out of stock' : 'Add to cart'}
          >
            {isCartLoading ? (
              <span style={{ fontSize: '10px' }}>⏳</span>
            ) : (
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </Link>
  );
}

const ProductCard = memo(ProductCardBase, (prev, next) => {
  const a = prev.product;
  const b = next.product;
  if (a === b) return true;
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.price === b.price &&
    a.base_price === b.base_price &&
    a.original_price === b.original_price &&
    a.primary_image_url === b.primary_image_url &&
    a.image_url === b.image_url &&
    a.stock_quantity === b.stock_quantity &&
    a.status === b.status &&
    a.discount_percentage === b.discount_percentage &&
    a.is_discount === b.is_discount &&
    a.is_hot_sale === b.is_hot_sale &&
    a.is_new_arrival === b.is_new_arrival &&
    a.discount_config?.end_time === b.discount_config?.end_time &&
    a.discount_config?.discount_price === b.discount_config?.discount_price
  );
});

export default ProductCard;

// ----------------------------------------------------------
// Streamlined, Responsive Styling Tokens (Compact Heights)
// ----------------------------------------------------------
const cardStyles: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  backgroundColor: '#ffffff',
  border: '1px solid #e5e7eb',
  borderRadius: '10px',
  overflow: 'hidden',
  textDecoration: 'none',
  color: '#1f2937',
  transition: 'transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease',
  position: 'relative',
  height: '100%',
  width: '100%',
  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
};

const imgContainerStyles: React.CSSProperties = {
  position: 'relative',
  width: '100%',
  aspectRatio: '1 / 1',
  backgroundColor: '#f8fafc',
  overflow: 'hidden',
};

const wishlistBtnStyles: React.CSSProperties = {
  position: 'absolute',
  top: '6px',
  right: '6px',
  width: '28px',
  height: '28px',
  borderRadius: '50%',
  backgroundColor: 'rgba(255, 255, 255, 0.95)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxShadow: '0 1px 4px rgba(0,0,0,0.12)',
  color: '#64748b',
  border: 'none',
  cursor: 'pointer',
  transition: 'transform 0.15s ease',
  zIndex: 3,
  padding: 0,
};

const badgeBase: React.CSSProperties = {
  position: 'absolute',
  top: '6px',
  left: '6px',
  fontSize: '9.5px',
  fontWeight: 800,
  padding: '2px 6px',
  borderRadius: '4px',
  textTransform: 'uppercase',
  letterSpacing: '0.4px',
  boxShadow: '0 1px 3px rgba(0,0,0,0.15)',
  zIndex: 2,
  lineHeight: 1.2,
};

const dealBadgeStyles: React.CSSProperties = {
  ...badgeBase,
  backgroundColor: '#e11d48',
  color: '#ffffff',
};

const hotBadgeStyles: React.CSSProperties = {
  ...badgeBase,
  backgroundColor: '#ea580c',
  color: '#ffffff',
};

const newBadgeStyles: React.CSSProperties = {
  ...badgeBase,
  backgroundColor: '#2563eb',
  color: '#ffffff',
};

const stockBadgeStyles: React.CSSProperties = {
  ...badgeBase,
  backgroundColor: 'rgba(239, 68, 68, 0.95)',
  color: '#ffffff',
};

const detailsStyles: React.CSSProperties = {
  padding: '8px 10px 10px',
  display: 'flex',
  flexDirection: 'column',
  gap: '3px',
  flex: 1,
  backgroundColor: '#ffffff',
};

const vendorStyles: React.CSSProperties = {
  fontSize: '10px',
  textTransform: 'uppercase',
  color: '#94a3b8',
  fontWeight: 700,
  letterSpacing: '0.5px',
  lineHeight: 1.1,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const titleStyles: React.CSSProperties = {
  fontSize: '12px',
  fontWeight: 600,
  lineHeight: 1.25,
  color: '#1e293b',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  minHeight: '2.5em',
  margin: '1px 0',
};

const countdownPillStyles: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'nowrap',
  gap: '2px',
  color: '#c2410c',
  backgroundColor: '#fff7ed',
  border: '1px solid #fed7aa',
  padding: '3px 5px',
  borderRadius: '6px',
  width: '100%',
  boxSizing: 'border-box',
  marginTop: '2px',
  fontVariantNumeric: 'tabular-nums',
};

const countdownUnitStyles: React.CSSProperties = {
  display: 'inline-flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  flex: '1 1 0',
  minWidth: 0,
  lineHeight: 1.05,
};

const countdownValueStyles: React.CSSProperties = {
  fontSize: '10px',
  fontWeight: 800,
  color: '#dc2626',
  letterSpacing: '0.01em',
};

const countdownLabelStyles: React.CSSProperties = {
  fontSize: '6.5px',
  fontWeight: 700,
  color: '#9a3412',
  letterSpacing: '0.03em',
  marginTop: '1px',
};

const countdownSeparatorStyles: React.CSSProperties = {
  fontSize: '9px',
  fontWeight: 800,
  color: '#f97316',
  lineHeight: 1,
  flexShrink: 0,
  paddingBottom: '5px',
};

const expiredPillStyles: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  fontSize: '10px',
  fontWeight: 700,
  color: '#475569',
  backgroundColor: '#f1f5f9',
  border: '1px solid #cbd5e1',
  padding: '2px 6px',
  borderRadius: '4px',
  width: 'fit-content',
  lineHeight: 1.2,
  marginTop: '1px',
};

const footerStyles: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  marginTop: 'auto',
  paddingTop: '6px',
  gap: '6px',
};

const priceStyles: React.CSSProperties = {
  fontSize: '13.5px',
  fontWeight: 800,
  color: '#ff7a00',
  lineHeight: 1.1,
  whiteSpace: 'nowrap',
};

const originalPriceStyles: React.CSSProperties = {
  fontSize: '10.5px',
  color: '#94a3b8',
  textDecoration: 'line-through',
  lineHeight: 1.1,
  marginTop: '1px',
};

const cartBtnStyles: React.CSSProperties = {
  width: '30px',
  height: '30px',
  borderRadius: '6px',
  backgroundColor: '#ff7a00',
  color: '#ffffff',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  border: 'none',
  cursor: 'pointer',
  flexShrink: 0,
  transition: 'all 0.15s ease',
  boxShadow: '0 1px 4px rgba(255, 122, 0, 0.25)',
  padding: 0,
};

const disabledCartBtnStyles: React.CSSProperties = {
  ...cartBtnStyles,
  backgroundColor: '#f1f5f9',
  color: '#cbd5e1',
  cursor: 'not-allowed',
  boxShadow: 'none',
};
