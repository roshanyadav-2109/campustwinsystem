import { NextResponse, type NextRequest } from "next/server";
import { dsk, canonical, hmacHex, safeEqual, sha256hex } from "@/lib/requester";
import { makeUpload, verifyFiles } from "@/lib/attachments";
import { headObject, presignGetNamed, issuedTo, keyBelongsToOrg } from "@/lib/r2";
import { normalizeRef } from "@/lib/refs";

// Requester API v1: /api/requester/v1/*. Signed server-to-server calls (X-Desk-Key, X-Desk-Timestamp, X-Desk-Signature); every
// POST needs an Idempotency-Key. The signing scheme is explained at the top of migration 0350 and on Settings > Developer > Requester API.
const MAX_BODY = 256 * 1024;
const head = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const reply = (status: number, body: unknown, extra: Record<string, string> = {}) => NextResponse.json(body, { status, headers: { ...head, ...extra } });
const fail = (status: number, code: string, message: string, extra: Record<string, string> = {}) => reply(status, { error: { code, message } }, extra);
const FRIENDLY = (m: string) => (m.length < 200 && !/violates|constraint|permission denied|row-level|function desk\./i.test(m) ? m : "The request could not be completed");

type Json = Record<string, unknown>;
type Db = ReturnType<typeof dsk>;
const str = (v: unknown, n = 200) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const err = (status: number, code: string, message: string) => ({ status, out: { error: { code, message } } as unknown });
const ok = (out: unknown, status = 200) => ({ status, out });

async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }, method: "GET" | "POST") {
  const { path } = await ctx.params;
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return fail(503, "unavailable", "Try again later");
  if (path.length > 4 || path.some((p) => p.length > 60)) return fail(404, "not_found", "No such endpoint");
  const ip = req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const keyHeader = req.headers.get("x-desk-key") ?? "";
  const keyId = /^\d{1,12}$/.test(keyHeader) ? Number(keyHeader) : null;
  const ts = req.headers.get("x-desk-timestamp") ?? "";
  const sig = (req.headers.get("x-desk-signature") ?? "").toLowerCase();
  if (!keyId || !/^\d{9,11}$/.test(ts) || !/^[0-9a-f]{64}$/.test(sig)) return fail(401, "unauthorized", "Missing or malformed X-Desk-Key, X-Desk-Timestamp or X-Desk-Signature");
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return fail(401, "stale_timestamp", "The timestamp is more than 5 minutes off");

  let raw = "";
  if (method === "POST") {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return fail(413, "too_large", "Body is larger than 256 KB");
    raw = await req.text();
    if (raw.length > MAX_BODY) return fail(413, "too_large", "Body is larger than 256 KB");
  }
  const db = dsk();
  const { data: auth, error: ae } = await db.rpc("requester_auth", { p_key: keyId, p_ip: ip || "unknown" });
  if (ae) return fail(503, "unavailable", "Try again later", { "Retry-After": "30" });
  const a = auth as { ok: boolean; status?: number; code?: string; retry_after?: number; org_id?: string; signing_key?: string };
  if (!a.ok) return fail(a.status ?? 401, a.code ?? "unauthorized", "The key was refused", a.retry_after ? { "Retry-After": String(a.retry_after) } : {});
  const want = await hmacHex(a.signing_key!, await canonical(ts, method, "/" + ["api", "requester", "v1", ...path].join("/"), req.nextUrl.searchParams, raw));
  if (!safeEqual(want, sig)) return fail(401, "bad_signature", "The signature does not match");
  const org = a.org_id!;

  let body: Json = {};
  if (method === "POST") {
    try { body = raw ? JSON.parse(raw) : {}; } catch { return fail(400, "bad_json", "The body is not valid JSON"); }
    if (typeof body !== "object" || !body || Array.isArray(body)) return fail(400, "bad_json", "The body must be a JSON object");
  }
  const q = (k: string) => str(req.nextUrl.searchParams.get(k));

  let idem: string | null = null;
  if (method === "POST") {
    idem = req.headers.get("idempotency-key");
    if (!idem || !/^[A-Za-z0-9_.:-]{8,80}$/.test(idem)) return fail(400, "idempotency_required", "Send an Idempotency-Key header (8 to 80 letters, digits, - _ . :) on every POST");
    const reqHash = await sha256hex(`${method}\n${path.join("/")}\n${raw}`);
    const { data: b } = await db.rpc("requester_idem_begin", { p_key: keyId, p_idem: idem, p_hash: reqHash });
    const st = b as { state: string; status?: number; body?: unknown };
    if (st.state === "replay") return reply(st.status ?? 200, st.body, { "Idempotent-Replay": "true" });
    if (st.state === "conflict") return fail(422, "idempotency_conflict", "That Idempotency-Key was used for a different request");
    if (st.state === "busy") return fail(409, "in_progress", "That request is still being processed", { "Retry-After": "2" });
  }

  let status = 200;
  let out: unknown;
  try {
    ({ status, out } = await route(db, org, keyId, method, path, body, q));
  } catch (e) {
    status = 500;
    out = { error: { code: "server_error", message: "Try again later" } };
    console.error("[requester api]", e instanceof Error ? e.message : e);
  }
  if (idem) await db.rpc("requester_idem_save", { p_key: keyId, p_idem: idem, p_status: status, p_body: out as Json });
  return reply(status, out);
}

async function route(db: Db, org: string, keyId: number, method: string, path: string[], body: Json, q: (k: string) => string): Promise<{ status: number; out: unknown }> {
  const person = str(body.person_ref ?? q("person_ref"), 120);
  const email = str(body.email ?? q("email"), 200).toLowerCase();
  const [a, b, c, d] = path;
  const subject = `api:${keyId}`;

  if (method === "GET" && a === "types" && !b) {
    const { data } = await db.rpc("api_types", { p_org: org, p_audience: ["student", "parent", "staff"].includes(q("audience")) ? q("audience") : null });
    return ok({ types: data });
  }
  if (a === "uploads" && b === "presign" && method === "POST") {
    if (!person) return err(422, "invalid", "person_ref is required");
    const typeId = Number(body.type_id) || null;
    let allow = false;
    if (typeId) {
      const { data } = await db.rpc("api_types", { p_org: org });
      allow = !!((data as { id: number; allow_media: boolean }[]) ?? []).find((t) => t.id === typeId)?.allow_media;
    }
    const up = await makeUpload({ org, subject, scope: "api", name: str(body.name), size: Number(body.size), type: str(body.type, 100), allowMedia: allow });
    if ("error" in up) return err(422, "invalid", up.error);
    await db.from("upload_note").insert({ r2_key: up.key, org_id: org });
    return ok({ key: up.key, upload_url: up.url, method: "PUT", headers: { "Content-Type": up.contentType }, expires_in: 300 });
  }
  if (a === "uploads" && b === "confirm" && method === "POST") {
    const key = str(body.key, 400);
    if (!keyBelongsToOrg(key, org) || !(await issuedTo(key, subject))) return err(422, "invalid", "That key was not issued to this API key recently");
    const h = await headObject(key);
    return h ? ok({ key, size: h.size, type: h.contentType, uploaded: true }) : err(422, "not_uploaded", "Nothing was uploaded for that key yet");
  }
  if (a === "tickets" && !b) {
    if (method === "GET") {
      if (!person && !email) return err(422, "invalid", "person_ref or email is required");
      const { data, error } = await db.rpc("api_list", { p_org: org, p_person_ref: person || null, p_email: email || null, p_limit: Math.min(Number(q("limit")) || 20, 50), p_offset: Math.max(Number(q("offset")) || 0, 0) });
      return error ? err(422, "invalid", FRIENDLY(error.message)) : ok(data);
    }
    const r = (body.requester ?? {}) as Json;
    const pr = str(r.person_ref, 120);
    if (!pr) return err(422, "invalid", "requester.person_ref is required");
    const typeId = Number(body.type_id) || null;
    const { data: types } = await db.rpc("api_types", { p_org: org });
    const media = !!((types as { id: number; allow_media: boolean }[]) ?? []).find((t) => t.id === typeId)?.allow_media;
    const files = await verifyFiles(body.attachments, { org, subject, allowMedia: media });
    if (files.error) return err(422, "invalid", files.error);
    const { data, error } = await db.rpc("api_create", {
      p_org: org,
      p_in: {
        type_id: typeId, subject: str(body.subject, 200), description: str(body.description, 8000),
        answers: body.answers && typeof body.answers === "object" ? body.answers : {}, anonymous: body.anonymous === true,
        requester: { name: str(r.name, 150), email: str(r.email, 200), phone: str(r.phone, 20), person_ref: pr, kind: ["student", "parent", "staff", "other"].includes(str(r.kind)) ? str(r.kind) : "other", verified: true },
        attachments: files.ok,
      },
    });
    if (error) {
      for (const f of files.ok) await db.from("file_purge").upsert({ org_id: org, r2_key: f.key });
      return err(422, "invalid", FRIENDLY(error.message));
    }
    return ok(data, 201);
  }
  if (a === "tickets" && b) {
    const ref = normalizeRef(b);
    if (!ref || (!person && !email)) return err(404, "not_found", "No such request");
    const { data: tok } = await db.rpc("api_resolve", { p_org: org, p_ref: ref, p_person_ref: person || null, p_email: email || null });
    if (!tok) return err(404, "not_found", "No such request");
    const token = tok as string;
    if (!c && method === "GET") {
      const { data } = await db.rpc("track_get", { p_token: token });
      return ok(data);
    }
    if (c === "reply" && method === "POST") {
      const { data: info } = await db.rpc("track_upload_info", { p_token: token });
      const files = await verifyFiles(body.attachments, { org, subject, allowMedia: !!(info as { allow_media?: boolean } | null)?.allow_media });
      if (files.error) return err(422, "invalid", files.error);
      const { data, error } = await db.rpc("track_reply", { p_token: token, p_body: str(body.body, 8000), p_attachments: files.ok });
      if (error) {
        for (const f of files.ok) await db.from("file_purge").upsert({ org_id: org, r2_key: f.key });
        return err(422, "invalid", FRIENDLY(error.message));
      }
      return ok({ message_id: data }, 201);
    }
    if (c === "reopen" && method === "POST") {
      const { error } = await db.rpc("track_reopen", { p_token: token, p_reason: str(body.reason, 1000) });
      return error ? err(422, "cannot_reopen", FRIENDLY(error.message)) : ok({ reopened: true });
    }
    if (c === "csat" && method === "POST") {
      const { error } = await db.rpc("csat_submit", { p_token: token, p_score: Number(body.score), p_comment: str(body.comment, 1000) || null });
      return error ? err(422, "invalid", FRIENDLY(error.message)) : ok({ rated: true }, 201);
    }
    if (c === "files" && d && method === "GET") {
      const { data } = await db.rpc("track_attachment", { p_token: token, p_att: Number(d) || 0 });
      const f = data as { key: string; name: string } | null;
      if (!f) return err(404, "not_found", "No such file");
      return ok({ url: await presignGetNamed(f.key, f.name, 120, { user: null }), expires_in: 120, name: f.name });
    }
  }
  return err(404, "not_found", "No such endpoint");
}

export const GET = (r: NextRequest, c: { params: Promise<{ path: string[] }> }) => handle(r, c, "GET");
export const POST = (r: NextRequest, c: { params: Promise<{ path: string[] }> }) => handle(r, c, "POST");
