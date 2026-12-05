// Same user, same queries, cloud vs ours: proves the permission rules (RLS) answer identically. Tokens are made here for the
// test only: HS256 with the project's legacy secret (both accept it) and ES256 with our own key (ours only). Prints counts only.
import * as jose from 'jsr:@panva/jose@6'
const env = (n: string) => Deno.env.get(n)!
const secret = new TextEncoder().encode(env('JWT_SECRET'))
const own = JSON.parse(await Deno.readTextFile('/run/own-key.json'))
const { key_ops: _ops, ...ownJwk } = own
const ownKey = await jose.importJWK(ownJwk, 'ES256')
const users = JSON.parse(env('TEST_USERS')) as { id: string; email: string; role: string }[]
const tables = JSON.parse(env('TEST_TABLES')) as string[]
async function token(u: { id: string; email: string }, alg: 'HS256' | 'ES256') {
  const now = Math.floor(Date.now() / 1000)
  const t = new jose.SignJWT({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: crypto.randomUUID(), is_anonymous: false })
    .setIssuedAt(now).setExpirationTime(now + 600).setIssuer(env('JWT_ISSUER'))
  return alg === 'HS256' ? t.setProtectedHeader({ alg, typ: 'JWT' }).sign(secret) : t.setProtectedHeader({ alg, typ: 'JWT', kid: own.kid }).sign(ownKey)
}
async function count(base: string, apikey: string, jwt: string, t: string) {
  const [schema, table] = t.split('.')
  const r = await fetch(`${base}/rest/v1/${table}?select=*&limit=1`, { headers: { apikey, Authorization: `Bearer ${jwt}`, 'Accept-Profile': schema, Prefer: 'count=exact' } })
  await r.body?.cancel()
  return r.status === 200 || r.status === 206 ? (r.headers.get('content-range') ?? '').split('/')[1] : `HTTP ${r.status}`
}
let same = 0, diff = 0
for (const u of users) {
  const hs = await token(u, 'HS256'), es = await token(u, 'ES256')
  for (const t of tables) {
    const [c, oh, oe] = await Promise.all([count('https://uiakimzaixtfcklqlwqz.supabase.co', env('ANON_KEY'), hs, t), count('http://kong:8000', env('ANON_KEY'), hs, t), count('http://kong:8000', env('ANON_KEY'), es, t)])
    if (c === oh && c === oe) same++; else { diff++; console.log(`DIFF ${u.role} ${t}: cloud=${c} ours(HS256)=${oh} ours(ES256)=${oe}`) }
  }
}
console.log(`RLS comparison: ${same} same, ${diff} different (${users.length} users x ${tables.length} tables)`)
