// Questions about the material of one quiz question, answered by a model at NVIDIA.
// The key is only in the Vercel setting NVIDIA_API_KEY. Only people with the invite cookie.
const MODEL = process.env.ASK_MODEL || 'nvidia/nemotron-3-ultra-550b-a55b';
const seen = new Map();      // per running copy only: enough to stop a stuck page or a very keen friend

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method not allowed' });
  const SECRET = process.env.GATE_SECRET || '';
  if (!SECRET || !(req.headers.cookie || '').split(';').some(c => c.trim() === 'inv=' + SECRET)) return res.status(401).json({ error: 'no access' });
  if (!process.env.NVIDIA_API_KEY) return res.status(503).json({ error: 'not set up' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0], now = Date.now();
  const times = (seen.get(ip) || []).filter(t => now - t < 3600000);
  if (times.length >= 40) return res.status(429).json({ error: 'too many' });
  seen.set(ip, [...times, now]);
  const b = typeof req.body === 'object' && req.body ? req.body : {};
  const material = String(b.material || '').slice(0, 6000), ask = String(b.ask || '').trim().slice(0, 500);
  if (!material || ask.length < 3) return res.status(400).json({ error: 'too short' });
  const before = (Array.isArray(b.before) ? b.before : []).slice(-3).flatMap(x => [
    { role: 'user', content: String(x[0]).slice(0, 500) }, { role: 'assistant', content: String(x[1]).slice(0, 2000) }]);
  try {
    const r = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(50000),
      headers: { authorization: 'Bearer ' + process.env.NVIDIA_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 500, temperature: 0.2, messages: [
        { role: 'system', content: 'You help a student with the course Social and Environmental Psychology. Answer the question about the material below in simple English, in at most 120 words, without markdown. If the material does not hold the answer, you may use general psychology, but say that this is not from the course. If you are not sure, say so.\n\nMATERIAL:\n' + material },
        ...before, { role: 'user', content: ask }] }),
    });
    if (!r.ok) { console.error('ask', r.status); return res.status(r.status === 429 ? 429 : 502).json({ error: 'model' }); }
    const answer = (await r.json()).choices?.[0]?.message?.content?.trim();
    return answer ? res.status(200).json({ answer }) : res.status(502).json({ error: 'model' });
  } catch (e) { console.error('ask', e.name); return res.status(502).json({ error: 'model' }); }
}
export const config = { maxDuration: 60 };
