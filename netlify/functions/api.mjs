import serverless from 'serverless-http';
import { getStore } from '@netlify/blobs';
import { StoreConflict, withRemote } from '../../server/db.js';
import app from '../../server/index.js';

const run = serverless(app, { binary: ['image/*'] });

export const config = { path: ['/api', '/api/*', '/uploads/*'] };

const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};

export default async function handler(request, context) {
  const url = new URL(request.url);
  const isRead = ['GET', 'HEAD'].includes(request.method);
  if (url.pathname === '/api/health' && isRead) {
    return request.method === 'HEAD'
      ? new Response(null, { headers: privateHeaders })
      : Response.json({ ok: true }, { headers: privateHeaders });
  }

  try {
    const store = () => getStore({ name: 'store-data', consistency: 'strong' });
    const result = await withRemote({
      getData: () => store().getWithMetadata('db', { type: 'json' }),
      setData: (doc, etag) => store().setJSON('db', doc, etag ? { onlyIfMatch: etag } : { onlyIfNew: true }),
      putUpload: (name, buf, contentType) => getStore('uploads').set(name, buf, { metadata: { contentType } }),
      getUpload: async (name) => {
        const hit = await getStore('uploads').getWithMetadata(name, { type: 'arrayBuffer' });
        return hit ? { buf: Buffer.from(hit.data), contentType: hit.metadata?.contentType } : null;
      },
    }, async () => run({
      version: '2.0',
      rawPath: url.pathname,
      rawQueryString: url.search.slice(1),
      headers: Object.fromEntries(request.headers),
      requestContext: { http: { method: request.method, sourceIp: context.ip } },
      body: request.body ? Buffer.from(await request.arrayBuffer()) : '',
    }), { loadData: !url.pathname.startsWith('/uploads/') });

    const headers = new Headers(result.headers);
    for (const [name, value] of Object.entries(privateHeaders)) {
      if (!headers.has(name)) headers.set(name, value);
    }
    for (const cookie of result.cookies) headers.append('Set-Cookie', cookie);
    const body = request.method === 'HEAD' || [204, 205, 304].includes(result.statusCode)
      ? null
      : Buffer.from(result.body, result.isBase64Encoded ? 'base64' : 'utf8');
    return new Response(body, { status: result.statusCode, headers });
  } catch (error) {
    if (error instanceof StoreConflict) {
      return Response.json({ error: 'The store changed while processing your request. Please try again.' }, { status: 409, headers: privateHeaders });
    }
    console.error('Store API request failed:', error?.name);
    return Response.json({ error: 'The store is temporarily unavailable. Please try again.' }, { status: 503, headers: privateHeaders });
  }
}
