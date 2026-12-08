// Password hashing (scrypt) and signed bearer tokens (HMAC-SHA256). No external deps.
import crypto from 'node:crypto';
import { db } from './db.js';

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(password, salt, 64);
  const known = Buffer.from(hash, 'hex');
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

const b64 = (s) => Buffer.from(s).toString('base64url');
const sign = (payload) => crypto.createHmac('sha256', db().meta.secret).update(payload).digest('base64url');

export function issueToken(user) {
  const payload = b64(JSON.stringify({ sub: user.id, role: user.role, exp: Date.now() + TOKEN_TTL_MS }));
  return `${payload}.${sign(payload)}`;
}

export function readToken(token) {
  const match = /^([\w-]{1,512})\.([\w-]{43})$/.exec(token || '');
  if (!match) return null;
  const [, payload, sig] = match;
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!Number.isFinite(data?.exp) || data.exp <= Date.now() || typeof data.sub !== 'string') return null;
    return data;
  } catch {
    return null;
  }
}

export function publicUser(u) {
  return u && { id: u.id, name: u.name, email: u.email, phone: u.phone || '', role: u.role, addresses: u.addresses || [], wishlist: u.wishlist || [] };
}

// Express middleware: attaches req.user if a valid token is present.
export function attachUser(req, _res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const claims = readToken(token);
  req.user = claims ? db().users.find((u) => u.id === claims.sub) || null : null;
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in to continue.' });
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in to continue.' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only.' });
  next();
}
