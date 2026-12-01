import "server-only";
import { headers } from "next/headers";
import { createClient as createJs } from "@supabase/supabase-js";

// Server-only access for the public knowledge base pages. Every call goes through a database function that is scoped to ONE
// organisation by its public code and only ever returns published articles meant for the public.
export function kbDb() {
  return createJs(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
    db: { schema: "desk" },
  });
}

export const isCode = (s: string) => /^[a-z0-9]{6,20}$/.test(s);
export const isSlug = (s: string) => /^[a-z0-9][a-z0-9-]{0,78}$/.test(s);

export type KbArticle = { id: number; slug: string; title: string; excerpt: string; category: string | null; category_id: number | null; updated_at: string };
export type KbList = { org_name: string; form_open: boolean; articles: KbArticle[]; categories: { id: number; name: string }[] };
export type KbFull = { id: number; slug: string; title: string; body: string; category: string | null; updated_at: string; org_name: string; form_open: boolean; related: { slug: string; title: string }[] };

export async function kbList(code: string, q: string | null, category: number | null): Promise<KbList | null> {
  const { data } = await kbDb().rpc("kb_list", { p_code: code, p_q: q, p_category: category, p_limit: 60 });
  return (data as KbList | null) ?? null;
}
export async function kbGet(code: string, slug: string): Promise<KbFull | null> {
  const { data } = await kbDb().rpc("kb_get", { p_code: code, p_slug: slug });
  return (data as KbFull | null) ?? null;
}
export async function kbSuggest(code: string, text: string): Promise<{ slug: string; title: string }[]> {
  const { data } = await kbDb().rpc("kb_suggest", { p_code: code, p_text: text.slice(0, 200), p_limit: 5 });
  return Array.isArray(data) ? (data as { slug: string; title: string }[]) : [];
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "unknown").trim().slice(0, 64);
}

// A hash of the visitor and the article, made here: the database never sees an address.
export async function voterHash(ip: string, code: string, slug: string): Promise<string> {
  const data = new TextEncoder().encode(`${ip}|${code}|${slug}|${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""}`);
  const d = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// A small per-instance limiter for the public routes (the database has its own caps too).
const hits = new Map<string, { n: number; t: number }>();
export function tooMany(key: string, max: number, windowMs = 60000): boolean {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || now - h.t > windowMs) {
    if (hits.size > 5000) hits.clear();
    hits.set(key, { n: 1, t: now });
    return false;
  }
  return ++h.n > max;
}
