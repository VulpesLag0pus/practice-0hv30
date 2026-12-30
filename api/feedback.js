import { createHash } from 'node:crypto';
import { put, list, get, del } from '@vercel/blob';

// SHA-256 of the job's random 256-bit read token. The token itself is only on the owner's Mac.
const READ_HASH = 'ddd54aaf05d256ba31461d8feefd0726bf08e9f4150f1f284c2dd085f4c3a959';
const mayRead = req => createHash('sha256')
  .update(String(req.headers.authorization || '').replace(/^Bearer /, '')).digest('hex') === READ_HASH;

// Feedback on quiz questions. The Blob store is PRIVATE.
//   POST   (form-encoded or JSON {q, text})  -> stores one item in Vercel Blob.
//          Only gated-in users pass: the request must carry the invite cookie.
//   GET    with header Authorization: Bearer <read token>
//          -> returns all items as JSON { count, items:[{q,text,ts,path}] }.
//   DELETE ?path=<item path>, same header  -> removes one item (after the job
//          has processed it). The daily question job uses GET then DELETE.
// The invite gate in middleware.js lets /api/ paths through; auth happens here.

export default async function handler(req, res) {
 try {
  const SECRET = process.env.GATE_SECRET || '';

  if (req.method === 'POST') {
    const cookie = req.headers.cookie || '';
    const ok = SECRET && cookie.split(';').some(c => c.trim() === 'inv=' + SECRET);
    if (!ok) return res.status(401).json({ error: 'no access' });

    let q = '', text = '';
    const body = req.body;
    if (typeof body === 'string') {
      const p = new URLSearchParams(body);
      q = p.get('q') || ''; text = p.get('text') || '';
    } else if (body && typeof body === 'object') {
      q = body.q || ''; text = body.text || '';
    }
    q = String(q).slice(0, 400);
    text = String(text).slice(0, 500).trim();
    if (text.length < 5) return res.status(400).json({ error: 'too short' });

    const name = `feedback/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`;
    await put(name, JSON.stringify({ q, text, ts: new Date().toISOString() }), {
      access: 'private', contentType: 'application/json', addRandomSuffix: false,
    });
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'GET') {
    if (!mayRead(req)) return res.status(401).json({ error: 'no access' });

    const items = [];
    let cursor;
    do {
      const r = await list({ prefix: 'feedback/', cursor, limit: 1000 });
      for (const b of r.blobs) {
        try {
          const g = await get(b.pathname, { access: 'private', useCache: false });
          if (g && g.statusCode === 200 && g.stream) {
            const item = await new Response(g.stream).json();
            item.path = b.pathname;
            items.push(item);
          }
        } catch { /* skip a bad blob */ }
      }
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);
    items.sort((a, b) => (a.ts < b.ts ? -1 : 1));
    return res.status(200).json({ count: items.length, items });
  }

  if (req.method === 'DELETE') {
    if (!mayRead(req)) return res.status(401).json({ error: 'no access' });
    const path = (req.query && req.query.path) || '';
    if (!path || !String(path).startsWith('feedback/')) {
      return res.status(400).json({ error: 'bad path' });
    }
    await del(String(path));
    return res.status(200).json({ ok: true, deleted: path });
  }

  res.setHeader('Allow', 'GET, POST, DELETE');
  return res.status(405).json({ error: 'method not allowed' });
 } catch (e) {
  console.error('feedback error', e);
  return res.status(500).json({ error: 'server error' });
 }
}
