// API client + small helpers shared across the app.

const TOKEN_KEY = 'gp_token';
const ORDER_KEYS = 'gp_order_keys';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export function rememberOrderKey(orderId, key) {
  const all = JSON.parse(localStorage.getItem(ORDER_KEYS) || '{}');
  all[orderId] = key;
  localStorage.setItem(ORDER_KEYS, JSON.stringify(all));
}
export const orderKey = (orderId) => JSON.parse(localStorage.getItem(ORDER_KEYS) || '{}')[orderId];

export async function api(path, { method = 'GET', body, orderId } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const publicRead = method === 'GET' && /^\/(?:categories|store-config|products(?:\/[^/?]+)?)(?:\?.*)?$/.test(path);
  const token = publicRead ? null : getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const key = orderId && orderKey(orderId);
  if (key) headers['X-Order-Key'] = key;
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: publicRead ? AbortSignal.timeout(12000) : undefined,
    });
  } catch {
    throw Object.assign(new Error('Cannot reach the store right now. Check your connection and try again.'), { status: 0 });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) {
    const message = res.status >= 500 || data === null ? 'The store is temporarily unavailable. Please try again.' : data.error || 'Something went wrong.';
    throw Object.assign(new Error(message), { status: res.status, data });
  }
  return data;
}

export const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
export const pctOff = (price, mrp) => (mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0);

/** One card per product size, the way the Figma product grids are laid out. */
export function listings(products) {
  return products.flatMap((p) =>
    p.variants.map((v) => ({ key: `${p.id}:${v.id}`, product: p, variant: v })),
  );
}

export const STATUS_LABEL = {
  pending_payment: 'Awaiting payment',
  confirmed: 'Confirmed',
  packed: 'Packed',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export const PAYMENT_LABEL = {
  due_on_delivery: 'Cash on delivery',
  awaiting: 'Awaiting payment',
  paid: 'Paid',
  failed: 'Payment failed',
  refund_initiated: 'Refund initiated',
};

export const STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PHONE_RE = /^[6-9]\d{9}$/;
export const PIN_RE = /^[1-9]\d{5}$/;

export function deliveryWindow(days = [3, 5]) {
  const fmt = (d) => d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const a = new Date(); a.setDate(a.getDate() + days[0]);
  const b = new Date(); b.setDate(b.getDate() + days[1]);
  return `${fmt(a)} – ${fmt(b)}`;
}
