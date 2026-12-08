import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { db, save, id, putUpload, getUpload, isRemote, UPLOAD_DIR } from './db.js';
import { quote } from './pricing.js';
import { hashPassword, verifyPassword, issueToken, publicUser, attachUser, requireUser, requireAdmin } from './auth.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const isMain = Boolean(process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url);
const envFile = path.join(here, '.env');
if (isMain && fs.existsSync(envFile)) process.loadEnvFile(envFile);

const PORT = Number(process.env.PORT) || 4000;
const CLIENT_DIST = path.join(here, '..', 'client', 'dist');

// ---------- bootstrap admin account from server/.env ----------
function ensureAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || password.length < 8) return;
  const store = db();
  if (!store.users.some((u) => u.email === email)) {
    store.users.push({ id: id('u_'), name: 'Store Admin', email, phone: '', role: 'admin', password: hashPassword(password), addresses: [], wishlist: [], createdAt: new Date().toISOString() });
    save();
  }
}

// ---------- helpers ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[6-9]\d{9}$/;
const PIN_RE = /^[1-9]\d{5}$/;
const demoPayments = () => !isRemote() && process.env.ENABLE_DEMO_PAYMENTS === '1';
const STATUSES = ['pending_payment', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'];
const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

function productView(p, store = db()) {
  const reviews = store.reviews.filter((r) => r.productId === p.id);
  const rating = reviews.length ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10 : 0;
  const prices = p.variants.map((v) => v.price);
  return {
    ...p,
    rating,
    reviewCount: reviews.length,
    minPrice: Math.min(...prices),
    inStock: p.variants.some((v) => v.stock > 0),
  };
}

function orderNumber() {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `GP-${ymd}-${crypto.randomInt(1000, 9999)}`;
}

function restock(order, store) {
  for (const line of order.items) {
    const v = store.products.find((p) => p.id === line.productId)?.variants.find((x) => x.id === line.variantId);
    if (v) v.stock += line.qty;
  }
}

function setStatus(order, status, note) {
  order.status = status;
  order.history.push({ status, at: new Date().toISOString(), ...(note ? { note } : {}) });
}

function orderView(o) {
  const { accessKey, ...rest } = o;
  return rest;
}

function canSeeOrder(req, order) {
  if (req.user && (req.user.role === 'admin' || order.userId === req.user.id)) return true;
  const key = req.get('x-order-key');
  return Boolean(key) && key === order.accessKey;
}

// ---------- app ----------
const app = express();
app.disable('x-powered-by');
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff');
  next();
});
app.use(express.json({ limit: '6mb' }));

const api = express.Router();

api.get('/health', (_req, res) => res.json({ ok: true }));
api.get('/store-config', (_req, res) => res.json({ demoPayments: demoPayments() }));

function cacheCatalog(req, res) {
  if (req.originalUrl.includes('?')) return;
  res.set('Cache-Control', 'public, max-age=0, must-revalidate');
  res.set('Netlify-CDN-Cache-Control', 'public, s-maxage=30, durable');
}

// Catalogue
api.get('/categories', (req, res) => {
  const store = db();
  cacheCatalog(req, res);
  res.json(store.categories.map((c) => ({ ...c, count: store.products.filter((p) => p.active !== false && p.category === c.id).length })));
});

api.get('/products', (req, res) => {
  const store = db();
  const { category, brand, q, sort, tag, min, max } = req.query;
  let list = store.products.filter((p) => p.active !== false).map((p) => productView(p, store));
  if (category) list = list.filter((p) => p.category === category);
  if (brand) list = list.filter((p) => p.brand === brand);
  if (tag) list = list.filter((p) => p.tags?.includes(tag));
  if (q) {
    const needle = String(q).toLowerCase();
    list = list.filter((p) => [p.name, p.brand, p.category, p.flavor, p.description].join(' ').toLowerCase().includes(needle));
  }
  if (min) list = list.filter((p) => p.variants.some((v) => v.price >= Number(min)));
  if (max) list = list.filter((p) => p.variants.some((v) => v.price <= Number(max)));
  cacheCatalog(req, res);
  res.json({ products: list, brands: [...new Set(store.products.filter((p) => p.active !== false).map((p) => p.brand))], sort: sort || 'featured' });
});

api.get('/products/:slug', (req, res) => {
  const store = db();
  const p = store.products.find((x) => (x.slug === req.params.slug || x.id === req.params.slug) && x.active !== false);
  if (!p) return res.status(404).json({ error: 'Product not found.' });
  const reviews = store.reviews.filter((r) => r.productId === p.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const related = store.products.filter((x) => x.id !== p.id && x.active !== false).map((x) => productView(x, store));
  cacheCatalog(req, res);
  res.json({ product: productView(p, store), reviews: reviews.map(reviewView), related });
});

function reviewView({ userId, ...review }) {
  return review;
}

api.use(attachUser);

api.post('/products/:id/reviews', requireUser, (req, res) => {
  const store = db();
  const p = store.products.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Product not found.' });
  const rating = Math.round(Number(req.body?.rating));
  const text = str(req.body?.text, 1000);
  if (!(rating >= 1 && rating <= 5)) return res.status(400).json({ error: 'Choose a rating from 1 to 5 stars.' });
  if (text.length < 10) return res.status(400).json({ error: 'Please write at least 10 characters.' });
  const verified = store.orders.some((o) => o.userId === req.user.id && o.status !== 'cancelled' && o.items.some((i) => i.productId === p.id));
  const review = { id: id('r_'), productId: p.id, userId: req.user.id, name: req.user.name, city: str(req.body?.city, 60), rating, text, verified, createdAt: new Date().toISOString() };
  store.reviews.push(review);
  save();
  res.status(201).json(reviewView(review));
});

// Cart & coupons
api.post('/cart/quote', (req, res) => {
  res.json(quote(db(), req.body?.items, req.body?.coupon));
});

// Auth
api.post('/auth/register', (req, res) => {
  ensureAdmin();
  const store = db();
  const name = str(req.body?.name, 80);
  const email = str(req.body?.email, 120).toLowerCase();
  const phone = str(req.body?.phone, 15);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (name.length < 2) return res.status(400).json({ error: 'Please enter your name.' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (phone && !PHONE_RE.test(phone)) return res.status(400).json({ error: 'Enter a 10-digit Indian mobile number.' });
  if (password.length < 8 || password.length > 256) return res.status(400).json({ error: 'Password must be between 8 and 256 characters.' });
  if (store.users.some((u) => u.email === email)) return res.status(409).json({ error: 'An account with this email already exists. Try logging in.' });
  const user = { id: id('u_'), name, email, phone, role: 'customer', password: hashPassword(password), addresses: [], wishlist: [], createdAt: new Date().toISOString() };
  store.users.push(user);
  save();
  res.status(201).json({ token: issueToken(user), user: publicUser(user) });
});

api.post('/auth/login', (req, res) => {
  ensureAdmin();
  const email = str(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const user = db().users.find((u) => u.email === email);
  if (password.length > 256 || !user || !verifyPassword(password, user.password)) return res.status(401).json({ error: 'Email or password is incorrect.' });
  res.json({ token: issueToken(user), user: publicUser(user) });
});

api.get('/auth/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

api.patch('/me', requireUser, (req, res) => {
  const name = str(req.body?.name, 80);
  const phone = str(req.body?.phone, 15);
  if (name && name.length >= 2) req.user.name = name;
  if (phone) {
    if (!PHONE_RE.test(phone)) return res.status(400).json({ error: 'Enter a 10-digit Indian mobile number.' });
    req.user.phone = phone;
  }
  save();
  res.json({ user: publicUser(req.user) });
});

api.put('/me/wishlist', requireUser, (req, res) => {
  const ids = Array.isArray(req.body?.items) ? req.body.items.filter((x) => typeof x === 'string').slice(0, 100) : [];
  req.user.wishlist = [...new Set(ids)];
  save();
  res.json({ wishlist: req.user.wishlist });
});

api.get('/me/orders', requireUser, (req, res) => {
  const orders = db().orders.filter((o) => o.userId === req.user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(orders.map(orderView));
});

// Orders
api.post('/orders', (req, res) => {
  const store = db();
  const body = req.body || {};
  const customer = { name: str(body.customer?.name, 80), email: str(body.customer?.email, 120).toLowerCase(), phone: str(body.customer?.phone, 15) };
  const address = {
    line1: str(body.address?.line1, 160),
    line2: str(body.address?.line2, 160),
    city: str(body.address?.city, 60),
    state: str(body.address?.state, 60),
    pincode: str(body.address?.pincode, 6),
  };
  const paymentMethod = body.paymentMethod === 'online' ? 'online' : body.paymentMethod === 'cod' ? 'cod' : null;
  const fieldErrors = {};
  if (customer.name.length < 2) fieldErrors.name = 'Enter your full name.';
  if (!EMAIL_RE.test(customer.email)) fieldErrors.email = 'Enter a valid email.';
  if (!PHONE_RE.test(customer.phone)) fieldErrors.phone = 'Enter a 10-digit mobile number.';
  if (address.line1.length < 5) fieldErrors.line1 = 'Enter your house / street address.';
  if (address.city.length < 2) fieldErrors.city = 'Enter your city.';
  if (address.state.length < 2) fieldErrors.state = 'Select your state.';
  if (!PIN_RE.test(address.pincode)) fieldErrors.pincode = 'Enter a valid 6-digit PIN code.';
  if (!paymentMethod) fieldErrors.paymentMethod = 'Choose a payment method.';
  if (Object.keys(fieldErrors).length) return res.status(400).json({ error: 'Please fix the highlighted fields.', fieldErrors });
  if (paymentMethod === 'online' && !demoPayments()) return res.status(400).json({ error: 'Online payments are unavailable. Please choose cash on delivery.' });

  const q = quote(store, body.items, body.coupon);
  if (!q.lines.length) return res.status(400).json({ error: 'Your cart is empty.' });
  if (q.errors.length) return res.status(409).json({ error: q.errors[0].error, quote: q });
  if (q.couponError) return res.status(400).json({ error: q.couponError, quote: q });
  if (paymentMethod === 'cod' && q.total > 10000) return res.status(400).json({ error: 'Cash on delivery is available for orders up to ₹10,000.' });

  // reserve stock
  for (const line of q.lines) {
    store.products.find((p) => p.id === line.productId).variants.find((v) => v.id === line.variantId).stock -= line.qty;
  }
  const now = new Date().toISOString();
  const order = {
    id: id('o_'),
    number: orderNumber(),
    accessKey: crypto.randomBytes(16).toString('hex'),
    userId: req.user?.id || null,
    customer,
    address,
    items: q.lines.map(({ stock, ...l }) => l),
    subtotal: q.subtotal,
    discount: q.discount,
    coupon: q.coupon?.code || null,
    shipping: q.shipping,
    total: q.total,
    paymentMethod,
    paymentStatus: paymentMethod === 'cod' ? 'due_on_delivery' : 'awaiting',
    status: paymentMethod === 'cod' ? 'confirmed' : 'pending_payment',
    history: [{ status: paymentMethod === 'cod' ? 'confirmed' : 'pending_payment', at: now }],
    createdAt: now,
  };
  store.orders.push(order);
  if (req.user) {
    const key = JSON.stringify(address);
    if (!req.user.addresses.some((a) => JSON.stringify(a) === key)) req.user.addresses.unshift(address);
    req.user.addresses = req.user.addresses.slice(0, 5);
    if (!req.user.phone) req.user.phone = customer.phone;
  }
  save();
  res.status(201).json({ order: orderView(order), accessKey: order.accessKey });
});

api.get('/orders/:id', (req, res) => {
  const order = db().orders.find((o) => o.id === req.params.id || o.number === req.params.id);
  if (!order || !canSeeOrder(req, order)) return res.status(404).json({ error: 'Order not found.' });
  res.json(orderView(order));
});

// Demo payment gateway: marks an online order as paid or failed.
// Swap this for a real gateway (Razorpay / Stripe) webhook in production.
api.post('/orders/:id/pay', (req, res) => {
  if (!demoPayments()) return res.status(403).json({ error: 'Demo payments are disabled.' });
  const store = db();
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order || !canSeeOrder(req, order)) return res.status(404).json({ error: 'Order not found.' });
  if (order.paymentMethod !== 'online' || order.status !== 'pending_payment') return res.status(409).json({ error: 'This order is not awaiting payment.' });
  if (req.body?.outcome === 'success') {
    order.paymentStatus = 'paid';
    order.paymentRef = `DEMO-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    setStatus(order, 'confirmed', 'Payment received');
  } else {
    order.paymentStatus = 'failed';
    restock(order, store);
    setStatus(order, 'cancelled', 'Payment failed or cancelled');
  }
  save();
  res.json(orderView(order));
});

api.post('/orders/:id/cancel', (req, res) => {
  const store = db();
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order || !canSeeOrder(req, order)) return res.status(404).json({ error: 'Order not found.' });
  if (!['pending_payment', 'confirmed'].includes(order.status)) return res.status(409).json({ error: 'This order has already been packed and can no longer be cancelled.' });
  restock(order, store);
  if (order.paymentStatus === 'paid') order.paymentStatus = 'refund_initiated';
  setStatus(order, 'cancelled', 'Cancelled by customer');
  save();
  res.json(orderView(order));
});

api.post('/track', (req, res) => {
  const number = str(req.body?.order, 30).toUpperCase();
  const phone = str(req.body?.phone, 15);
  const order = db().orders.find((o) => o.number === number && o.customer.phone === phone);
  if (!order) return res.status(404).json({ error: 'No order matches that order number and phone.' });
  res.json({ number: order.number, status: order.status, total: order.total, itemCount: order.items.length, city: order.address.city });
});

// Newsletter & contact
api.post('/newsletter', (req, res) => {
  const store = db();
  const email = str(req.body?.email, 120).toLowerCase();
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (!store.subscribers.some((s) => s.email === email)) {
    store.subscribers.push({ email, createdAt: new Date().toISOString() });
    save();
  }
  res.json({ ok: true, coupon: 'GODSPLAN10', message: 'You are on the plan! Use GODSPLAN10 for 10% off.' });
});

api.post('/contact', (req, res) => {
  const store = db();
  const msg = { id: id('m_'), name: str(req.body?.name, 80), email: str(req.body?.email, 120), message: str(req.body?.message, 2000), createdAt: new Date().toISOString() };
  if (msg.name.length < 2 || !EMAIL_RE.test(msg.email) || msg.message.length < 10) return res.status(400).json({ error: 'Please fill in your name, a valid email and a message (10+ characters).' });
  store.messages.push(msg);
  save();
  res.status(201).json({ ok: true });
});

// ---------- admin ----------
const admin = express.Router();
admin.use(requireAdmin);

admin.get('/stats', (_req, res) => {
  const store = db();
  const live = store.orders.filter((o) => o.status !== 'cancelled' && o.status !== 'pending_payment');
  const lowStock = [];
  for (const p of store.products) for (const v of p.variants) if (v.stock <= 10) lowStock.push({ productId: p.id, name: p.name, variant: v.label, stock: v.stock });
  res.json({
    revenue: live.reduce((s, o) => s + o.total, 0),
    orders: store.orders.length,
    openOrders: store.orders.filter((o) => ['confirmed', 'packed', 'shipped'].includes(o.status)).length,
    customers: store.users.filter((u) => u.role === 'customer').length,
    subscribers: store.subscribers.length,
    products: store.products.filter((p) => p.active !== false).length,
    lowStock,
    recent: [...store.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5).map(orderView),
  });
});

admin.get('/orders', (_req, res) => {
  res.json([...db().orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(orderView));
});

admin.patch('/orders/:id', (req, res) => {
  const store = db();
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  const status = req.body?.status;
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown status.' });
  if (order.status === 'cancelled') return res.status(409).json({ error: 'Cancelled orders cannot be changed.' });
  if (status === order.status) return res.json(orderView(order));
  if (status === 'cancelled') {
    restock(order, store);
    if (order.paymentStatus === 'paid') order.paymentStatus = 'refund_initiated';
  }
  if (status === 'delivered' && order.paymentMethod === 'cod') order.paymentStatus = 'paid';
  setStatus(order, status, 'Updated by admin');
  save();
  res.json(orderView(order));
});

function readProductBody(body, existing) {
  const name = str(body?.name, 120);
  const brand = str(body?.brand, 60);
  const category = str(body?.category, 30);
  const errors = [];
  if (name.length < 3) errors.push('Name is required.');
  if (brand.length < 2) errors.push('Brand is required.');
  if (!db().categories.some((c) => c.id === category)) errors.push('Choose a valid category.');
  const variants = (Array.isArray(body?.variants) ? body.variants : []).map((v, i) => ({
    id: str(v?.id, 40) || `${slugify(name).slice(0, 12)}-${i + 1}-${crypto.randomBytes(2).toString('hex')}`,
    label: str(v?.label, 30),
    price: Math.round(Number(v?.price)),
    mrp: Math.round(Number(v?.mrp || v?.price)),
    stock: Math.max(0, Math.round(Number(v?.stock) || 0)),
  }));
  if (!variants.length) errors.push('Add at least one size / variant.');
  for (const v of variants) {
    if (!v.label) errors.push('Each variant needs a label, e.g. "1 kg".');
    if (!(v.price > 0)) errors.push(`Variant "${v.label || '?'}" needs a price above 0.`);
    if (v.mrp < v.price) v.mrp = v.price;
  }
  const image = str(body?.image, 300) || existing?.image || '';
  if (!image) errors.push('Upload a product image.');
  const highlights = (Array.isArray(body?.highlights) ? body.highlights : [])
    .map((h) => [str(h?.[0], 12), str(h?.[1], 20)])
    .filter((h) => h[0] && h[1])
    .slice(0, 3);
  return {
    errors,
    data: {
      name,
      brand,
      category,
      image,
      thumb: str(body?.thumb, 300) || image,
      flavor: str(body?.flavor, 60),
      description: str(body?.description, 3000),
      howToUse: str(body?.howToUse, 1000),
      badge: str(body?.badge, 20).toUpperCase(),
      heroColor: /^#[0-9a-f]{6}$/i.test(body?.heroColor || '') ? body.heroColor : existing?.heroColor || '#1C1C1C',
      tags: (Array.isArray(body?.tags) ? body.tags : []).filter((t) => ['bestseller', 'featured', 'new'].includes(t)),
      highlights,
      nutrition: existing?.nutrition || [],
      headline: existing?.headline || name.toUpperCase().split(' ').slice(-3),
      variants,
    },
  };
}

admin.get('/products', (_req, res) => res.json(db().products.map((p) => productView(p))));

admin.post('/products', (req, res) => {
  const store = db();
  const { errors, data } = readProductBody(req.body);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  let slug = slugify(data.name.toLowerCase().includes(data.brand.toLowerCase()) ? data.name : `${data.brand} ${data.name}`);
  while (store.products.some((p) => p.slug === slug)) slug += '-' + crypto.randomInt(10, 99);
  const product = { id: id('p_'), slug, ...data, active: true, createdAt: new Date().toISOString() };
  store.products.push(product);
  save();
  res.status(201).json(productView(product));
});

admin.put('/products/:id', (req, res) => {
  const store = db();
  const product = store.products.find((p) => p.id === req.params.id);
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  const { errors, data } = readProductBody(req.body, product);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  Object.assign(product, data, { active: req.body?.active !== false });
  save();
  res.json(productView(product));
});

admin.delete('/products/:id', (req, res) => {
  const product = db().products.find((p) => p.id === req.params.id);
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  product.active = false; // soft delete keeps past orders intact
  save();
  res.json({ ok: true });
});

admin.post('/upload', async (req, res) => {
  const data = req.body?.dataUrl;
  const match = typeof data === 'string' && /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!match) return res.status(400).json({ error: 'Upload a PNG, JPG or WebP image.' });
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length > 4 * 1024 * 1024) return res.status(413).json({ error: 'Image must be under 4 MB.' });
  const validImage = {
    png: buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    jpeg: buf.subarray(0, 3).toString('hex') === 'ffd8ff',
    webp: buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP',
  };
  if (!validImage[match[1]]) return res.status(400).json({ error: 'Image contents do not match the selected file type.' });
  const file = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${match[1] === 'jpeg' ? 'jpg' : match[1]}`;
  await putUpload(file, buf, `image/${match[1]}`);
  res.status(201).json({ url: `/uploads/${file}` });
});

admin.get('/subscribers', (_req, res) => res.json(db().subscribers));
admin.get('/messages', (_req, res) => res.json(db().messages));

api.use('/admin', admin);
api.use((_req, res) => res.status(404).json({ error: 'Not found.' }));

app.use('/api', api);
if (isMain) app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));
app.get('/uploads/:file', async (req, res) => {
  const hit = isRemote() && /^[\w.-]+$/.test(req.params.file) ? await getUpload(req.params.file) : null;
  if (!hit) return res.status(404).end();
  const type = ['image/png', 'image/jpeg', 'image/webp'].includes(hit.contentType) ? hit.contentType : 'application/octet-stream';
  res.set('X-Content-Type-Options', 'nosniff')
    .set('Cache-Control', 'public, max-age=604800, immutable')
    .set('Netlify-CDN-Cache-Control', 'public, s-maxage=604800, durable').type(type).send(hit.buf);
});

// Serve the built React app in production.
if (isMain && fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST, { maxAge: '1h', index: false }));
  app.get(/^(?!\/api|\/uploads).*/, (_req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
}

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  console.error('Express request failed:', err?.name);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

if (isMain && process.env.NODE_ENV !== 'test') {
  ensureAdmin();
  app.listen(PORT, () => console.log(`Gods Plan API running on http://localhost:${PORT}`));
}

export default app;
