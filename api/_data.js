import { get, put } from '@vercel/blob';

const PATH = 'guerrier/current-event.json';
const EMPTY = { eventName: 'Evento activo', roster: [], reviews: [], updatedAt: null };

export function json(res, status, body) {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(body));
}

export function adminOk(req) {
  const expected = process.env.GUERRIER_ADMIN_KEY || '';
  const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return expected.length >= 20 && got.length === expected.length && timingSafeEqual(got, expected);
}

function timingSafeEqual(a, b) {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function readState() {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const file = await get(PATH, { access: 'private', useCache: false });
      if (!file) return { state: structuredClone(EMPTY), etag: null };
      const state = JSON.parse(await new Response(file.stream).text());
      return { state, etag: file.blob?.etag || file.etag || null };
    } catch (error) {
      if (error?.status === 404 || error?.statusCode === 404) {
        return { state: structuredClone(EMPTY), etag: null };
      }
      throw error;
    }
  }
}

export async function writeState(state, etag) {
  state.updatedAt = new Date().toISOString();
  return put(PATH, JSON.stringify(state), {
    access: 'private',
    allowOverwrite: Boolean(etag),
    ...(etag ? { ifMatch: etag } : {}),
    contentType: 'application/json; charset=utf-8',
    cacheControlMaxAge: 60,
  });
}