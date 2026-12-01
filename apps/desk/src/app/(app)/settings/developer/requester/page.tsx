import { requireOwnerOrAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { Section, Table, td, Empty, Status, btnGhost, btnPrimary, btnQuiet, inputCls, labelCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { RevealForm } from "../dev-forms";
import { createRequesterKey, revokeRequesterKey, saveEmbed } from "../../config-actions";

export const metadata = { title: "Requester API" };
type K = { id: number; name: string; key_hint: string; ip_allow: string[] | null; expires_at: string | null; revoked_at: string | null; rate_limit: number; last_used_at: string | null; last_ip: string | null };
const code = "overflow-x-auto rounded-md border border-cx-line bg-cx-raised p-3 text-[12.5px] leading-5 text-cx-text";

// Keys for a product that already knows who its users are (for example the school's own dashboard) so they can raise and follow
// requests here without signing in to Desk. Server to server only: never put a key in a web page or an app.
export default async function RequesterApi() {
  const ctx = await requireOwnerOrAdmin();
  const db = loose(ctx.db);
  const [{ data: keys }, { data: s }] = await Promise.all([db.rpc("requester_key_list", { p_org: ctx.org.id }), db.from("settings").select("portal_origins, reopen_days").eq("org_id", ctx.org.id).single()]);
  return (
    <div className="space-y-4">
      <Section title="Requester keys" desc="Shown once when made. Each call is signed, so a copied request cannot be replayed or changed.">
        {((keys ?? []) as K[]).length === 0 ? <Empty>No keys yet.</Empty> : (
          <Table head={[{ label: "Name" }, { label: "Limits" }, { label: "Last used" }, { label: "" }]}>
            {((keys ?? []) as K[]).map((k) => {
              const dead = !!k.revoked_at || (k.expires_at && new Date(k.expires_at) < new Date());
              return (
                <tr key={k.id}>
                  <td className={td}>{k.name}<div className="font-mono text-[12px] text-cx-muted">Key id {k.id}, secret {k.key_hint}</div></td>
                  <td className={td}><div className="text-[12.5px]">{k.ip_allow?.length ? `From ${k.ip_allow.join(", ")}` : "Any address"}</div><div className="text-[12.5px] text-cx-muted">{k.expires_at ? `Expires ${fmtWhen(k.expires_at)}` : "No expiry"}, {k.rate_limit} a minute</div></td>
                  <td className={td}>{k.last_used_at ? `${fmtWhen(k.last_used_at)}${k.last_ip ? ` from ${k.last_ip}` : ""}` : "Never"}</td>
                  <td className={`${td} text-right`}>{dead ? <Status tone="off">{k.revoked_at ? "Revoked" : "Expired"}</Status> : <ActionForm action={revokeRequesterKey} className="inline"><input type="hidden" name="id" value={k.id} /><button className={btnQuiet}>Revoke</button></ActionForm>}</td>
                </tr>
              );
            })}
          </Table>
        )}
        <RevealForm action={createRequesterKey} className="mt-4 grid gap-3 border-t border-cx-line pt-4 sm:grid-cols-4" button="Create key" buttonClass={btnPrimary} pending="Creating">
          <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={80} placeholder="Student dashboard" className={inputCls} /></div>
          <div><label htmlFor="ips" className={labelCls}>Only from addresses (optional)</label><input id="ips" name="ips" placeholder="203.0.113.0/24" className={inputCls} /></div>
          <div><label htmlFor="days" className={labelCls}>Expires after (days, 0 = never)</label><input id="days" name="days" type="number" min={0} max={730} defaultValue={365} className={inputCls} /></div>
          <div><label htmlFor="rate" className={labelCls}>Calls a minute</label><input id="rate" name="rate" type="number" min={10} max={3000} defaultValue={120} className={inputCls} /></div>
        </RevealForm>
      </Section>

      <Section title="Reopening and embedding" desc="How long after resolving a request can still be reopened, and which of your websites may show the tracking page inside a frame (none by default).">
        <ActionForm action={saveEmbed} className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor="reopen_days" className={labelCls}>Reopen window (days, 0 = off)</label><input id="reopen_days" name="reopen_days" type="number" min={0} max={90} defaultValue={s?.reopen_days ?? 7} className={inputCls} /></div>
          <div className="sm:col-span-2"><label htmlFor="origins" className={labelCls}>Websites allowed to embed (one per line, https only)</label><textarea id="origins" name="origins" rows={2} defaultValue={((s?.portal_origins ?? []) as string[]).join("\n")} className={inputCls} /></div>
          <div><Submit className={btnGhost}>Save</Submit></div>
        </ActionForm>
      </Section>

      <Section title="How to call it" desc="Base address: /api/requester/v1. Every call is made by your server, never by a browser.">
        <div className="space-y-3 text-[13.5px] leading-6 text-cx-text-2">
          <p>The key looks like <span className="font-mono">drk_12.0f3a...</span>. The part before the dot gives the key id (12); the part after is the secret. Your server signs each request with <b>HMAC-SHA256</b> using <span className="font-mono">sha256hex(secret)</span> as the key, and sends three headers:</p>
          <pre className={code}>{`X-Desk-Key: 12
X-Desk-Timestamp: <unix seconds, within 5 minutes of now>
X-Desk-Signature: hex(hmac_sha256(key = sha256hex(secret),
    data = timestamp + "\\n" + METHOD + "\\n" + path + "\\n" + sorted-query + "\\n" + sha256hex(raw body)))`}</pre>
          <p>The path is the full path, for example <span className="font-mono">/api/requester/v1/tickets</span>. The query is the sorted <span className="font-mono">name=value</span> pairs joined with &amp;, each URL-encoded. The body is empty for GET. Every POST also needs an <span className="font-mono">Idempotency-Key</span> header; repeating it returns the first answer.</p>
          <pre className={code}>{`GET  /types?audience=student            the public request types and their forms
POST /tickets                            {type_id, subject, description, answers, anonymous,
                                          requester:{person_ref, name, email, kind}, attachments:[{key,name}]}
GET  /tickets?person_ref=S-1042          that person's requests (reference, status, expected date)
GET  /tickets/MIT-26-0000018?person_ref=S-1042     one request: timeline, public messages, files
POST /tickets/<ref>/reply                {person_ref, body, attachments}
POST /tickets/<ref>/reopen               {person_ref, reason}
POST /tickets/<ref>/csat                 {person_ref, score, comment}
GET  /tickets/<ref>/files/<id>?person_ref=...      a two-minute download address
POST /uploads/presign                    {person_ref, name, size, type, type_id}  then PUT the file, then
POST /uploads/confirm                    {key}`}</pre>
          <p>You tell us who the person is (<span className="font-mono">person_ref</span>, and optionally a verified <span className="font-mono">email</span>); we trust the signed call, never a browser. A person sees only requests created with their person_ref. Internal notes, the assignee and confidential case content are never returned.</p>
        </div>
      </Section>
    </div>
  );
}
