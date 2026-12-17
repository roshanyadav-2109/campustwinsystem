import { createServerClient } from "@supabase/ssr";
import type { NextRequest } from "next/server";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { HOST_SUFFIX } from "@/lib/host-slug";
import { INSTITUTION_HEADER } from "@/lib/host-slug";
import { SECRET_NAME, dispositionFor, filesOrigin, mediaHost, physicalKey, sendType, STORE_BINDING, verifyFileToken, type FileToken, type Product } from "@/core/file-token";

// Opening a private file (src/core/file-token.ts): on media.campustwin.org (demo: media-sbx) or the institution's own address.
// A link opens only for the person it was made for, in their own signed-in session (a forwarded link shows "no access"), and
// only after the access check the link carries passes again with their session. Every open (and refusal) is logged.
// Uploads and public files are answered before Next.js (src/core/files-gate.ts).

type Obj = { body: ReadableStream; size: number; httpEtag: string; httpMetadata?: { contentType?: string }; range?: { offset?: number; length?: number } };
type Bucket = { get(key: string, opts?: { range?: Headers }): Promise<Obj | null>; head(key: string): Promise<Omit<Obj, "body"> | null> };

const PRODUCT_HOST: Record<Product, string> = { campustwin: "", desk: "desk", hr: "hrms", ops: "ops", alumni: "alumni", placement: "placement", admissions: "admissions" };

function page(status: number, title: string, text: string, signIn: string | null): Response {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<body style="font:15px system-ui,sans-serif;color:#1f2937;background:#fff;display:grid;place-items:center;min-height:90vh;margin:0">
<div style="max-width:420px;padding:24px;text-align:center"><h1 style="font-size:20px;margin:0 0 8px">${esc(title)}</h1><p style="margin:0 0 16px;color:#4b5563">${esc(text)}</p>
${signIn ? `<a href="${esc(signIn)}" style="display:inline-block;padding:8px 16px;border:1px solid #d1d5db;border-radius:8px;color:#111827;text-decoration:none">Sign in</a>` : ""}</div></body>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY" } });
}

/** Where the person signs in for this file: the custom address itself, else the institution's or product's own address. */
function signInAt(t: FileToken): string {
  if (t.h) return `https://${t.h}/login`;
  const label = t.p === "campustwin" ? t.i : PRODUCT_HOST[t.p];
  return `https://${label}${HOST_SUFFIX}.campustwin.org/login`;
}

async function logOpen(req: NextRequest, t: FileToken | null, user: string | null, ok: boolean, reason: string | null) {
  try {
    await createAdminClient().rpc("file_open_log" as never, {
      p_user: user, p_product: t?.p ?? null, p_store: t?.b ?? null, p_key: t?.k ?? null, p_institution: t?.i ?? null,
      p_host: (req.headers.get("host") ?? "").slice(0, 200), p_name: t?.n ?? null, p_ok: ok, p_reason: reason,
      p_ip: req.headers.get("cf-connecting-ip"), p_ua: (req.headers.get("user-agent") ?? "").slice(0, 300), p_country: req.headers.get("cf-ipcountry"),
    } as never);
  } catch (e) { console.error("[files] log", String(e).slice(0, 120)); }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) { return open(req, ctx, false); }
export async function HEAD(req: NextRequest, ctx: { params: Promise<{ token: string }> }) { return open(req, ctx, true); }

async function open(req: NextRequest, ctx: { params: Promise<{ token: string }> }, headOnly: boolean): Promise<Response> {
  const host = (req.headers.get("host") ?? "").split(":")[0].toLowerCase();
  const where = filesOrigin(host, HOST_SUFFIX);
  if (!where.custom && host !== mediaHost(HOST_SUFFIX)) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

  const t = await verifyFileToken((p) => process.env[SECRET_NAME[p]], (await ctx.params).token);
  if (!t || t.m !== "g" || (where.custom ? t.h !== where.custom : !!t.h)) {
    await logOpen(req, null, null, false, t ? "wrong address" : "invalid or expired link");
    return page(403, "This link has expired", "File links work for a few minutes only. Go back and open the file again.", null);
  }

  // the person the link was made for, in their own session; the access check again with that session
  let user: string | null = null;
  if (t.u || t.c) {
    const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      cookies: { getAll: () => req.cookies.getAll(), setAll: () => {} },
      global: { headers: t.p === "campustwin" ? { [INSTITUTION_HEADER]: t.i } : {} },
    });
    const { data } = await supabase.auth.getUser();
    user = data.user?.id ?? null;
    if (!user) {
      await logOpen(req, t, null, false, "not signed in");
      return page(401, "Sign in to open this file", "This file opens only for the person it was shared with, after they sign in.", signInAt(t));
    }
    if (t.u && user !== t.u) {
      await logOpen(req, t, user, false, "made for someone else");
      return page(403, "You don't have access to this file", "This link was made for someone else. Ask them to share the file with you properly.", null);
    }
    if (t.c) {
      const db = t.c.sc ? supabase.schema(t.c.sc as never) : supabase;
      const { data: again, error } = await (db as unknown as { rpc(f: string, a: unknown): Promise<{ data: unknown; error: unknown }> }).rpc(t.c.f, t.c.a);
      const has = !error && again != null && again !== false && !(Array.isArray(again) && again.length === 0);
      if (!has) {
        await logOpen(req, t, user, false, "no longer has access");
        return page(403, "You don't have access to this file", "You can no longer open this file. If you think you should, ask the office.", null);
      }
    }
  }

  let bucket: Bucket | null = null;
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    bucket = ((getCloudflareContext().env as Record<string, unknown>)[STORE_BINDING[t.b]] as Bucket | undefined) ?? null;
  } catch { bucket = null; }
  if (!bucket) return page(503, "File storage is not set up yet", "Please try again later.", null);
  const key = physicalKey(t.b, t.k, process.env.FILES_SHARED === "1");
  const range = req.headers.get("range");
  const obj = headOnly ? await bucket.head(key) : await bucket.get(key, range ? { range: req.headers } : undefined);
  if (!obj) {
    await logOpen(req, t, user, false, "missing");
    return page(404, "File not found", "This file is no longer there.", null);
  }
  await logOpen(req, t, user, true, null);

  const type = sendType(t.t || obj.httpMetadata?.contentType);
  const headers: Record<string, string> = {
    "content-type": type, "content-disposition": dispositionFor(t.n || t.k.split("/").pop() || "file", type, t.d === 1),
    "cache-control": "private, no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
    "cross-origin-resource-policy": "same-site", "accept-ranges": "bytes", etag: obj.httpEtag,
  };
  const r = (obj as Obj).range;
  if (!headOnly && range && r && typeof r.offset === "number" && typeof r.length === "number") {
    headers["content-range"] = `bytes ${r.offset}-${r.offset + r.length - 1}/${obj.size}`;
    headers["content-length"] = String(r.length);
    return new Response((obj as Obj).body, { status: 206, headers });
  }
  headers["content-length"] = String(obj.size);
  return new Response(headOnly ? null : (obj as Obj).body, { status: 200, headers });
}
