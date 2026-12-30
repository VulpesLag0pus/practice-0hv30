export const config = { matcher: '/:path*' };
export default function middleware(req) {
  const SECRET = process.env.GATE_SECRET || '';
  const url = new URL(req.url);
  if (url.pathname.startsWith('/api/')) return; // the function does its own auth

  const cookie = req.headers.get('cookie') || '';
  const ok = SECRET && cookie.split(';').some(c => c.trim() === 'inv=' + SECRET);
  const k = url.searchParams.get('k');
  if (SECRET && k === SECRET) {
    return new Response(null, { status: 302, headers: {
      'location': url.origin + '/',
      'set-cookie': `inv=${SECRET}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=17280000`,
    }});
  }
  if (ok) return; // continue to the static quiz
  return new Response('<!doctype html><meta charset=utf8><title>No access</title><body style="font-family:system-ui;text-align:center;padding:48px"><h1>No access</h1><p>You need an invite link to open this site.</p></body>', {
    status: 401, headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex' },
  });
}
