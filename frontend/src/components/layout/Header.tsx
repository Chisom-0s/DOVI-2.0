import { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useCart } from '@/contexts/CartContext';
import SearchBar from '@/components/home/SearchBar';
import { GetAppButton } from '@/components/common/GetAppButton';
import { notificationsApi } from '@/api/notifications';
import type { Notification } from '@/types';
import {
  HOME_CATEGORIES as MARKETPLACE_CATEGORIES,
  getActiveStorefrontCategories,
  type CategoryItem,
} from '@/utils/categories';
import { syncCategoriesFromServer } from '@/services/categoryService';

export default function Header() {
  const { user, isAuthenticated, logout } = useAuth();
  const { itemCount } = useCart();
  const navigate = useNavigate();
  const location = useLocation();

  const [activeCategories, setActiveCategories] = useState<CategoryItem[]>(() => {
    const list = getActiveStorefrontCategories();
    return list.length > 0 ? list : MARKETPLACE_CATEGORIES;
  });

  useEffect(() => {
    const refresh = () => {
      const list = getActiveStorefrontCategories();
      if (list.length > 0) setActiveCategories(list);
    };
    void syncCategoriesFromServer().then(refresh);
    window.addEventListener('dovi-categories-updated', refresh);
    return () => window.removeEventListener('dovi-categories-updated', refresh);
  }, []);

  // Route classification
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const isHomeRoute = path === '/';
  const isMarketplaceNavActive =
    path === '/products' ||
    path.startsWith('/products/') ||
    path.startsWith('/categories/') ||
    path === '/search' ||
    path === '/deals' ||
    path.startsWith('/promotions/') ||
    path.startsWith('/campaigns/');
  const isSave2OwnRoute = path.startsWith('/save2own');

  // Show Searchbar and Categories ONLY on the Home page and Marketplace browsing pages
  const isHomeOrMarketplace =
    path === '/' ||
    path === '/products' ||
    path === '/search' ||
    path === '/deals' ||
    path.startsWith('/categories/');
  const shouldHideSearchAndCategories = !isHomeOrMarketplace;

  const currentCategory =
    new URLSearchParams(location.search).get('category') ||
    (location.pathname.startsWith('/categories/') ? location.pathname.replace('/categories/', '') : '');

  // Notification & Account Menu States
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const notifDropdownRef = useRef<HTMLDivElement>(null);
  const accountDropdownRef = useRef<HTMLDivElement>(null);
  const categoryScrollRef = useRef<HTMLDivElement>(null);

  // Close menus on navigation
  useEffect(() => {
    setIsNotifOpen(false);
    setIsAccountOpen(false);
  }, [location.pathname, location.search]);

  const handleLogout = async () => {
    setIsAccountOpen(false);
    try {
      await logout();
      navigate('/login');
    } catch (err) {
      console.error('Logout failed:', err);
    }
  };

  const fetchUnread = useCallback(async () => {
    try {
      const data = await notificationsApi.getUnreadCount();
      setUnreadCount(data.count ?? data.unread_count ?? 0);
    } catch {
      // silent
    }
  }, []);

  const fetchList = useCallback(async () => {
    try {
      const data = await notificationsApi.list(1);
      setNotifications(data.results.slice(0, 5));
    } catch {
      // silent
    }
  }, []);

  // Poll for notifications unread count every 60s when logged in
  useEffect(() => {
    if (!isAuthenticated) {
      setUnreadCount(0);
      setNotifications([]);
      return;
    }
    fetchUnread();
    fetchList();

    const handleNotificationsUpdated = () => {
      fetchUnread();
      fetchList();
    };
    window.addEventListener('dovi-notifications-updated', handleNotificationsUpdated);

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchUnread();
      fetchList();
    }, 60000);

    return () => {
      clearInterval(interval);
      window.removeEventListener('dovi-notifications-updated', handleNotificationsUpdated);
    };
  }, [isAuthenticated, fetchUnread, fetchList]);

  // Click outside / Escape to close dropdowns
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (notifDropdownRef.current && !notifDropdownRef.current.contains(target)) {
        setIsNotifOpen(false);
      }
      if (accountDropdownRef.current && !accountDropdownRef.current.contains(target)) {
        setIsAccountOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsNotifOpen(false);
        setIsAccountOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleMarkAllRead = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await notificationsApi.markAllRead();
      setUnreadCount(0);
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch (err) {
      console.error('Failed to mark all read:', err);
    }
  };

  const handleNotificationClick = async (notif: Notification) => {
    setIsNotifOpen(false);
    if (!notif.is_read) {
      try {
        await notificationsApi.markRead(notif.id);
        fetchUnread();
      } catch {
        // silent
      }
    }
    navigate('/dashboard/notifications');
  };

  const scrollCategories = (direction: 'left' | 'right') => {
    const el = categoryScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: direction === 'left' ? -240 : 240, behavior: 'smooth' });
  };

  const isVendor =
    user?.role === 'VENDOR' ||
    user?.profile?.vendor_status === 'APPROVED' ||
    user?.profile?.vendor_status === 'PENDING';

  const isProductDetailRoute = /^\/products\/[^/]+$/.test(path);
  const isCartRoute = path === '/cart';
  const hideBrandOnly = isProductDetailRoute || isCartRoute;
  const hideBrandAndAuth = isHomeOrMarketplace;
  const hideHeaderBrand = hideBrandAndAuth || hideBrandOnly;
  const isCompactTopGuest = hideBrandAndAuth && !isAuthenticated;

  return (
    <header className="site-header">
      <div
        className={`container site-header__container ${isCompactTopGuest ? 'site-header__container--home-guest' : ''} ${hideBrandOnly ? 'site-header__container--no-brand' : ''}`}
      >
        {/* Brand Logo (hidden on Home, Marketplace, Product Detail, and Cart routes) + Desktop Primary Nav Links (Row 1, Col 1) */}
        <div className="site-header__brand">
          {!hideHeaderBrand && (
            <Link to="/" className="site-header__logo" aria-label="Dovi Home">
              <img src="/logo.jpg" alt="Dovi" className="site-header__logo-img" />
              <span className="site-header__logo-text">Dovi</span>
            </Link>
          )}

          <nav aria-label="Primary Navigation" style={navLinksStyles} className="hide-mobile">
            <Link
              to="/"
              aria-current={isHomeRoute ? 'page' : undefined}
              className={`header-nav-link ${isHomeRoute ? 'header-nav-link--active' : ''}`}
            >
              Home
            </Link>
            <Link
              to="/products"
              aria-current={isMarketplaceNavActive ? 'page' : undefined}
              className={`header-nav-link ${isMarketplaceNavActive ? 'header-nav-link--active' : ''}`}
            >
              Marketplace
            </Link>
            <Link
              to="/save2own"
              aria-current={isSave2OwnRoute ? 'page' : undefined}
              className={`header-nav-link ${isSave2OwnRoute ? 'header-nav-link--active' : ''}`}
            >
              Save2Own
            </Link>
          </nav>
        </div>

        {/* Header Actions (Row 1, Col 2 on mobile, Col 3 on desktop) */}
        <div className="site-header__actions">
          {/* Desktop Cart Button (mobile uses fixed BottomNav Cart) */}
          <Link
            to="/cart"
            className="hide-mobile"
            aria-label={`Shopping Cart${itemCount > 0 ? `, ${itemCount} items` : ''}`}
            style={{
              ...desktopActionLinkStyles,
              color: path.startsWith('/cart') ? 'var(--color-primary)' : 'var(--color-text)',
              backgroundColor: path.startsWith('/cart') ? 'rgba(255, 122, 0, 0.1)' : 'transparent',
            }}
          >
            <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="9" cy="21" r="1" />
                <circle cx="20" cy="21" r="1" />
                <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
              </svg>
              {itemCount > 0 && (
                <span style={cartCountBadgeStyles}>{itemCount > 99 ? '99+' : itemCount}</span>
              )}
            </span>
            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>Cart</span>
          </Link>

          {/* Notification Bell Dropdown Wrapper */}
          {isAuthenticated && (
            <div ref={notifDropdownRef} style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => {
                  setIsAccountOpen(false);
                  setIsNotifOpen((prev) => !prev);
                }}
                style={bellBtnStyles}
                title="Notifications"
                aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
                aria-expanded={isNotifOpen}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                  <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
                {unreadCount > 0 && (
                  <span style={badgeStyles}>{unreadCount > 9 ? '9+' : unreadCount}</span>
                )}
              </button>

              {isNotifOpen && (
                <div style={dropdownStyles}>
                  <div style={dropdownHeaderStyles}>
                    <strong style={{ fontSize: 'var(--text-sm)' }}>Notifications</strong>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      {unreadCount > 0 && (
                        <button type="button" onClick={handleMarkAllRead} style={headerActionBtnStyles} className="dovi-notif-header-btn">
                          Mark all read
                        </button>
                      )}
                      <Link
                        to="/dashboard/notifications"
                        onClick={() => setIsNotifOpen(false)}
                        style={headerActionLinkStyles}
                        className="dovi-notif-header-btn"
                      >
                        View all
                      </Link>
                    </div>
                  </div>

                  <div style={dropdownListStyles}>
                    {notifications.length === 0 ? (
                      <p style={emptyNotifStyles}>No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => handleNotificationClick(n)}
                          style={{
                            ...dropdownItemStyles,
                            backgroundColor: n.is_read ? 'transparent' : 'rgba(255, 122, 0, 0.03)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span
                              style={{
                                fontWeight: n.is_read ? 'var(--font-medium)' : 'var(--font-bold)',
                                color: 'var(--color-text)',
                              }}
                            >
                              {n.title}
                            </span>
                            {!n.is_read && <span style={unreadDotStyles} />}
                          </div>
                          <p style={dropdownItemBodyStyles}>{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Authenticated User Account Menu */}
          {isAuthenticated ? (
            <div ref={accountDropdownRef} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '8px' }}>
              {isVendor && (
                <Link
                  to="/vendor/dashboard"
                  style={merchantHubPillStyles}
                  className="hide-mobile"
                >
                  <span>🏪</span>
                  <span>Merchant Hub</span>
                </Link>
              )}

              <button
                type="button"
                onClick={() => {
                  setIsNotifOpen(false);
                  setIsAccountOpen((prev) => !prev);
                }}
                style={accountTriggerStyles}
                aria-expanded={isAccountOpen}
                aria-label="Account menu"
              >
                {user?.avatar_url ? (
                  <img src={user.avatar_url} alt="Profile" style={avatarStyles} />
                ) : (
                  <div style={avatarFallbackStyles}>
                    {user?.first_name?.[0]?.toUpperCase() ?? (isVendor ? 'M' : 'U')}
                  </div>
                )}
                <span style={userNameStyles} className="hide-mobile">
                  {user?.first_name || 'Account'}
                </span>
                <svg className="hide-mobile" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.6 }}>
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {isAccountOpen && (
                <div style={accountDropdownStyles} role="menu">
                  <div style={accountDropdownHeaderStyles}>
                    <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--color-text)' }}>
                      {[user?.first_name, user?.last_name].filter(Boolean).join(' ') || 'Dovi Member'}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', wordBreak: 'break-all' }}>
                      {user?.email}
                    </div>
                  </div>
                  <Link to="/dashboard" onClick={() => setIsAccountOpen(false)} style={accountMenuLinkStyles} role="menuitem">
                    Dashboard Overview
                  </Link>
                  <Link to="/dashboard/orders" onClick={() => setIsAccountOpen(false)} style={accountMenuLinkStyles} role="menuitem">
                    My Orders
                  </Link>
                  <Link to="/save2own/goals" onClick={() => setIsAccountOpen(false)} style={accountMenuLinkStyles} role="menuitem">
                    My Save2Own Goals
                  </Link>
                  <Link to="/cart" onClick={() => setIsAccountOpen(false)} style={accountMenuLinkStyles} role="menuitem">
                    Shopping Cart{itemCount > 0 ? ` (${itemCount})` : ''}
                  </Link>
                  <Link to="/dashboard/addresses" onClick={() => setIsAccountOpen(false)} style={accountMenuLinkStyles} role="menuitem">
                    Saved Addresses
                  </Link>
                  <Link to="/dashboard/settings" onClick={() => setIsAccountOpen(false)} style={accountMenuLinkStyles} role="menuitem">
                    Account Settings
                  </Link>
                  {isVendor && (
                    <Link to="/vendor/dashboard" onClick={() => setIsAccountOpen(false)} style={{ ...accountMenuLinkStyles, color: 'var(--color-primary)', fontWeight: 700 }} role="menuitem">
                      Merchant Hub
                    </Link>
                  )}
                  <GetAppButton
                    variant="compact"
                    fullWidth
                    onActionComplete={() => setIsAccountOpen(false)}
                    style={{ margin: '6px 0 2px 0' }}
                  />
                  <div style={{ borderTop: '1px solid var(--color-border)', marginTop: '4px', paddingTop: '4px' }}>
                    <button type="button" onClick={handleLogout} style={accountLogoutBtnStyles} role="menuitem">
                      Log Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : !hideBrandAndAuth ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Link to="/login" style={signInBtnStyles}>
                Sign In
              </Link>
              <Link to="/register" className="hide-mobile" style={signUpBtnStyles}>
                Sign Up
              </Link>
            </div>
          ) : null}
        </div>

        {/* Search Bar — ONLY on Home & Marketplace */}
        {!shouldHideSearchAndCategories && (
          <div className="site-header__search-container">
            <SearchBar />
          </div>
        )}

        {/* Stable Swipeable Category Pills Row — ONLY on Home & Marketplace */}
        {!shouldHideSearchAndCategories && (
          <div className="site-header__categories-container">
            <button
              type="button"
              className="category-scroll-btn"
              onClick={() => scrollCategories('left')}
              aria-label="Scroll categories left"
            >
              &#8249;
            </button>

            <div ref={categoryScrollRef} className="dovi-category-slider-wrapper">
              <div className="dovi-category-track">
                <div className="dovi-category-group">
                  <Link
                    to="/products"
                    className={`header-category-link page-link ${path === '/products' && !currentCategory ? 'active-category' : ''}`}
                  >
                    All Products
                  </Link>
                  <Link
                    to="/deals"
                    className={`header-category-link page-link ${path === '/deals' ? 'active-category' : ''}`}
                  >
                    Deals
                  </Link>
                  <Link
                    to="/save2own"
                    className="header-category-link page-link hide-desktop"
                  >
                    Save2Own
                  </Link>
                  {activeCategories.map((cat) => (
                    <Link
                      key={cat.slug}
                      to={`/products?category=${cat.slug}`}
                      className={`header-category-link ${currentCategory === cat.slug ? 'active-category' : ''}`}
                    >
                      <span>{cat.icon}</span> {cat.name}
                    </Link>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="button"
              className="category-scroll-btn"
              onClick={() => scrollCategories('right')}
              aria-label="Scroll categories right"
            >
              &#8250;
            </button>
          </div>
        )}
      </div>
    </header>
  );
}

// ----------------------------------------------------------
// Functional Styling Tokens for Header
// ----------------------------------------------------------
const navLinksStyles: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
};

const desktopActionLinkStyles: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '7px',
  padding: '7px 12px',
  borderRadius: 'var(--radius-full)',
  textDecoration: 'none',
  transition: 'background-color 180ms ease, color 180ms ease',
};

const cartCountBadgeStyles: React.CSSProperties = {
  position: 'absolute',
  top: '-6px',
  right: '-8px',
  backgroundColor: 'var(--color-primary)',
  color: '#ffffff',
  fontSize: '9px',
  fontWeight: 700,
  minWidth: '16px',
  height: '16px',
  borderRadius: '9999px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '0 4px',
  lineHeight: 1,
};

const merchantHubPillStyles: React.CSSProperties = {
  padding: '5px 12px',
  fontSize: '12px',
  fontWeight: 700,
  borderRadius: 'var(--radius-full, 9999px)',
  backgroundColor: 'rgba(255, 122, 0, 0.12)',
  color: 'var(--color-primary, #ff7a00)',
  border: '1px solid var(--color-primary, #ff7a00)',
  textDecoration: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  whiteSpace: 'nowrap',
};

const accountTriggerStyles: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '7px',
  background: 'transparent',
  border: '1px solid transparent',
  borderRadius: 'var(--radius-full)',
  padding: '3px 8px 3px 3px',
  cursor: 'pointer',
  color: 'var(--color-text)',
};

const avatarStyles: React.CSSProperties = {
  width: '32px',
  height: '32px',
  borderRadius: '50%',
  objectFit: 'cover',
};

const avatarFallbackStyles: React.CSSProperties = {
  width: '32px',
  height: '32px',
  borderRadius: '50%',
  backgroundColor: 'var(--color-primary)',
  color: 'white',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 'var(--text-sm)',
  fontWeight: 'var(--font-semibold)',
};

const userNameStyles: React.CSSProperties = {
  fontSize: 'var(--text-sm)',
  fontWeight: 'var(--font-semibold)',
  maxWidth: '100px',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const accountDropdownStyles: React.CSSProperties = {
  position: 'absolute',
  top: 'calc(100% + 8px)',
  right: 0,
  width: '220px',
  backgroundColor: '#ffffff',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.12)',
  padding: '8px',
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  zIndex: 1000,
};

const accountDropdownHeaderStyles: React.CSSProperties = {
  padding: '6px 10px 8px 10px',
  borderBottom: '1px solid var(--color-border)',
  marginBottom: '4px',
};

const accountMenuLinkStyles: React.CSSProperties = {
  display: 'block',
  padding: '8px 10px',
  fontSize: '13px',
  fontWeight: 500,
  color: 'var(--color-text)',
  textDecoration: 'none',
  borderRadius: 'var(--radius-md)',
};

const accountLogoutBtnStyles: React.CSSProperties = {
  width: '100%',
  textAlign: 'left',
  padding: '8px 10px',
  fontSize: '13px',
  fontWeight: 600,
  color: 'var(--color-danger, #dc2626)',
  background: 'transparent',
  border: 'none',
  cursor: 'pointer',
  borderRadius: 'var(--radius-md)',
};

const signInBtnStyles: React.CSSProperties = {
  fontSize: '13px',
  fontWeight: 600,
  color: 'var(--color-text)',
  textDecoration: 'none',
  padding: '6px 12px',
  borderRadius: 'var(--radius-full)',
  border: '1px solid var(--color-border)',
  whiteSpace: 'nowrap',
};

const signUpBtnStyles: React.CSSProperties = {
  fontSize: '13px',
  fontWeight: 700,
  color: '#ffffff',
  backgroundColor: 'var(--color-primary)',
  textDecoration: 'none',
  padding: '7px 14px',
  borderRadius: 'var(--radius-full)',
  whiteSpace: 'nowrap',
};

const bellBtnStyles: React.CSSProperties = {
  background: 'transparent',
  border: 'none',
  color: 'var(--color-text)',
  cursor: 'pointer',
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '4px',
};

const badgeStyles: React.CSSProperties = {
  position: 'absolute',
  top: '-2px',
  right: '-2px',
  backgroundColor: 'var(--color-primary)',
  color: '#ffffff',
  fontSize: '8px',
  fontWeight: 'var(--font-bold)',
  width: '14px',
  height: '14px',
  borderRadius: '50%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxShadow: 'var(--shadow-sm)',
};

const dropdownStyles: React.CSSProperties = {
  position: 'absolute',
  top: '100%',
  right: 0,
  marginTop: '8px',
  width: '280px',
  maxWidth: 'calc(100vw - 32px)',
  backgroundColor: '#ffffff',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
  boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
  padding: 'var(--space-3)',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-2)',
  zIndex: 1000,
};

const dropdownHeaderStyles: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  borderBottom: '1px solid var(--color-border)',
  paddingBottom: '8px',
};

const headerActionBtnStyles: React.CSSProperties = {
  background: 'transparent',
  border: 'none',
  color: 'var(--color-primary)',
  fontSize: '11px',
  fontWeight: 'var(--font-bold)',
  cursor: 'pointer',
  textDecoration: 'underline',
};

const headerActionLinkStyles: React.CSSProperties = {
  color: 'var(--color-text-muted)',
  fontSize: '11px',
  fontWeight: 'var(--font-semibold)',
  textDecoration: 'none',
};

const dropdownListStyles: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  maxHeight: '260px',
  overflowY: 'auto',
};

const dropdownItemStyles: React.CSSProperties = {
  padding: 'var(--space-2) var(--space-1)',
  borderBottom: '1px solid var(--color-border)',
  cursor: 'pointer',
  transition: 'background-color var(--transition-fast)',
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
};

const dropdownItemBodyStyles: React.CSSProperties = {
  margin: 0,
  fontSize: 'var(--text-xs)',
  color: 'var(--color-text-muted)',
  lineHeight: 1.4,
};

const unreadDotStyles: React.CSSProperties = {
  width: '5px',
  height: '5px',
  borderRadius: '50%',
  backgroundColor: 'var(--color-primary)',
};

const emptyNotifStyles: React.CSSProperties = {
  margin: 0,
  padding: 'var(--space-4) 0',
  textAlign: 'center',
  fontSize: 'var(--text-xs)',
  color: 'var(--color-text-muted)',
};
