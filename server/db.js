// Tiny JSON database with two backends:
//  - file (default): server/data/db.json, written atomically; uploads in server/uploads.
//  - remote (serverless, e.g. Netlify Blobs): the whole document is loaded at the start of each
//    request and written back conditionally afterwards if anything changed.
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as seed from './seed.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DB_FILE = process.env.DB_FILE || path.join(here, 'data', 'db.json');
export const UPLOAD_DIR = path.join(here, 'uploads');

function initial() {
  const now = new Date().toISOString();
  return {
    meta: { secret: crypto.randomBytes(32).toString('hex'), createdAt: now },
    categories: structuredClone(seed.categories),
    products: structuredClone(seed.products).map((p) => ({ ...p, active: true, createdAt: now })),
    reviews: seed.reviews.map((r, i) => ({ id: `r${i + 1}`, ...r, verified: true, createdAt: now })),
    coupons: structuredClone(seed.coupons),
    users: [],
    orders: [],
    subscribers: [],
    messages: [],
  };
}

let data;
const remote = new AsyncLocalStorage();

export class StoreConflict extends Error {}

export async function withRemote(adapter, handle, { loadData = true } = {}) {
  const snapshot = loadData ? await adapter.getData() : null;
  const state = { adapter, data: loadData ? snapshot?.data ?? initial() : null, dirty: false };
  return remote.run(state, async () => {
    const response = await handle();
    if (state.dirty && response.statusCode < 500) {
      const result = await adapter.setData(state.data, snapshot?.etag);
      if (!result.modified) throw new StoreConflict();
    }
    return response;
  });
}

export function load() {
  const state = remote.getStore();
  if (state) {
    if (!state.data) throw new Error('Database not hydrated for this request.');
    return state.data;
  }
  if (data) return data;
  if (fs.existsSync(DB_FILE)) {
    data = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } else {
    data = initial();
    save();
  }
  return data;
}

export function save() {
  const state = remote.getStore();
  if (state) { state.dirty = true; return; }
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

export function db() {
  return load();
}

export function id(prefix = '') {
  return prefix + crypto.randomBytes(6).toString('hex');
}

// ---------- uploaded images ----------
export async function putUpload(name, buf, contentType) {
  const state = remote.getStore();
  if (state) return state.adapter.putUpload(name, buf, contentType);
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
}

/** Returns { buf, contentType } or null. Only used with a remote backend (file mode uses express.static). */
export async function getUpload(name) {
  return remote.getStore()?.adapter.getUpload(name) ?? null;
}

export const isRemote = () => Boolean(remote.getStore());
