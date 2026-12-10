import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { Section, Table, td, inputCls, labelCls, btnPrimary, btnDanger, btnQuiet, Status, Empty } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { CopyText } from "@/components/mail-copy";
import { saveProvider, disconnectProvider, removeSuppression } from "../actions";
import { isoFromNow } from "@/lib/clock";

export const metadata = { title: "Email sending" };
export const dynamic = "force-dynamic";
/* eslint-disable @typescript-eslint/no-explicit-any */

export default async function Sending() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const canEdit = ctx.isOwner || ctx.isDeskAdmin || ctx.it;
  if (!canEdit) return <p className="text-[13.5px] text-cx-text-2">Only the account owner or a desk admin can see the sending settings.</p>;
  const since = isoFromNow(-24 * 3600e3);
  const [{ data: p }, { data: recent }, { data: supp }, { count: notSent }, { count: queued }, { count: sent }] = await Promise.all([
    db.rpc("mail_provider_get", { p_org: ctx.org.id }),
    db.from("mail_outbox").select("id, created_at, template_key, email, status, last_error").eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(15),
    db.from("mail_suppression").select("id, email, reason, created_at").eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(50),
    db.from("mail_outbox").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id).eq("status", "not_sent"),
    db.from("mail_outbox").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id).eq("status", "queued"),
    db.from("mail_outbox").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id).eq("status", "sent").gte("sent_at", since),
  ]);
  const c = p?.connected ? p : null;
  const domain = String(c?.from_address ?? "").split("@")[1] ?? "yourdomain.edu";
  const kind: string = c?.kind ?? "resend";
  const hint = (k: string) => (c?.hints?.[k] ? `Saved (ends ${c.hints[k]}). Leave blank to keep.` : "");

  return (
    <div className="grid max-w-[900px] gap-4">
      <Section title="Sending email" desc="Off by default. Until you switch it on, replies and notices are shown to people in their request page, and agents see &quot;email not sent: sender off&quot; next to them. Nothing is ever shown as delivered when it was not.">
        <div className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-[13.5px] text-cx-text-2">
          <Status tone={c?.enabled ? "ok" : "off"}>{c?.enabled ? "Sending is on" : "Sending is off"}</Status>
          <span>Waiting to send: {queued ?? 0}</span><span>Not sent (sender off): {notSent ?? 0}</span><span>Sent in the last 24 hours: {sent ?? 0}</span>
          {c?.tested_at && <span>Last test: {c.tested_ok ? "worked" : "failed"}, {fmtWhen(c.tested_at)}</span>}
        </div>
        <ActionForm action={saveProvider} className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="kind" className={labelCls}>Provider</label>
            <select id="kind" name="kind" defaultValue={kind} className={inputCls}>
              <option value="resend">Resend</option><option value="ses">Amazon SES</option><option value="http">Your own relay (HTTPS)</option>
            </select>
            <p className="mt-1 text-[12.5px] text-cx-muted">Choose the one you use, save, then fill only its fields. Switching provider removes the old keys.</p></div>
          <div><label htmlFor="daily_cap" className={labelCls}>Most mails per day</label><input id="daily_cap" name="daily_cap" type="number" min={1} max={50000} defaultValue={c?.daily_cap ?? 500} className={inputCls} /></div>
          <div><label htmlFor="from_name" className={labelCls}>Sender name</label><input id="from_name" name="from_name" required maxLength={100} defaultValue={c?.from_name ?? `${ctx.org.name} Support`} className={inputCls} /></div>
          <div><label htmlFor="from_address" className={labelCls}>Sender address</label><input id="from_address" name="from_address" type="email" required defaultValue={c?.from_address ?? ""} placeholder="support@yourdomain.edu" className={inputCls} /></div>
          <div><label htmlFor="api_key" className={labelCls}>Resend API key</label><input id="api_key" name="api_key" type="password" autoComplete="off" className={inputCls} /><p className="mt-1 text-[12.5px] text-cx-muted">{hint("api_key")}</p></div>
          <div><label htmlFor="region" className={labelCls}>SES region (for example ap-south-1)</label><input id="region" name="region" defaultValue={c?.config?.region ?? ""} className={inputCls} /></div>
          <div><label htmlFor="access_key_id" className={labelCls}>SES access key id</label><input id="access_key_id" name="access_key_id" type="password" autoComplete="off" className={inputCls} /><p className="mt-1 text-[12.5px] text-cx-muted">{hint("access_key_id")}</p></div>
          <div><label htmlFor="secret_access_key" className={labelCls}>SES secret access key</label><input id="secret_access_key" name="secret_access_key" type="password" autoComplete="off" className={inputCls} /><p className="mt-1 text-[12.5px] text-cx-muted">{hint("secret_access_key")}</p></div>
          <div><label htmlFor="url" className={labelCls}>Relay address (https)</label><input id="url" name="url" defaultValue={c?.config?.url ?? ""} placeholder="https://mail.example.edu/send" className={inputCls} /></div>
          <div><label htmlFor="token" className={labelCls}>Relay token</label><input id="token" name="token" type="password" autoComplete="off" className={inputCls} /><p className="mt-1 text-[12.5px] text-cx-muted">{hint("token")}</p></div>
          <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2 sm:col-span-2"><input type="checkbox" name="domain_verified" defaultChecked={!!c?.domain_verified} className="h-4 w-4" /> The sending domain records below are published and confirmed by the provider.</label>
          <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2 sm:col-span-2"><input type="checkbox" name="enabled" defaultChecked={!!c?.enabled} className="h-4 w-4" /> Switch sending on (needs the box above).</label>
          <div className="flex gap-2 sm:col-span-2"><Submit className={btnPrimary} pending="Saving">Save</Submit></div>
        </ActionForm>
        {c && <ActionForm action={disconnectProvider} className="mt-3"><Submit className={btnDanger} pending="Removing">Disconnect and delete keys</Submit></ActionForm>}
        <p className="mt-3 text-[12.5px] text-cx-muted">Keys are stored encrypted and never shown again. Mail goes through your provider over HTTPS, so ordinary SMTP is not needed.</p>
      </Section>

      <Section title="Sending domain records" desc="Publish these in your domain&apos;s DNS so your mail is trusted. Your provider shows the exact signature (DKIM) values for your domain: copy those as they are.">
        <ul className="grid gap-3 text-[13.5px] text-cx-text-2">
          <li><span className="font-medium text-cx-text">SPF</span> (TXT on <code>{domain}</code>): {kind === "ses" ? <CopyText text="v=spf1 include:amazonses.com ~all" /> : <span>use the include value your provider shows, for example <CopyText text="v=spf1 include:amazonses.com ~all" /></span>}. If you already have an SPF record, add the include to it instead of making a second one.</li>
          <li><span className="font-medium text-cx-text">DKIM</span>: the provider gives two or three CNAME or TXT records. Publish them exactly.</li>
          <li><span className="font-medium text-cx-text">DMARC</span> (TXT on <code>_dmarc.{domain}</code>): <CopyText text={`v=DMARC1; p=none; rua=mailto:${c?.from_address ?? "support@" + domain}`} /> Start with p=none, then tighten after a few weeks.</li>
        </ul>
        <p className="mt-3 text-[13px] text-cx-text-2">Replies go to a personal reply address at {c?.reply_domain ?? "mail.campustwin.org"}, so answers land back in the right request.</p>
      </Section>

      {/* who was mailed (people's addresses): not for the IT coordinator alone (0976) */}
      {!ctx.itOnly && <>
      <Section title="Recent mail" flush>
        {(recent ?? []).length === 0 ? <Empty>Nothing yet.</Empty> : (
          <Table head={[{ label: "When" }, { label: "Kind" }, { label: "To" }, { label: "Result" }]}>
            {(recent ?? []).map((r: any) => (
              <tr key={r.id}><td className={td}>{fmtWhen(r.created_at)}</td><td className={td}>{r.template_key}</td><td className={td}>{r.email}</td>
                <td className={td}><Status tone={r.status === "sent" ? "ok" : r.status === "failed" ? "bad" : r.status === "queued" || r.status === "sending" ? "warn" : "off"}>{r.status === "not_sent" ? "Not sent: sender off" : r.status === "suppressed" ? "Not sent: address blocked" : r.status === "sent" ? "Sent" : r.status === "failed" ? `Failed${r.last_error ? ": " + String(r.last_error).slice(0, 60) : ""}` : "Waiting"}</Status></td></tr>
            ))}
          </Table>
        )}
      </Section>

      <Section title="Addresses we no longer send to" desc="Added automatically after a hard bounce or complaint." flush>
        {(supp ?? []).length === 0 ? <Empty>None.</Empty> : (
          <Table head={[{ label: "Address" }, { label: "Why" }, { label: "Since" }, { label: "", right: true }]}>
            {(supp ?? []).map((s: any) => (
              <tr key={s.id}><td className={td}>{s.email}</td><td className={td}>{s.reason === "hard_bounce" ? "Address does not exist" : s.reason === "complaint" ? "Marked as spam" : "Added by hand"}</td><td className={td}>{fmtWhen(s.created_at)}</td>
                <td className={`${td} text-right`}><ActionForm action={removeSuppression}><input type="hidden" name="id" value={s.id} /><Submit className={btnQuiet}>Allow again</Submit></ActionForm></td></tr>
            ))}
          </Table>
        )}
      </Section>
      </>}
    </div>
  );
}
