import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, getToken, setToken } from './lib.js';
import Icon from './components/Icon.jsx';

const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};

// ---------- Toasts ----------
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const toast = useCallback((message, type = 'ok') => {
    const id = Math.random().toString(36).slice(2);
    setItems((x) => [...x.slice(-2), { id, message, type }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 3600);
  }, []);
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.type === 'error' ? 'error' : ''}`}>
            <Icon name={t.type === 'error' ? 'alert' : 'check'} size={18} />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- Catalogue ----------
const CatalogCtx = createContext(null);
export const useCatalog = () => useContext(CatalogCtx);
function CatalogProvider({ children }) {
  const [state, setState] = useState({ products: [], categories: [], loading: true, error: null });
  const load = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: null }));
    try {
      const [p, c] = await Promise.all([api('/products'), api('/categories')]);
      setState({ products: p.products, categories: c, loading: false, error: null });
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: e.message }));
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  return <CatalogCtx.Provider value={{ ...state, reload: load }}>{children}</CatalogCtx.Provider>;
}

// ---------- Auth ----------
const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);
function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(!getToken());
  useEffect(() => {
    if (!getToken()) return;
    api('/auth/me')
      .then((d) => setUser(d.user))
      .catch((error) => { if (error.status === 401) setToken(null); })
      .finally(() => setReady(true));
  }, []);
  const value = useMemo(() => ({
    user,
    ready,
    setUser,
    async login(email, password) {
      const d = await api('/auth/login', { method: 'POST', body: { email, password } });
      setToken(d.token); setUser(d.user); return d.user;
    },
    async register(form) {
      const d = await api('/auth/register', { method: 'POST', body: form });
      setToken(d.token); setUser(d.user); return d.user;
    },
    logout() { setToken(null); setUser(null); },
  }), [user, ready]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

// ---------- Wishlist ----------
const WishCtx = createContext(null);
export const useWishlist = () => useContext(WishCtx);
function WishlistProvider({ children }) {
  const { user } = useAuth();
  const toast = useToast();
  const [ids, setIds] = useState(() => read('gp_wishlist', []));
  const synced = useRef(null);
  useEffect(() => { localStorage.setItem('gp_wishlist', JSON.stringify(ids)); }, [ids]);
  // merge local + account wishlist on login, then keep the account in sync
  useEffect(() => {
    if (!user) { synced.current = null; return; }
    if (synced.current !== user.id) {
      synced.current = user.id;
      setIds((local) => [...new Set([...(user.wishlist || []), ...local])]);
    }
  }, [user]);
  useEffect(() => {
    if (user && synced.current === user.id) api('/me/wishlist', { method: 'PUT', body: { items: ids } }).catch(() => {});
  }, [ids, user]);
  const value = useMemo(() => ({
    ids,
    has: (id) => ids.includes(id),
    toggle(id, name) {
      setIds((x) => (x.includes(id) ? x.filter((i) => i !== id) : [...x, id]));
      toast(ids.includes(id) ? `Removed ${name || 'item'} from wishlist` : `Saved ${name || 'item'} to wishlist`);
    },
  }), [ids, toast]);
  return <WishCtx.Provider value={value}>{children}</WishCtx.Provider>;
}

// ---------- Cart ----------
const CartCtx = createContext(null);
export const useCart = () => useContext(CartCtx);
const EMPTY_QUOTE = { lines: [], errors: [], subtotal: 0, savings: 0, discount: 0, shipping: 0, total: 0, freeShippingMin: 999, coupon: null, couponError: null };
function CartProvider({ children }) {
  const toast = useToast();
  const [items, setItems] = useState(() => read('gp_cart', []));
  const [coupon, setCoupon] = useState(() => read('gp_coupon', ''));
  const [quote, setQuote] = useState(EMPTY_QUOTE);
  const [pricing, setPricing] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => { localStorage.setItem('gp_cart', JSON.stringify(items)); }, [items]);
  useEffect(() => { localStorage.setItem('gp_coupon', JSON.stringify(coupon)); }, [coupon]);

  // the server prices the cart (stock, coupons, shipping)
  useEffect(() => {
    if (!items.length) { setQuote(EMPTY_QUOTE); return; }
    let live = true;
    setPricing(true);
    const t = setTimeout(() => {
      api('/cart/quote', { method: 'POST', body: { items, coupon } })
        .then((q) => { if (live) setQuote(q); })
        .catch(() => {})
        .finally(() => live && setPricing(false));
    }, 120);
    return () => { live = false; clearTimeout(t); };
  }, [items, coupon]);

  const value = useMemo(() => {
    const count = items.reduce((s, i) => s + i.qty, 0);
    return {
      items, quote, pricing, count, coupon, open,
      setOpen,
      add(product, variant, qty = 1, { silent } = {}) {
        setItems((x) => {
          const found = x.find((i) => i.productId === product.id && i.variantId === variant.id);
          if (found) return x.map((i) => (i === found ? { ...i, qty: Math.min(10, i.qty + qty) } : i));
          return [...x, { productId: product.id, variantId: variant.id, qty }];
        });
        if (!silent) { toast(`Added ${product.name} (${variant.label}) to cart`); setOpen(true); }
      },
      setQty(productId, variantId, qty) {
        setItems((x) => (qty <= 0 ? x.filter((i) => !(i.productId === productId && i.variantId === variantId)) : x.map((i) => (i.productId === productId && i.variantId === variantId ? { ...i, qty: Math.min(10, qty) } : i))));
      },
      remove(productId, variantId) {
        setItems((x) => x.filter((i) => !(i.productId === productId && i.variantId === variantId)));
      },
      clear() { setItems([]); setCoupon(''); },
      applyCoupon: setCoupon,
    };
  }, [items, quote, pricing, coupon, open, toast]);
  return <CartCtx.Provider value={value}>{children}</CartCtx.Provider>;
}

export function Providers({ children }) {
  return (
    <ToastProvider>
      <CatalogProvider>
        <AuthProvider>
          <WishlistProvider>
            <CartProvider>{children}</CartProvider>
          </WishlistProvider>
        </AuthProvider>
      </CatalogProvider>
    </ToastProvider>
  );
}
