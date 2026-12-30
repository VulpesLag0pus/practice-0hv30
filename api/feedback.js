import { put, list, get } from '@vercel/blob';

// Feedback on quiz questions. The Blob store is PRIVATE.
//   POST  (form-encoded or JSON {q, text})  -> stores one item in Vercel Blob.
//         Only gated-in users pass: the request must carry the invite cookie.
//   GET   ?token=<FEEDBACK_READ_TOKEN or GATE_SECRET>  -> returns all items as JSON.
//         The daily question job uses this to read feedback over HTTPS.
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
    const READ = process.env.FEEDBACK_READ_TOKEN || SECRET;
    const token = (req.query && req.query.token) || '';
    if (!READ || token !== READ) return res.status(401).json({ error: 'no access' });

    const items = [];
    let cursor;
    do {
      const r = await list({ prefix: 'feedback/', cursor, limit: 1000 });
      for (const b of r.blobs) {
        try {
          const g = await get(b.pathname, { access: 'private', useCache: false });
          if (g && g.statusCode === 200 && g.stream) {
            items.push(await new Response(g.stream).json());
          }
        } catch { /* skip a bad blob */ }
      }
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);
    items.sort((a, b) => (a.ts < b.ts ? -1 : 1));
    return res.status(200).json({ count: items.length, items });
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'method not allowed' });
 } catch (e) {
  return res.status(500).json({ error: 'server', detail: String(e && e.message || e) });
 }
}
