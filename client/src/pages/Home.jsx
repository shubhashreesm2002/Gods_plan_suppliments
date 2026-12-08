import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import HeroSlider from '../components/HeroSlider.jsx';
import ProductCard, { SectionHead } from '../components/ProductCard.jsx';
import Icon, { Stars } from '../components/Icon.jsx';
import { useCatalog } from '../state.jsx';
import { api, listings } from '../lib.js';

const HERO_ORDER = ['p-gnc-pro-gainer', 'p-c9-mass-gainer', 'p-outlast-iso'];
const BESTSELLERS = ['gnc-3kg', 'c9-1kg', 'out-5lb', 'gnc-1kg'];
const FEATURED = ['out-2lb', 'c9-3kg', 'c9-500g', 'gnc-3kg'];

const MARQUEE = ['FREE SHIPPING OVER ₹999', '100% AUTHENTIC — DIRECT FROM BRANDS', 'COD AVAILABLE', 'EXTRA 10% OFF ON FIRST ORDER — CODE GODSPLAN10', 'LAB-TESTED PRODUCTS', 'EASY 7-DAY RETURNS'];

function endOfMonth() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
}

function Countdown() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ms = Math.max(0, endOfMonth() - now);
  const parts = [
    [Math.floor(ms / 864e5), 'DAYS'],
    [Math.floor(ms / 36e5) % 24, 'HRS'],
    [Math.floor(ms / 6e4) % 60, 'MIN'],
    [Math.floor(ms / 1e3) % 60, 'SEC'],
  ];
  return (
    <div className="countdown" aria-label="Time left in this month's deals">
      {parts.map(([v, l]) => <div key={l}><b>{String(v).padStart(2, '0')}</b><span>{l}</span></div>)}
    </div>
  );
}

function Newsletter() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState({ busy: false, msg: '', error: '' });
  return (
    <section className="newsletter">
      <div className="container newsletter__inner">
        <div>
          <h2>JOIN THE PLAN — GET 10% OFF</h2>
          <p>New drops, restock alerts and member-only deals. No spam, ever.</p>
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setState({ busy: true, msg: '', error: '' });
            try {
              const r = await api('/newsletter', { method: 'POST', body: { email } });
              setState({ busy: false, msg: r.message, error: '' });
              setEmail('');
            } catch (err) { setState({ busy: false, msg: '', error: err.message }); }
          }}
          style={{ flexWrap: 'wrap' }}
        >
          <input type="email" required placeholder="Enter your email address" aria-label="Email address" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="btn btn--dark" disabled={state.busy}>{state.busy ? 'Joining…' : 'Subscribe'}</button>
          {(state.msg || state.error) && <div className="msg" role="status">{state.msg || state.error}</div>}
        </form>
      </div>
    </section>
  );
}

export default function Home() {
  const { products, loading, error, reload } = useCatalog();
  const [tab, setTab] = useState('all');
  const byId = (id) => products.find((p) => p.id === id);
  const hero = HERO_ORDER.map(byId).filter(Boolean);
  const heroProducts = hero.length === 3 ? hero : products.slice(0, 3);
  const all = useMemo(() => listings(products), [products]);
  const pick = (ids) => ids.map((id) => all.find((l) => l.variant.id === id)).filter(Boolean);
  const best = pick(BESTSELLERS);
  const bestShown = tab === 'all' ? best : all.filter((l) => l.product.category === tab).slice(0, 4);
  const featured = pick(FEATURED);
  const img = (id) => byId(id)?.thumb || byId(id)?.image;

  useEffect(() => { document.title = 'Gods Plan Supplement — Authentic Sports Nutrition'; }, []);

  return (
    <>
      <HeroSlider products={heroProducts} />
      {error && <div className="container" style={{ paddingTop: 24 }}><p className="form-error" role="alert">{error}</p><button className="btn btn--outline" onClick={reload}>Retry catalog</button></div>}

      <div className="marquee" aria-label="Store offers">
        <div className="marquee__track">
          {[...MARQUEE, ...MARQUEE].map((m, i) => <span key={i} aria-hidden={i >= MARQUEE.length}>{m}<span>✦</span></span>)}
        </div>
      </div>

      {/* Monthly deals */}
      <section className="section" style={{ paddingBottom: 40 }}>
        <div className="container">
          <div className="deals">
            <div className="deals__art" aria-hidden="true">
              <span className="wm">DEALS</span>
              <span />
              {img('p-outlast-iso') && <img src={img('p-outlast-iso')} alt="" style={{ left: '6%', top: '20%', height: '72%', transform: 'rotate(4deg)' }} />}
              {img('p-c9-mass-gainer') && <img src={img('p-c9-mass-gainer')} alt="" style={{ left: '58%', top: '25%', height: '68%', transform: 'rotate(-6deg)' }} />}
              {img('p-gnc-pro-gainer') && <img src={img('p-gnc-pro-gainer')} alt="" style={{ left: '30%', top: '11%', height: '84%', zIndex: 2 }} />}
            </div>
            <div className="deals__copy">
              <strong style={{ fontSize: 12, letterSpacing: '0.2em' }}>LIMITED TIME · UP TO 40% OFF</strong>
              <h2>MONTHLY<br />DEALS</h2>
              <p>Stack your gains for less. Premium gainers and isolates from GNC, C9 &amp; Outlast Labz — authentic and lab-tested.</p>
              <Countdown />
              <Link to="/shop?sort=discount" className="btn btn--dark" style={{ justifySelf: 'start' }}>Shop deals</Link>
            </div>
          </div>
        </div>
      </section>

      {/* Shop by goal */}
      <section className="section" style={{ paddingTop: 56 }}>
        <div className="container">
          <SectionHead eyebrow="Categories" title="SHOP BY GOAL"><Link className="link-gold" to="/shop">View all categories →</Link></SectionHead>
          <div className="cat-grid">
            <Link to="/shop?category=protein" className="tile tile--tall" style={{ '--from': '#3a2a0a', '--to': '#121212', '--ts': '72px' }}>
              <span className="tile__wm">PROTEINS</span>
              <div className="tile__copy"><small>Whey · Isolate · Casein</small><h3>PROTEINS</h3><span className="btn btn--gold btn--sm">Shop now</span></div>
              {img('p-outlast-iso') && <img className="tile__img" src={byId('p-outlast-iso').image} alt="" style={{ right: '8%', bottom: '6%', height: '74%' }} />}
            </Link>
            <div className="cat-grid__right">
              <Link to="/shop?category=gainers" className="tile" style={{ '--from': '#5c0e12', '--to': '#121212' }}>
                <span className="tile__wm">GAIN</span>
                <div className="tile__copy"><small>Bulk · Strength · Size</small><h3>{'MASS\nGAINERS'}</h3><span className="btn btn--gold btn--sm">Shop now</span></div>
                {img('p-c9-mass-gainer') && <img className="tile__img" src={img('p-c9-mass-gainer')} alt="" style={{ right: '24%', bottom: '10%', height: '80%', rotate: '-6deg' }} />}
                {img('p-gnc-pro-gainer') && <img className="tile__img" src={img('p-gnc-pro-gainer')} alt="" style={{ right: '5%', bottom: '8%', height: '86%', rotate: '4deg' }} />}
              </Link>
              <div className="cat-grid__row">
                <Link to="/shop?category=pre-workout" className="tile" style={{ '--from': '#2a2a2a', '--to': '#0c0c0c', '--ts': '40px', '--wm': '160px' }}>
                  <span className="tile__wm">PUMP</span>
                  <div className="tile__copy"><small>Focus · Pump</small><h3>{'ENERGY &\nPRE-WORKOUT'}</h3><span className="btn btn--gold btn--sm">Shop now</span></div>
                  <Icon name="zap" size={96} stroke={1} className="tile__icon" />
                </Link>
                <Link to="/shop?category=recovery" className="tile" style={{ '--from': '#2a2a2a', '--to': '#0c0c0c', '--ts': '40px', '--wm': '160px' }}>
                  <span className="tile__wm">HEAL</span>
                  <div className="tile__copy"><small>BCAA · Glutamine</small><h3>{'REPAIR &\nRECOVERY'}</h3><span className="btn btn--gold btn--sm">Shop now</span></div>
                  <Icon name="refresh" size={96} stroke={1} className="tile__icon" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Trust bar */}
      <section className="trust" aria-label="Why shop with us">
        <div className="container trust__inner">
          {[['truck', 'Free Shipping', 'On orders over ₹999'], ['shield', '100% Authentic', 'Sourced direct from brands'], ['refresh', 'Easy Returns', '7-day no-hassle returns'], ['headset', 'Expert Support', 'Talk to a nutrition coach']].map(([i, t, s]) => (
            <div className="trust__item" key={t}><span className="trust__ring"><Icon name={i} /></span><div><b>{t}</b><span>{s}</span></div></div>
          ))}
        </div>
      </section>

      {/* Bestsellers */}
      <section className="section">
        <div className="container">
          <SectionHead eyebrow="Bestsellers" title="SHOP GODS PLAN SUPPLEMENTS">
            <div className="tabs" role="tablist">
              {[['all', 'ALL'], ['protein', 'PROTEIN'], ['gainers', 'GAINERS'], ['pre-workout', 'PRE-WORKOUT']].map(([k, l]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'is-active' : ''}`} onClick={() => setTab(k)}>{l}</button>
              ))}
            </div>
          </SectionHead>
          {loading ? (
            <div className="product-grid">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 470 }} />)}</div>
          ) : bestShown.length ? (
            <div className="product-grid">{bestShown.map((l) => <ProductCard key={l.key} product={l.product} variant={l.variant} />)}</div>
          ) : (
            <div className="panel empty"><h2>NEW DROPS LANDING SOON</h2><p className="muted">We’re stocking authentic pre-workouts. Join the plan below to hear first.</p></div>
          )}
        </div>
      </section>

      {/* Brand banner */}
      <section className="banner" aria-label="Our promise">
        <span className="banner__word" aria-hidden="true">GODS PLAN</span>
        <div className="banner__products" aria-hidden="true">
          {['p-c9-mass-gainer', 'p-gnc-pro-gainer', 'p-outlast-iso'].map((id) => img(id) && <img key={id} src={byId(id).image} alt="" />)}
        </div>
        <p className="banner__copy">BUILT BY FAITH.<br />FUELED BY GOLD.</p>
        <div className="banner__aside">
          <p>Every tub we ship is sealed, batch-verified and stored in climate-controlled warehouses.</p>
          <Link to="/info/authenticity" className="btn btn--outline-gold">Our promise</Link>
        </div>
      </section>

      {/* Featured */}
      <section className="section">
        <div className="container">
          <SectionHead eyebrow="Handpicked" title="FEATURED PRODUCTS"><Link className="link-gold" to="/shop">View all products →</Link></SectionHead>
          <div className="product-grid">
            {featured.map((l, i) => <ProductCard key={l.key} product={l.product} variant={l.variant} badge={['HOT', null, 'TRIAL', null][i] ?? undefined} />)}
          </div>
        </div>
      </section>

      {/* Reviews */}
      <section className="section" style={{ paddingTop: 24 }}>
        <div className="container">
          <SectionHead eyebrow="Reviews" title="REAL GAINS. REAL PEOPLE." />
          <div className="reviews">
            {[
              ['Put on 6 kg in 10 weeks with the GNC Pro gainer. Sealed, genuine and delivered in two days.', 'Arjun K.', 'Bengaluru', 'GNC Pro Weight Gainer'],
              ['Best price I found for C9. The chocolate flavour mixes clean — no clumps. Will reorder.', 'Sneha R.', 'Mumbai', 'C9 Muscle Mass Gainer'],
              ['Iso-Natural sits light and the batch code verified on the brand site. Gods Plan is my go-to now.', 'Rahul M.', 'Hyderabad', 'Outlast Iso-Natural Whey'],
            ].map(([q, n, c, p]) => (
              <figure className="review" key={n} style={{ margin: 0 }}>
                <Stars value={5} size={16} />
                <q>{q}</q>
                <figcaption className="author"><span className="avatar">{n[0]}</span><div><b>{n} · {c}</b><span>Verified buyer — {p}</span></div></figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      <Newsletter />
    </>
  );
}
