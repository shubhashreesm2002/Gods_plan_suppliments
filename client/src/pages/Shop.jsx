import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ProductCard from '../components/ProductCard.jsx';
import Icon from '../components/Icon.jsx';
import { useCatalog } from '../state.jsx';
import { listings, pctOff } from '../lib.js';

const PRICES = [
  ['', 'Any price'],
  ['0-999', 'Under ₹1,000'],
  ['1000-2999', '₹1,000 – ₹2,999'],
  ['3000-4999', '₹3,000 – ₹4,999'],
  ['5000-100000', '₹5,000 & above'],
];
const SORTS = [
  ['featured', 'Featured'],
  ['price-asc', 'Price: low to high'],
  ['price-desc', 'Price: high to low'],
  ['discount', 'Biggest discount'],
  ['rating', 'Top rated'],
];

export default function Shop() {
  const { products, categories, loading, error, reload } = useCatalog();
  const [params, setParams] = useSearchParams();
  const [showFilters, setShowFilters] = useState(false);
  const category = params.get('category') || '';
  const brand = params.get('brand') || '';
  const price = params.get('price') || '';
  const sort = params.get('sort') || 'featured';
  const q = params.get('q') || '';
  const inStock = params.get('stock') === '1';

  const set = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };

  const cat = categories.find((c) => c.id === category);
  const brands = [...new Set(products.map((p) => p.brand))];

  const results = useMemo(() => {
    let list = listings(products);
    if (category) list = list.filter((l) => l.product.category === category);
    if (brand) list = list.filter((l) => l.product.brand === brand);
    if (q) {
      const n = q.toLowerCase();
      list = list.filter((l) => [l.product.name, l.product.brand, l.product.category, l.product.flavor, l.variant.label].join(' ').toLowerCase().includes(n));
    }
    if (price) {
      const [min, max] = price.split('-').map(Number);
      list = list.filter((l) => l.variant.price >= min && l.variant.price <= max);
    }
    if (inStock) list = list.filter((l) => l.variant.stock > 0);
    const by = {
      'price-asc': (a, b) => a.variant.price - b.variant.price,
      'price-desc': (a, b) => b.variant.price - a.variant.price,
      discount: (a, b) => pctOff(b.variant.price, b.variant.mrp) - pctOff(a.variant.price, a.variant.mrp),
      rating: (a, b) => b.product.rating - a.product.rating,
    }[sort];
    return by ? [...list].sort(by) : list;
  }, [products, category, brand, q, price, inStock, sort]);

  const title = q ? `RESULTS FOR “${q.toUpperCase()}”` : sort === 'discount' && !category ? 'OFFERS & DEALS' : (cat?.name || 'SHOP ALL').toUpperCase();
  useEffect(() => { document.title = `${title} — Gods Plan Supplement`; }, [title]);

  return (
    <>
      <div className="page-head">
        <div className="container">
          <nav className="crumbs" aria-label="Breadcrumb"><Link to="/">Home</Link>/<Link to="/shop">Shop</Link>{cat && <>/<span>{cat.name}</span></>}</nav>
          <h1>{title}</h1>
          {cat && <p className="muted" style={{ margin: '6px 0 0' }}>{cat.tagline}</p>}
        </div>
      </div>
      <div className="container shop">
        <aside className={`filters ${showFilters ? 'is-open' : ''}`} aria-label="Filters">
          <div>
            <h4>CATEGORY</h4>
            <div className="filter-list">
              <button className={`filter-opt ${!category ? 'is-active' : ''}`} onClick={() => set('category', '')}>All products <small>{listings(products).length}</small></button>
              {categories.map((c) => (
                <button key={c.id} className={`filter-opt ${category === c.id ? 'is-active' : ''}`} onClick={() => set('category', c.id)}>
                  {c.name} <small>{c.count ? listings(products.filter((p) => p.category === c.id)).length : 'Soon'}</small>
                </button>
              ))}
            </div>
          </div>
          <div>
            <h4>BRAND</h4>
            <div className="filter-list">
              <button className={`filter-opt ${!brand ? 'is-active' : ''}`} onClick={() => set('brand', '')}>All brands</button>
              {brands.map((b) => <button key={b} className={`filter-opt ${brand === b ? 'is-active' : ''}`} onClick={() => set('brand', b)}>{b}</button>)}
            </div>
          </div>
          <div>
            <h4>PRICE</h4>
            <div className="filter-list">
              {PRICES.map(([k, l]) => <button key={l} className={`filter-opt ${price === k ? 'is-active' : ''}`} onClick={() => set('price', k)}>{l}</button>)}
            </div>
          </div>
          <label className="filter-opt" style={{ cursor: 'pointer' }}>
            <span>In stock only</span>
            <input type="checkbox" checked={inStock} onChange={(e) => set('stock', e.target.checked ? '1' : '')} style={{ accentColor: 'var(--gold-500)' }} />
          </label>
        </aside>

        <div>
          <div className="shop__bar">
            <span className="muted" style={{ fontSize: 13 }}>{loading ? 'Loading…' : `${results.length} product${results.length === 1 ? '' : 's'}`}</span>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button className="btn btn--outline btn--sm filters-toggle" onClick={() => setShowFilters((s) => !s)}><Icon name="filter" size={14} /> Filters</button>
              <label className="sr-only" htmlFor="sort">Sort by</label>
              <select id="sort" className="select" value={sort} onChange={(e) => set('sort', e.target.value === 'featured' ? '' : e.target.value)}>
                {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
          </div>
          {(q || brand || price || inStock) && (
            <div className="tabs" style={{ marginBottom: 20 }}>
              {q && <button className="tab" onClick={() => set('q', '')}>“{q}” ✕</button>}
              {brand && <button className="tab" onClick={() => set('brand', '')}>{brand} ✕</button>}
              {price && <button className="tab" onClick={() => set('price', '')}>{PRICES.find((p) => p[0] === price)?.[1]} ✕</button>}
              {inStock && <button className="tab" onClick={() => set('stock', '')}>In stock ✕</button>}
            </div>
          )}
          {loading ? (
            <div className="product-grid product-grid--3">{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 470 }} />)}</div>
          ) : error ? (
            <div className="panel empty"><p className="form-error" role="alert">{error}</p><button className="btn btn--outline" onClick={reload}>Retry catalog</button></div>
          ) : results.length ? (
            <div className="product-grid product-grid--3">{results.map((l) => <ProductCard key={l.key} product={l.product} variant={l.variant} />)}</div>
          ) : cat && !cat.count ? (
            <div className="panel empty">
              <Icon name="zap" size={44} />
              <h2>{cat.name.toUpperCase()} — LANDING SOON</h2>
              <p className="muted" style={{ maxWidth: 440 }}>We only stock products sourced directly from the brand. {cat.name} is on its way — join the plan on the home page to be told first.</p>
              <Link to="/shop" className="btn btn--gold">Browse available products</Link>
            </div>
          ) : (
            <div className="panel empty">
              <h2>NO MATCHES</h2>
              <p className="muted">Try removing a filter or searching for something else.</p>
              <button className="btn btn--gold" onClick={() => setParams({})}>Clear all filters</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
