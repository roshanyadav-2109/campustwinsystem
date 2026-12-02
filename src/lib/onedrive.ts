import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Microsoft OneDrive as file storage (0238), the same way Google Drive works (gdrive.ts): an institution connects
// one Microsoft account, or a student or parent connects their own from the homework page. The permission asked
// for is Files.ReadWrite.AppFolder: the app works only inside its own folder ("Apps/CampusTwin") and cannot see
// anything else in the OneDrive. Refresh tokens sit in the database vault and are read only here, on the server.
// Browsers upload straight to Microsoft through an upload session made here (in chunks); files are read back
// through the app, never by handing out a token.
//
// Folder tree: the institution's files go under "Apps/CampusTwin/CampusTwin – <school>/..."; a person's under
// "Apps/CampusTwin/<child>/...". The caller passes the path pieces, as for Google Drive.

const AUTH = "https://login.microsoftonline.com/common/oauth2/v2.0";
const GRAPH = "https://graph.microsoft.com/v1.0";
export const MS_SCOPE = "Files.ReadWrite.AppFolder offline_access openid email User.Read";
/** What a refresh asks for: only the app folder (a OneDrive kept from a Microsoft sign-in never granted User.Read). */
const REFRESH_SCOPE = "Files.ReadWrite.AppFolder offline_access";
export const OD_BROKEN = "OneDrive was disconnected; reconnect it in Settings → Files.";
export const OD_PERSONAL_BROKEN = "Your OneDrive was disconnected. Connect it again on the homework page, or your files go to the institution's storage.";
/** Chunk size for browser uploads: a multiple of 320 KiB (Microsoft's rule), 10 MiB. */
export const OD_CHUNK = 320 * 1024 * 32;

type Conn = { refresh: string; root: string; email: string };
type Src = { kind: "school"; id: number } | { kind: "user"; id: string };
/** Whose OneDrive a call is for: the institution's (by school id) or a person's (by auth user id). */
export type OneDriveOwner = { schoolId: number } | { userId: string };
const forSchool = (id: number): Src => ({ kind: "school", id });
const forUser = (id: string): Src => ({ kind: "user", id });
const srcOf = (o: OneDriveOwner): Src => ("schoolId" in o ? forSchool(o.schoolId) : forUser(o.userId));
const srcKey = (s: Src) => `od:${s.kind}:${s.id}`;
const brokenText = (s: Src) => (s.kind === "school" ? OD_BROKEN : OD_PERSONAL_BROKEN);
const RPC = {
  school: { token: "msdrive_get_token", refresh: "msdrive_set_refresh", broken: "msdrive_mark_broken", get: "msdrive_folder_get", put: "msdrive_folder_put", forget: "msdrive_folder_forget", arg: "p_school" },
  user: { token: "pmsdrive_get_token", refresh: "pmsdrive_set_refresh", broken: "pmsdrive_mark_broken", get: "pmsdrive_folder_get", put: "pmsdrive_folder_put", forget: "pmsdrive_folder_forget", arg: "p_user" },
} as const;
const rpcArgs = (s: Src, more: Record<string, unknown> = {}) => ({ [RPC[s.kind].arg]: s.id, ...more });

export class OneDriveError extends Error {}
/** Thrown when the OneDrive is not connected or its owner has taken back access (the connection is marked broken). */
export class OneDriveBroken extends OneDriveError {}

// ---- names (pure, exported for tests) ----

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d|desktop\.ini|\.lock|_vti_.*)$/i;
/** A file or folder name OneDrive accepts: none of " * : < > ? / \ |, no control characters, no trailing dot or
 *  space, not a reserved name; 1–120 characters. */
export function odCleanName(s: string): string {
  let t = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/["*:<>?/\\|]/g, "-").replace(/\s+/g, " ").trim().slice(0, 120);
  t = t.replace(/[.\s]+$/, "");
  if (RESERVED.test(t)) t = `_${t}`;
  return t || "Untitled";
}
const ID = /^[A-Za-z0-9!._-]{5,200}$/;
/** True for something shaped like a OneDrive item id (business ids are letters and digits; personal ones carry "!"). */
export const isItemId = (id: string) => ID.test(id);
/** The address for one item addressed by name under a parent folder (each part escaped). */
export const childPath = (parent: string, name: string) => `${GRAPH}/me/drive/items/${encodeURIComponent(parent)}:/${encodeURIComponent(odCleanName(name))}:`;

/** The Microsoft sign-in address for connecting a OneDrive. */
export function authorizeUrl(o: { redirectUri: string; state: string; loginHint?: string; selectAccount?: boolean }): URL {
  const u = new URL(`${AUTH}/authorize`);
  u.searchParams.set("client_id", process.env.MS_CLIENT_ID ?? "");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", o.redirectUri);
  u.searchParams.set("response_mode", "query");
  u.searchParams.set("scope", MS_SCOPE);
  u.searchParams.set("state", o.state);
  u.searchParams.set("prompt", o.selectAccount ? "select_account" : "consent");
  if (o.loginHint) u.searchParams.set("login_hint", o.loginHint);
  return u;
}
export const msConfigured = () => !!(process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET);

// ---- tokens ----

type TokenAnswer = { access_token?: string; refresh_token?: string; id_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string };
async function tokenCall(body: Record<string, string>): Promise<TokenAnswer & { status: number }> {
  const r = await fetch(`${AUTH}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.MS_CLIENT_ID ?? "", client_secret: process.env.MS_CLIENT_SECRET ?? "", scope: MS_SCOPE, ...body }),
  });
  const j = (await r.json().catch(() => ({}))) as TokenAnswer;
  return { ...j, status: r.status };
}

/** Swap the one-time code from Microsoft's sign-in page for tokens (the connect callbacks). */
export async function exchangeCode(code: string, redirectUri: string): Promise<{ access: string; refresh: string; scope: string } | { error: string }> {
  const t = await tokenCall({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
  if (t.status !== 200 || !t.access_token) return { error: t.error || `status ${t.status}` };
  if (!t.refresh_token) return { error: "no_offline" };
  return { access: t.access_token, refresh: t.refresh_token, scope: t.scope ?? "" };
}

async function conn(src: Src): Promise<Conn | null> {
  const { data } = await createAdminClient().rpc(RPC[src.kind].token as never, rpcArgs(src) as never);
  const r = ((data ?? []) as unknown as { refresh_token: string; root_folder_id: string; ms_email: string }[])[0];
  return r?.refresh_token ? { refresh: r.refresh_token, root: r.root_folder_id, email: r.ms_email } : null;
}

const TOKENS = new Map<string, { token: string; exp: number; root: string }>();
// answers that mean the person (or their organisation) took access back, or the grant no longer works
const GONE = new Set(["invalid_grant", "interaction_required", "consent_required", "unauthorized_client", "invalid_client_grant"]);

async function access(src: Src): Promise<{ token: string; root: string }> {
  const key = srcKey(src);
  const hit = TOKENS.get(key);
  if (hit && hit.exp > Date.now() + 60_000) return hit;
  const c = await conn(src);
  if (!c) throw new OneDriveBroken(src.kind === "school" ? "OneDrive is not connected for this institution." : OD_PERSONAL_BROKEN);
  const t = await tokenCall({ grant_type: "refresh_token", refresh_token: c.refresh, scope: REFRESH_SCOPE });
  if (t.status !== 200 || !t.access_token) {
    if (GONE.has(t.error ?? "")) {
      await createAdminClient().rpc(RPC[src.kind].broken as never, rpcArgs(src, { p_reason: t.error }) as never);
      TOKENS.delete(key);
      throw new OneDriveBroken(brokenText(src));
    }
    throw new OneDriveError("OneDrive did not answer. Please try again.");
  }
  // Microsoft hands out a new refresh token each time; keep the newest
  if (t.refresh_token && t.refresh_token !== c.refresh) {
    await createAdminClient().rpc(RPC[src.kind].refresh as never, rpcArgs(src, { p_refresh: t.refresh_token }) as never);
  }
  const v = { token: t.access_token, exp: Date.now() + Number(t.expires_in ?? 3600) * 1000, root: c.root };
  if (TOKENS.size > 500) TOKENS.clear();
  TOKENS.set(key, v);
  return v;
}

async function gfetch(src: Src, url: string, init: RequestInit = {}): Promise<Response> {
  const { token } = await access(src);
  const r = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } });
  if (r.status === 401) {
    TOKENS.delete(srcKey(src));
    const again = await access(src);
    return fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${again.token}` } });
  }
  return r;
}

// ---- helpers with a raw access token (the connect callbacks) ----

/** The account's email: the work or school address, or the Microsoft account's sign-in name. */
export async function meWithToken(token: string): Promise<{ email: string } | null> {
  const r = await fetch(`${GRAPH}/me?$select=mail,userPrincipalName`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const j = (await r.json().catch(() => ({}))) as { mail?: string | null; userPrincipalName?: string | null };
  const email = (j.mail || j.userPrincipalName || "").trim().toLowerCase();
  return email.includes("@") ? { email } : null;
}

/** The app's own folder in this OneDrive ("Apps/CampusTwin"; Microsoft makes it the first time). */
export async function appRootWithToken(token: string): Promise<string> {
  const r = await fetch(`${GRAPH}/me/drive/special/approot?$select=id`, { headers: { Authorization: `Bearer ${token}` } });
  const j = (await r.json().catch(() => ({}))) as { id?: string };
  if (!r.ok || !j.id) throw new OneDriveError(`Could not open the CampusTwin folder in OneDrive (${r.status}).`);
  return j.id;
}

async function findOrMakeWith(fetcher: (url: string, init?: RequestInit) => Promise<Response>, parent: string, name: string): Promise<string> {
  const clean = odCleanName(name);
  const found = await fetcher(`${childPath(parent, clean)}?$select=id,folder`);
  if (found.ok) {
    const j = (await found.json()) as { id?: string; folder?: unknown };
    if (j.id && j.folder) return j.id;
  }
  const made = await fetcher(`${GRAPH}/me/drive/items/${encodeURIComponent(parent)}/children`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: clean, folder: {}, "@microsoft.graph.conflictBehavior": found.ok ? "rename" : "fail" }),
  });
  if (made.status === 404) throw new OneDriveError("missing-parent");
  if (made.status === 409) {
    // made by a parallel upload a moment ago
    const again = await fetcher(`${childPath(parent, clean)}?$select=id,folder`);
    const j = (await again.json().catch(() => ({}))) as { id?: string };
    if (again.ok && j.id) return j.id;
  }
  const j = (await made.json().catch(() => ({}))) as { id?: string };
  if (!made.ok || !j.id) throw new OneDriveError(`Could not make a folder in OneDrive (${made.status}).`);
  return j.id;
}

/** Find or make one folder under a parent with a raw access token (the institution's root folder at connect time). */
export async function folderWithToken(token: string, parent: string, name: string): Promise<string> {
  return findOrMakeWith((url, init = {}) => fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } }), parent, name);
}

// ---- folders ----

async function ensureFolder(src: Src, path: string[], root: string): Promise<string> {
  const admin = createAdminClient();
  let parent = root;
  const parts: string[] = [];
  for (const raw of path) {
    parts.push(odCleanName(raw));
    const key = parts.join("/");
    const { data: cached } = await admin.rpc(RPC[src.kind].get as never, rpcArgs(src, { p_path: key }) as never);
    if (cached) { parent = String(cached); continue; }
    const id = await findOrMakeWith((url, init) => gfetch(src, url, init), parent, parts[parts.length - 1]);
    await admin.rpc(RPC[src.kind].put as never, rpcArgs(src, { p_path: key, p_folder: id }) as never);
    parent = id;
  }
  return parent;
}

// ---- the calls, for either kind of OneDrive ----

async function startUpload(src: Src, folderPath: string[], name: string, size: number): Promise<{ uploadUrl: string; folderId: string }> {
  if (!Number.isFinite(size) || size <= 0) throw new OneDriveError("The file is empty.");
  const { root } = await access(src);
  const forget = async () => {
    if (folderPath.length) await createAdminClient().rpc(RPC[src.kind].forget as never, rpcArgs(src, { p_path: odCleanName(folderPath[0]) }) as never);
  };
  let folderId: string;
  try {
    folderId = await ensureFolder(src, folderPath, root);
  } catch (e) {
    if (!(e instanceof OneDriveError) || e.message !== "missing-parent") throw e;
    // a folder was deleted in OneDrive: forget the cached tree and make it again
    await forget();
    try { folderId = await ensureFolder(src, folderPath, root); }
    catch {
      throw new OneDriveError(src.kind === "school"
        ? "The CampusTwin folder in OneDrive is missing; reconnect OneDrive in Settings → Files."
        : "The CampusTwin folder in your OneDrive is missing. Disconnect and connect your OneDrive again on the homework page.");
    }
  }
  const r = await gfetch(src, `${childPath(folderId, name)}/createUploadSession`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "rename" } }),
  });
  if (r.status === 404 && folderPath.length) {
    await forget();
    throw new OneDriveError("The OneDrive folder was moved or deleted. Please try the upload again.");
  }
  if (r.status === 507) throw new OneDriveError("OneDrive is full, so the upload was refused.");
  if (r.status === 403) throw new OneDriveError("OneDrive refused the upload.");
  const j = (await r.json().catch(() => ({}))) as { uploadUrl?: string };
  if (!r.ok || !j.uploadUrl || !/^https:\/\//.test(j.uploadUrl)) throw new OneDriveError("OneDrive did not accept the upload. Please try again.");
  return { uploadUrl: j.uploadUrl, folderId };
}

export type OneDriveMeta = { size: number; mimeType: string; parents: string[]; checksum: string | null; trashed: boolean };
async function fileMeta(src: Src, itemId: string): Promise<OneDriveMeta | null> {
  if (!ID.test(itemId)) return null;
  const r = await gfetch(src, `${GRAPH}/me/drive/items/${encodeURIComponent(itemId)}?$select=id,size,file,parentReference,deleted`);
  if (!r.ok) return null;
  const j = (await r.json()) as { size?: number; file?: { mimeType?: string; hashes?: { quickXorHash?: string; sha1Hash?: string; sha256Hash?: string } };
    parentReference?: { id?: string }; deleted?: unknown };
  const h = j.file?.hashes;
  return {
    size: Number(j.size ?? 0), mimeType: j.file?.mimeType ?? "application/octet-stream",
    parents: j.parentReference?.id ? [j.parentReference.id] : [],
    checksum: h?.quickXorHash ? `qx:${h.quickXorHash}` : h?.sha1Hash ? `sha1:${h.sha1Hash}` : h?.sha256Hash ? `sha256:${h.sha256Hash}` : null,
    trashed: !!j.deleted,
  };
}

// Microsoft answers a content request with a short-lived download address; the bytes come from there.
async function contentOf(src: Src, url: string, range?: string | null): Promise<Response> {
  const first = await gfetch(src, url, { redirect: "manual" });
  const loc = first.headers.get("location");
  if ((first.status === 302 || first.status === 301 || first.status === 307) && loc) {
    return fetch(loc, { headers: range ? { Range: range } : {} });
  }
  return first;
}

/** The file's bytes, streamed through (Range passed on, so videos can seek). */
async function stream(src: Src, itemId: string, range?: string | null): Promise<Response> {
  if (!ID.test(itemId)) return new Response("Not found", { status: 404 });
  const r = await contentOf(src, `${GRAPH}/me/drive/items/${encodeURIComponent(itemId)}/content`, range);
  if (!r.ok && r.status !== 206) return new Response(r.status === 404 ? "Not found" : "Not available", { status: r.status === 404 ? 404 : 502 });
  const h = new Headers({ "Cache-Control": "private, max-age=0, no-store", "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff" });
  for (const k of ["content-type", "content-length", "content-range"]) { const v = r.headers.get(k); if (v) h.set(k, v); }
  return new Response(r.body, { status: r.status, headers: h });
}

/** Move a file to the OneDrive recycle bin (kept there for a while, so a mistake can be undone). */
async function trash(src: Src, itemId: string): Promise<void> {
  if (!ID.test(itemId)) return;
  try { await gfetch(src, `${GRAPH}/me/drive/items/${encodeURIComponent(itemId)}`, { method: "DELETE" }); } catch { /* best effort */ }
}

/** A Word, Excel or PowerPoint file in OneDrive turned into a PDF by Microsoft (for previews). Streams the PDF. */
export async function convertToPdf(owner: OneDriveOwner, itemId: string): Promise<Response> {
  if (!ID.test(itemId)) return new Response("Not found", { status: 404 });
  const src = srcOf(owner);
  const r = await contentOf(src, `${GRAPH}/me/drive/items/${encodeURIComponent(itemId)}/content?format=pdf`);
  if (!r.ok) return new Response(r.status === 404 ? "Not found" : "Not available", { status: r.status === 404 ? 404 : 502 });
  return new Response(r.body, { status: 200, headers: { "Content-Type": "application/pdf", "Cache-Control": "private, max-age=0, no-store", "X-Content-Type-Options": "nosniff" } });
}

// ---- the institution's OneDrive ----

export async function odStatus(schoolId: number): Promise<{ connected: boolean; email?: string; broken?: string }> {
  const { data } = await createAdminClient().from("ms_drive_connection" as never).select("ms_email, status").eq("school_id", schoolId).maybeSingle();
  const r = data as { ms_email: string; status: string } | null;
  if (!r) return { connected: false };
  if (r.status !== "ok") return { connected: false, email: r.ms_email, broken: OD_BROKEN };
  return { connected: true, email: r.ms_email };
}

/** An upload session for the browser to PUT the file's bytes to, in chunks (the last answer is JSON {id}). */
export const odStartUpload = (schoolId: number, folderPath: string[], name: string, size: number) => startUpload(forSchool(schoolId), folderPath, name, size);

export async function odFileMeta(schoolId: number, itemId: string): Promise<OneDriveMeta | null> {
  const m = await fileMeta(forSchool(schoolId), itemId);
  return m && !m.trashed ? m : null;
}
export const odStream = (schoolId: number, itemId: string, range?: string | null) => stream(forSchool(schoolId), itemId, range);
export const odDelete = (schoolId: number, itemId: string) => trash(forSchool(schoolId), itemId);

/** Stop using this OneDrive: the token is forgotten here (Microsoft has no single call to take it back; the account's
 *  owner can remove CampusTwin from their account's app permissions). Files already there stay. */
export async function odDisconnect(schoolId: number): Promise<void> {
  TOKENS.delete(srcKey(forSchool(schoolId)));
  const { error } = await createAdminClient().rpc("msdrive_disconnect" as never, { p_school: schoolId } as never);
  if (error) throw new OneDriveError("Could not disconnect OneDrive.");
}

// ---- a person's own OneDrive ----

export async function odPersonalStatus(userId: string): Promise<{ connected: boolean; email?: string; broken?: string }> {
  const { data } = await createAdminClient().from("personal_ms_connection" as never).select("ms_email, status").eq("user_id", userId).maybeSingle();
  const r = data as { ms_email: string; status: string } | null;
  if (!r) return { connected: false };
  if (r.status !== "ok") return { connected: false, email: r.ms_email, broken: OD_PERSONAL_BROKEN };
  return { connected: true, email: r.ms_email };
}

export const odPersonalStartUpload = (userId: string, folderPath: string[], name: string, size: number) => startUpload(forUser(userId), folderPath, name, size);

/** What the person's OneDrive holds for this file: its details, "missing" (deleted) or "broken" (access taken back). */
export async function odPersonalFileCheck(userId: string, itemId: string): Promise<OneDriveMeta | "missing" | "broken"> {
  try {
    const m = await fileMeta(forUser(userId), itemId);
    return !m || m.trashed ? "missing" : m;
  } catch (e) {
    if (e instanceof OneDriveBroken) return "broken";
    throw e;
  }
}
export const odPersonalStream = (userId: string, itemId: string, range?: string | null) => stream(forUser(userId), itemId, range);
export async function odPersonalDelete(userId: string, itemId: string): Promise<void> {
  try { await trash(forUser(userId), itemId); } catch { /* best effort: their OneDrive, their file */ }
}
/** Keep a person's own OneDrive connected from the refresh token of their Microsoft sign-in (when the institution's
 *  files follow sign-in and the sign-in asked for the app-folder permission). Opens the app folder and saves the token
 *  in the vault; Microsoft's newest refresh token is the one kept. */
export async function savePersonalOneDriveConnection(userId: string, t: { refreshToken: string; email: string }): Promise<void> {
  const r = await tokenCall({ grant_type: "refresh_token", refresh_token: t.refreshToken, scope: REFRESH_SCOPE });
  if (r.status !== 200 || !r.access_token) throw new OneDriveError("Could not keep the OneDrive connection.");
  const root = await appRootWithToken(r.access_token);
  const { error } = await createAdminClient().rpc("pmsdrive_save_connection" as never,
    { p_user: userId, p_email: t.email, p_refresh: r.refresh_token || t.refreshToken, p_root: root } as never);
  if (error) throw new OneDriveError("Could not keep the OneDrive connection.");
  TOKENS.set(srcKey(forUser(userId)), { token: r.access_token, exp: Date.now() + Number(r.expires_in ?? 3600) * 1000, root });
}

export async function odPersonalDisconnect(userId: string): Promise<void> {
  TOKENS.delete(srcKey(forUser(userId)));
  const { error } = await createAdminClient().rpc("pmsdrive_disconnect" as never, { p_user: userId } as never);
  if (error) throw new OneDriveError("Could not disconnect OneDrive.");
}

// ---- the connect handshakes' cookies: signed, so nobody can point another school's (or person's) storage at their OneDrive ----

const enc = new TextEncoder();
async function hmac(data: string, purpose: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(purpose + (process.env.MS_CLIENT_SECRET ?? "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
  return Buffer.from(sig).toString("base64url");
}
async function sign(obj: object, purpose: string): Promise<string> {
  const body = Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${body}.${await hmac(body, purpose)}`;
}
async function read<T extends { exp: number }>(v: string | undefined | null, purpose: string): Promise<T | null> {
  if (!v || !process.env.MS_CLIENT_SECRET) return null;
  const [body, sig] = v.split(".");
  if (!body || !sig) return null;
  const want = await hmac(body, purpose);
  if (want.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString()) as T;
    return s.exp > Date.now() ? s : null;
  } catch { return null; }
}

// the institution's handshake (an invite carries its id)
export type OdConnectState = { state: string; schoolId: number; staffId: number; userId: string; origin: string; exp: number; invite?: number };
export const signOdState = (s: OdConnectState) => sign(s, "od-connect:");
export const readOdState = (v: string | undefined | null) => read<OdConnectState>(v, "od-connect:");
// a person's handshake (signed apart, so one can't stand in for the other)
export type OdPersonalState = { state: string; userId: string; next: string; origin: string; exp: number };
export const signOdPersonalState = (s: OdPersonalState) => sign(s, "od-personal:");
export const readOdPersonalState = (v: string | undefined | null) => read<OdPersonalState>(v, "od-personal:");
