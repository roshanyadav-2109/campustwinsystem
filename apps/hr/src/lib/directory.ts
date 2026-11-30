// Read-only directory sync helpers: map Google Workspace and Microsoft 365 users to one shape, and page through them.
// Pure (the fetch function is passed in) so tests can mock the network and no real key is ever needed.
//
// Google Admin SDK Directory API, users.list: GET https://admin.googleapis.com/admin/directory/v1/users?customer=my_customer
//   scope https://www.googleapis.com/auth/admin.directory.user.readonly (read-only), paging by nextPageToken/pageToken, manager is
//   relations[type=manager].value, title and department are organizations[], suspended is a boolean.
//   https://developers.google.com/workspace/admin/directory/v1/guides/manage-users
//   https://developers.google.com/identity/protocols/oauth2/scopes
// Microsoft Graph, list users: GET https://graph.microsoft.com/v1.0/users, permission User.Read.All (delegated here; an admin must
//   consent), $select, $expand=manager, paging by @odata.nextLink.
//   https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0

export type DirUser = { ext_id: string; email: string; name: string | null; department: string | null; title: string | null; manager_email: string | null; active: boolean };
export type FetchFn = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const GOOGLE_SCOPE = "https://www.googleapis.com/auth/admin.directory.user.readonly";
export const MS_SCOPE = "offline_access User.Read.All";
export const MAX_USERS = 5000;

const s = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const mail = (v: unknown): string | null => { const t = s(v); return t && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t) ? t.toLowerCase() : null; };

type GUser = { id?: string; primaryEmail?: string; name?: { fullName?: string }; suspended?: boolean; archived?: boolean;
  organizations?: { title?: string; department?: string; primary?: boolean }[]; relations?: { type?: string; value?: string }[] };

export function mapGoogleUser(u: GUser): DirUser | null {
  const email = mail(u.primaryEmail);
  const id = s(u.id);
  if (!email || !id) return null;
  const orgs = u.organizations ?? [];
  const org = orgs.find((o) => o.primary) ?? orgs[0];
  const mgr = (u.relations ?? []).find((r) => r.type === "manager");
  return { ext_id: id, email, name: s(u.name?.fullName), department: s(org?.department), title: s(org?.title), manager_email: mail(mgr?.value), active: !u.suspended && !u.archived };
}

type MUser = { id?: string; displayName?: string; mail?: string; userPrincipalName?: string; department?: string; jobTitle?: string; accountEnabled?: boolean;
  manager?: { mail?: string; userPrincipalName?: string } };

export function mapMicrosoftUser(u: MUser): DirUser | null {
  const id = s(u.id);
  const upn = s(u.userPrincipalName);
  const email = mail(u.mail) ?? (upn && !upn.includes("#EXT#") ? mail(upn) : null);   // guests (#EXT#) are not employees
  if (!email || !id) return null;
  return { ext_id: id, email, name: s(u.displayName), department: s(u.department), title: s(u.jobTitle),
    manager_email: mail(u.manager?.mail) ?? mail(u.manager?.userPrincipalName), active: u.accountEnabled !== false };
}

export type Listed = { users: DirUser[]; complete: boolean };

async function getJson(f: FetchFn, url: string, token: string): Promise<unknown> {
  const r = await f(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "The directory refused access. Reconnect it (an administrator must allow read-only access to users)." : `The directory answered with an error (${r.status}).`);
  return r.json();
}

export async function listGoogleUsers(f: FetchFn, token: string, max = MAX_USERS): Promise<Listed> {
  const users: DirUser[] = [];
  let page = "";
  for (let i = 0; i < 40; i++) {
    const q = new URLSearchParams({ customer: "my_customer", maxResults: "500", orderBy: "email",
      fields: "nextPageToken,users(id,primaryEmail,name/fullName,suspended,archived,organizations(title,department,primary),relations(type,value))" });
    if (page) q.set("pageToken", page);
    const j = (await getJson(f, `https://admin.googleapis.com/admin/directory/v1/users?${q}`, token)) as { users?: GUser[]; nextPageToken?: string };
    for (const u of j.users ?? []) { const m = mapGoogleUser(u); if (m) users.push(m); }
    if (users.length > max) return { users: users.slice(0, max), complete: false };
    if (!j.nextPageToken) return { users, complete: true };
    page = j.nextPageToken;
  }
  return { users, complete: false };
}

export async function listMicrosoftUsers(f: FetchFn, token: string, max = MAX_USERS): Promise<Listed> {
  const users: DirUser[] = [];
  let url: string | null = "https://graph.microsoft.com/v1.0/users?$top=100&$select=id,displayName,mail,userPrincipalName,department,jobTitle,accountEnabled&$expand=manager($select=mail,userPrincipalName)";
  for (let i = 0; i < 80 && url; i++) {
    const j = (await getJson(f, url, token)) as { value?: MUser[]; "@odata.nextLink"?: string };
    for (const u of j.value ?? []) { const m = mapMicrosoftUser(u); if (m) users.push(m); }
    if (users.length > max) return { users: users.slice(0, max), complete: false };
    const next: string | undefined = j["@odata.nextLink"];
    if (!next) return { users, complete: true };
    if (!next.startsWith("https://graph.microsoft.com/")) throw new Error("Unexpected paging address from the directory.");   // never send the token elsewhere
    url = next;
  }
  return { users, complete: false };
}

// Exchanges the stored refresh token for a short-lived access token.
export async function refreshAccessToken(f: FetchFn, provider: "google" | "microsoft", refreshToken: string, cfg: { id: string; secret: string }): Promise<string> {
  const url = provider === "google" ? "https://oauth2.googleapis.com/token" : "https://login.microsoftonline.com/organizations/oauth2/v2.0/token";
  const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: cfg.id, client_secret: cfg.secret });
  if (provider === "microsoft") body.set("scope", MS_SCOPE);
  const r = await f(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body.toString() });
  const j = (await r.json()) as { access_token?: string };
  if (!r.ok || !j.access_token) throw new Error("The saved directory connection no longer works. Connect it again.");
  return j.access_token;
}

export function authorizeUrl(provider: "google" | "microsoft", clientId: string, redirect: string, state: string): string {
  if (provider === "google") {
    const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: "code", scope: GOOGLE_SCOPE, access_type: "offline", prompt: "consent", state });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  }
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: "code", response_mode: "query", scope: MS_SCOPE, prompt: "consent", state });
  return `https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?${q}`;
}
