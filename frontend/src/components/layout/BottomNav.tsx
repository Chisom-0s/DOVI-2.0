import { Link, useLocation } from 'react-router-dom';
import { useCart } from '@/contexts/CartContext';

export default function BottomNav() {
  const location = useLocation();
  const { itemCount } = useCart();

  const path = location.pathname.replace(/\/+$/, '') || '/';
  const isHomeActive = path === '/';
  const isMarketActive =
    path === '/products' ||
    path.startsWith('/products/') ||
    path.startsWith('/categories/') ||
    path === '/search' ||
    path === '/deals' ||
    path.startsWith('/promotions/') ||
    path.startsWith('/campaigns/');
  const isSave2OwnActive = path.startsWith('/save2own');
  const isCartActive = path.startsWith('/cart') || path.startsWith('/checkout');
  const isAccountActive =
    path.startsWith('/dashboard') ||
    path.startsWith('/orders') ||
    path === '/login' ||
    path === '/register';

  return (
    <nav className="mobile-nav" aria-label="Mobile Navigation">
      <Link
        to="/"
        aria-current={isHomeActive ? 'page' : undefined}
        className={`mobile-nav__item ${isHomeActive ? 'mobile-nav__item--active' : ''}`}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
        <span>Home</span>
      </Link>

      <Link
        to="/products"
        aria-current={isMarketActive ? 'page' : undefined}
        className={`mobile-nav__item ${isMarketActive ? 'mobile-nav__item--active' : ''}`}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="7" height="9" rx="1" />
          <rect x="14" y="3" width="7" height="5" rx="1" />
          <rect x="14" y="12" width="7" height="9" rx="1" />
          <rect x="3" y="16" width="7" height="5" rx="1" />
        </svg>
        <span>Market</span>
      </Link>

      <Link
        to="/save2own"
        aria-label="Save2Own"
        aria-current={isSave2OwnActive ? 'page' : undefined}
        className={`mobile-nav__item mobile-nav__item--sell ${isSave2OwnActive ? 'mobile-nav__item--active' : ''}`}
      >
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', lineHeight: 1.1, color: 'white' }}>
          <span style={{ fontSize: '9px', fontWeight: 700, letterSpacing: '0.5px' }}>SAVE</span>
          <span style={{ fontSize: '18px', fontWeight: 900, marginTop: '-2px', marginBottom: '-2px' }}>2</span>
          <span style={{ fontSize: '9px', fontWeight: 700, letterSpacing: '0.5px' }}>OWN</span>
        </div>
      </Link>

      <Link
        to="/cart"
        aria-current={isCartActive ? 'page' : undefined}
        className={`mobile-nav__item ${isCartActive ? 'mobile-nav__item--active' : ''}`}
      >
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="9" cy="21" r="1" />
            <circle cx="20" cy="21" r="1" />
            <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
          </svg>
          {itemCount > 0 && (
            <span
              style={{
                position: 'absolute',
                top: '-6px',
                right: '-8px',
                backgroundColor: 'var(--color-primary, #ff7a00)',
                color: '#ffffff',
                fontSize: '10px',
                fontWeight: 700,
                minWidth: '16px',
                height: '16px',
                borderRadius: '9999px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0 3px',
                lineHeight: 1,
                pointerEvents: 'none',
                boxShadow: '0 1px 3px rgba(255, 122, 0, 0.4)',
              }}
            >
              {itemCount > 99 ? '99+' : itemCount}
            </span>
          )}
        </div>
        <span>Cart</span>
      </Link>

      <Link
        to="/dashboard"
        aria-current={isAccountActive ? 'page' : undefined}
        className={`mobile-nav__item ${isAccountActive ? 'mobile-nav__item--active' : ''}`}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
        <span>Account</span>
      </Link>
    </nav>
  );
}
