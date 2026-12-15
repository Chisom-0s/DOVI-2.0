import { Link } from 'react-router-dom';
import type { CSSProperties } from 'react';
import { GetAppButton } from '@/components/common/GetAppButton';

export default function MarketplaceFooter() {
  return (
    <footer style={footerWrapperStyles}>
      <div className="container" style={footerContainerStyles}>
        <div style={brandColStyles}>
          <Link to="/" style={brandLinkStyles}>
            <img src="/logo.jpg" alt="Dovi" style={brandLogoStyles} />
            <span style={brandTitleStyles}>Dovi</span>
          </Link>
          <p style={taglineStyles}>
            Shop Smart. Feel Good. Verified products, Save2Own zero-interest installments, and direct nationwide delivery.
          </p>
          <GetAppButton
            variant="compact"
            style={{ marginTop: '4px', alignSelf: 'flex-start' }}
          />
        </div>

        <div style={linksGridStyles}>
          <div style={colStyles}>
            <h4 style={colHeadingStyles}>Shop</h4>
            <Link to="/" style={footerLinkStyles}>Home</Link>
            <Link to="/products" style={footerLinkStyles}>Marketplace</Link>
            <Link to="/deals" style={footerLinkStyles}>Deals &amp; Discounts</Link>
            <Link to="/save2own" style={footerLinkStyles}>Save2Own</Link>
          </div>

          <div style={colStyles}>
            <h4 style={colHeadingStyles}>Account</h4>
            <Link to="/cart" style={footerLinkStyles}>Shopping Cart</Link>
            <Link to="/dashboard/orders" style={footerLinkStyles}>My Orders</Link>
            <Link to="/save2own/goals" style={footerLinkStyles}>Save2Own Goals</Link>
            <Link to="/dashboard" style={footerLinkStyles}>Dashboard</Link>
          </div>

          <div style={colStyles}>
            <h4 style={colHeadingStyles}>Help &amp; Policies</h4>
            <Link to="/about" style={footerLinkStyles}>About Us</Link>
            <Link to="/faq" style={footerLinkStyles}>FAQ</Link>
            <Link to="/contact" style={footerLinkStyles}>Contact Us</Link>
            <Link to="/shipping" style={footerLinkStyles}>Shipping Policy</Link>
            <Link to="/returns" style={footerLinkStyles}>Returns &amp; Refunds</Link>
            <Link to="/terms" style={footerLinkStyles}>Terms</Link>
            <Link to="/privacy" style={footerLinkStyles}>Privacy</Link>
          </div>
        </div>
      </div>

      <div className="container" style={copyrightStyles}>
        <span>&copy; {new Date().getFullYear()} Dovi Technologies · Powered by DOVIGRADE VENTURES LTD.</span>
      </div>
    </footer>
  );
}

const footerWrapperStyles: CSSProperties = {
  backgroundColor: '#f8fafc',
  borderTop: '1px solid var(--color-border)',
  marginTop: 'auto',
  paddingTop: '32px',
  paddingBottom: '24px',
};

const footerContainerStyles: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  gap: '28px',
};

const brandColStyles: CSSProperties = {
  maxWidth: '280px',
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
};

const brandLinkStyles: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
  textDecoration: 'none',
};

const brandLogoStyles: CSSProperties = {
  width: '30px',
  height: '30px',
  borderRadius: '8px',
  objectFit: 'cover',
};

const brandTitleStyles: CSSProperties = {
  fontSize: '17px',
  fontWeight: 800,
  color: 'var(--color-text)',
};

const taglineStyles: CSSProperties = {
  margin: 0,
  fontSize: '12.5px',
  color: 'var(--color-text-muted)',
  lineHeight: 1.5,
};

const linksGridStyles: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '32px',
};

const colStyles: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '7px',
  minWidth: '120px',
};

const colHeadingStyles: CSSProperties = {
  margin: '0 0 4px 0',
  fontSize: '12.5px',
  fontWeight: 700,
  color: 'var(--color-text)',
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
};

const footerLinkStyles: CSSProperties = {
  fontSize: '13px',
  color: 'var(--color-text-muted)',
  textDecoration: 'none',
};

const copyrightStyles: CSSProperties = {
  marginTop: '24px',
  paddingTop: '16px',
  borderTop: '1px solid var(--color-border)',
  fontSize: '12px',
  color: 'var(--color-text-muted)',
};
