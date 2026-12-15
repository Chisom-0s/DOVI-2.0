import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { productsApi } from '@/api/products';
import { formatPrice } from '@/utils/currency';
import { getProductImageUrl, getProductFallbackImage } from '@/utils/image';
import type { ProductSummary } from '@/types';

const MIN_QUERY_LENGTH = 2;
const MAX_SUGGESTIONS = 6;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Scores how well a product matches what the user is typing.
 * Lower is better; -1 means no match.
 *  0 = product name starts with the query
 *  1 = a word in the name starts with the query ("jea" -> "Denim Jeans")
 *  2 = name contains the query anywhere
 *  3 = category / brand contains the query
 *  4 = only the description contains the query
 */
function scoreProduct(product: ProductSummary, rawQuery: string): number {
  const q = rawQuery.toLowerCase().trim();
  const name = (product.name || '').toLowerCase();
  if (name.startsWith(q)) return 0;
  if (name.split(/[\s\-_/,.()]+/).some(word => word.startsWith(q))) return 1;
  if (name.includes(q)) return 2;
  const category = String(product.category_name || (product.category as any)?.name || '').toLowerCase();
  const brand = String(product.brand || '').toLowerCase();
  if (category.includes(q) || brand.includes(q)) return 3;
  if (String(product.description || '').toLowerCase().includes(q)) return 4;
  return -1;
}

function rankSuggestions(products: ProductSummary[], query: string): ProductSummary[] {
  const scored = products
    .map(p => ({ p, s: scoreProduct(p, query) }))
    .filter(x => x.s >= 0);
  // Prefer genuine name/category matches. Only fall back to description-only matches
  // when nothing better exists, so "sho" doesn't surface unrelated items.
  const strong = scored.filter(x => x.s <= 3);
  const pool = strong.length > 0 ? strong : scored;
  const seen = new Set<string>();
  return pool
    .sort((a, b) => a.s - b.s || a.p.name.length - b.p.name.length)
    .map(x => x.p)
    .filter(p => {
      const key = p.name.trim().toLowerCase();
      if (seen.has(key)) return false; // collapse duplicate listings of the same product name
      seen.add(key);
      return true;
    })
    .slice(0, MAX_SUGGESTIONS);
}

function HighlightedName({ name, query }: { name: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{name}</>;
  const parts = name.split(new RegExp(`(${escapeRegExp(q)})`, 'ig'));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <strong key={i} style={{ color: 'var(--color-primary)' }}>{part}</strong>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

export default function SearchBar() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlQ = searchParams.get('q') || searchParams.get('search') || '';
  const [query, setQuery] = useState(urlQ);

  useEffect(() => {
    if (urlQ) {
      setQuery(urlQ);
    }
  }, [urlQ]);
  const [suggestions, setSuggestions] = useState<ProductSummary[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const trimmedQuery = query.trim();

  // Debounced autocomplete suggestion fetch (live as the user types)
  useEffect(() => {
    if (trimmedQuery.length < MIN_QUERY_LENGTH) {
      setSuggestions([]);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    const delayDebounce = setTimeout(async () => {
      try {
        // Fetch a wider candidate set, then rank by name relevance on the client
        const response = await productsApi.search(trimmedQuery, { page_size: 40 });
        if (cancelled) return; // ignore stale responses from earlier keystrokes
        setSuggestions(response.results);
        setActiveIndex(-1);
      } catch (err) {
        if (!cancelled) console.error('Autocomplete fetch failed:', err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(delayDebounce);
    };
  }, [trimmedQuery]);

  const rankedSuggestions = useMemo(
    () => (trimmedQuery.length >= MIN_QUERY_LENGTH ? rankSuggestions(suggestions, trimmedQuery) : []),
    [suggestions, trimmedQuery]
  );

  // Close suggestions when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setShowDropdown(false);
    navigate(`/products?q=${encodeURIComponent(query.trim())}`);
  };

  const handleSuggestionClick = (productId: string) => {
    setShowDropdown(false);
    setQuery('');
    navigate(`/products/${productId}`);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setShowDropdown(false);
      return;
    }
    if (!showDropdown || rankedSuggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(i => (i + 1) % rankedSuggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(i => (i <= 0 ? rankedSuggestions.length - 1 : i - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      handleSuggestionClick(rankedSuggestions[activeIndex].id);
    }
  };

  return (
    <div ref={containerRef} style={searchWrapperStyles}>
      <form onSubmit={handleSubmit} style={formStyles}>
        <div style={iconContainerStyles}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </div>
        <input
          type="text"
          placeholder="Search products, books, gadgets..."
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            setShowDropdown(true);
          }}
          onFocus={() => setShowDropdown(true)}
          onKeyDown={handleKeyDown}
          autoComplete="off"
          style={inputStyles}
        />
      </form>

      {/* Autocomplete Dropdown */}
      {showDropdown && trimmedQuery.length >= MIN_QUERY_LENGTH && (
        <div style={dropdownStyles}>
          {rankedSuggestions.length === 0 && isLoading ? (
            <div style={statusTextStyles}>Searching...</div>
          ) : rankedSuggestions.length > 0 ? (
            <ul style={listStyles}>
              {rankedSuggestions.map((product, index) => (
                <li
                  key={product.id}
                  onClick={() => handleSuggestionClick(product.id)}
                  onMouseEnter={() => setActiveIndex(index)}
                  style={{
                    ...itemStyles,
                    backgroundColor: index === activeIndex ? 'var(--color-bg-subtle)' : 'transparent',
                  }}
                >
                  <img
                    src={getProductImageUrl(product)}
                    alt={product.name}
                    style={thumbStyles}
                    onError={e => {
                      (e.target as HTMLImageElement).src = getProductFallbackImage(product);
                    }}
                  />
                  <div style={infoStyles}>
                    <span style={nameStyles}>
                      <HighlightedName name={product.name} query={trimmedQuery} />
                    </span>
                    <span style={priceStyles}>
                      {formatPrice(product)}
                    </span>
                  </div>
                </li>
              ))}
              <li
                onClick={handleSubmit}
                style={{ ...itemStyles, borderTop: '1px solid var(--color-border)', justifyContent: 'center', color: 'var(--color-primary)' }}
              >
                See all results for &quot;{trimmedQuery}&quot;
              </li>
            </ul>
          ) : (
            <div style={statusTextStyles}>No products found</div>
          )}
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------
// Styling Tokens
// ----------------------------------------------------------
const searchWrapperStyles: React.CSSProperties = {
  position: 'relative',
  width: '100%',
};

const formStyles: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  position: 'relative',
  width: '100%',
};

const inputStyles: React.CSSProperties = {
  width: '100%',
  padding: '10px 16px 10px 42px',
  border: 'none',
  borderRadius: 'var(--radius-full)',
  fontSize: 'var(--text-sm)',
  outline: 'none',
  backgroundColor: '#f2f2f2',
  color: 'var(--color-text)',
  transition: 'background-color var(--transition-fast)',
};

const iconContainerStyles: React.CSSProperties = {
  position: 'absolute',
  left: '14px',
  color: 'var(--color-text-muted)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  pointerEvents: 'none',
  zIndex: 2,
};

const dropdownStyles: React.CSSProperties = {
  position: 'absolute',
  top: 'calc(100% + 4px)',
  left: 0,
  right: 0,
  backgroundColor: 'var(--color-bg)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
  zIndex: 200,
  overflow: 'hidden',
};

const statusTextStyles: React.CSSProperties = {
  padding: 'var(--space-4)',
  fontSize: 'var(--text-sm)',
  color: 'var(--color-text-muted)',
  textAlign: 'center',
};

const listStyles: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
};

const itemStyles: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-3)',
  padding: 'var(--space-3) var(--space-4)',
  cursor: 'pointer',
  transition: 'background-color var(--transition-fast)',
};

const thumbStyles: React.CSSProperties = {
  width: '36px',
  height: '36px',
  borderRadius: 'var(--radius-sm)',
  objectFit: 'cover',
  backgroundColor: 'var(--color-bg-subtle)',
};

const infoStyles: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
};

const nameStyles: React.CSSProperties = {
  fontSize: 'var(--text-sm)',
  fontWeight: 'var(--font-medium)',
  color: 'var(--color-text)',
};

const priceStyles: React.CSSProperties = {
  fontSize: 'var(--text-xs)',
  fontWeight: 'var(--font-semibold)',
  color: 'var(--color-primary)',
};
