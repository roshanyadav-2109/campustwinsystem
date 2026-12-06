// The database's data API (PostgREST behind the tunnel) with the service role key. Only the relay functions of migration 0834
// and, for transport alerts, the tables the Edge Function read.
import type { Env } from "./env.ts";

function headers(env: Env, extra: Record<string, string> = {}): Record<string, string> {
  return { apikey: env.SERVICE_KEY, authorization: `Bearer ${env.SERVICE_KEY}`, "content-type": "application/json", ...extra };
}

export async function rpc<T>(env: Env, fn: string, args: unknown, timeoutMs = 15_000): Promise<T> {
  const r = await fetch(`${env.REST_URL}/rpc/${fn}`, {
    method: "POST", headers: headers(env), body: JSON.stringify(args ?? {}), signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`${fn}: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`);
  return (await r.json()) as T;
}

// A table read or write; schema = the database schema (PostgREST profile) the table lives in.
export async function rest<T>(env: Env, path: string, init: { method?: string; body?: unknown; schema?: string } = {}): Promise<T> {
  const profile = init.schema ? { [init.method && init.method !== "GET" ? "content-profile" : "accept-profile"]: init.schema } : {};
  const r = await fetch(`${env.REST_URL}/${path}`, {
    method: init.method ?? "GET",
    headers: headers(env, { ...profile, prefer: "return=minimal" }),
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`${path.split("?")[0]}: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`);
  const text = await r.text();
  return (text ? JSON.parse(text) : null) as T;
}

// Settling is retried a little before giving up: the send already happened, and a lost answer means the database's 10-minute
// rule sends it again.
export async function settle(env: Env, fn: string, results: unknown[]): Promise<number> {
  for (let i = 0; ; i++) {
    try {
      return await rpc<number>(env, fn, { p_results: results });
    } catch (e) {
      if (i >= 2) throw e;
      await new Promise((ok) => setTimeout(ok, 1000 * (i + 1)));
    }
  }
}
