import { Outlet, useLocation } from 'react-router-dom';
import type { CSSProperties } from 'react';
import Header from './Header';
import BottomNav from './BottomNav';
import MarketplaceFooter from './MarketplaceFooter';

export default function MainLayout() {
  const location = useLocation();
  const hideFooter =
    location.pathname.startsWith('/checkout') ||
    location.pathname.startsWith('/dashboard') ||
    location.pathname.startsWith('/vendor');

  return (
    <div style={layoutWrapperStyles}>
      {/* Universal Header */}
      <Header />

      {/* Main Content Area */}
      <main style={mainContentStyles} className="main-content-area">
        <Outlet />
      </main>

      {!hideFooter && <MarketplaceFooter />}

      {/* Mobile Bottom Navigation Bar */}
      <BottomNav />
    </div>
  );
}

// ----------------------------------------------------------
// Styling Tokens
// ----------------------------------------------------------
const layoutWrapperStyles: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  minHeight: '100vh',
};

const mainContentStyles: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
};
