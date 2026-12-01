import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { Section, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, Status, Empty } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { CopyText } from "@/components/mail-copy";
import { addAlias, setAlias, saveMailSettings, addListEntry, removeListEntry } from "./actions";

export const metadata = { title: "Email" };
export const dynamic = "force-dynamic";
/* eslint-disable @typescript-eslint/no-explicit-any */

const DOMAIN = "mail.campustwin.org";

export default async function EmailSettings() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const canEdit = ctx.isOwner || ctx.isDeskAdmin;
  const [{ data: st }, { data: ms }, { data: aliases }, { data: teams }, { data: types }, { data: lists }] = await Promise.all([
    db.from("settings").select("public_code").eq("org_id", ctx.org.id).maybeSingle(),
    db.from("mail_settings").select("*").eq("org_id", ctx.org.id).maybeSingle(),
    db.from("mail_alias").select("id, local_part, label, team_id, type_id, confidential, enabled").eq("org_id", ctx.org.id).order("local_part"),
    db.from("team_unit").select("id, name").eq("org_id", ctx.org.id).order("name"),
    db.from("ticket_type").select("id, name").eq("org_id", ctx.org.id).order("name"),
    db.from("mail_block").select("id, kind, match_type, value, reason").eq("org_id", ctx.org.id).order("kind").order("value"),
  ]);
  const teamName = new Map<number, string>((teams ?? []).map((t: any) => [t.id, t.name]));
  const typeName = new Map<number, string>((types ?? []).map((t: any) => [t.id, t.name]));
  const main = st?.public_code ? `${st.public_code}@${DOMAIN}` : null;
  const s = ms ?? { hourly_cap: 20, keep_raw_days: 90, send_ack: true, last_received_at: null };

  return (
    <div className="grid max-w-[900px] gap-4">
      <Section title="Where your email arrives" desc="Mail forwarded to these addresses becomes a request. Only people who write in can add to their own request; replies from anyone else are held for review.">
        <dl className="grid gap-2 text-[13.5px]">
          <div className="flex flex-wrap items-center gap-2"><dt className="w-40 text-cx-muted">Main address</dt><dd>{main ? <CopyText text={main} label="main address" /> : "Set up the help desk first."}</dd></div>
          <div className="flex flex-wrap items-center gap-2"><dt className="w-40 text-cx-muted">Last mail received</dt><dd className="text-cx-text-2">{s.last_received_at ? fmtWhen(s.last_received_at) : "Nothing yet. Forward a test email once forwarding is set up."}</dd></div>
        </dl>
      </Section>

      <Section title="Office addresses" desc="One address per office, so mail lands in the right queue. Example: registrar@, examcell@, hostel@. Forward each office's own address to its Eternity address below." flush>
        {(aliases ?? []).length === 0 ? <Empty>No office addresses yet. The main address above works on its own.</Empty> : (
          <Table head={[{ label: "Address" }, { label: "Office" }, { label: "Queue" }, { label: "Request type" }, { label: "Status" }, { label: "", right: true }]}>
            {(aliases ?? []).map((a: any) => (
              <tr key={a.id}>
                <td className={td}><CopyText text={`${a.local_part}@${DOMAIN}`} /></td>
                <td className={td}>{a.label || "-"}{a.confidential && <span className="ml-2 text-[12.5px] text-cx-muted">confidential</span>}</td>
                <td className={td}>{a.team_id ? teamName.get(a.team_id) ?? "-" : "-"}</td>
                <td className={td}>{a.type_id ? typeName.get(a.type_id) ?? "-" : "-"}</td>
                <td className={td}><Status tone={a.enabled ? "ok" : "off"}>{a.enabled ? "On" : "Off"}</Status></td>
                <td className={`${td} text-right`}>
                  {canEdit && (
                    <span className="inline-flex items-center gap-3">
                      <ActionForm action={setAlias}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="enabled" value={a.enabled ? "0" : "1"} /><Submit className={btnQuiet}>{a.enabled ? "Turn off" : "Turn on"}</Submit></ActionForm>
                      <ActionForm action={setAlias}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="remove" value="1" /><Submit className={btnQuiet}>Remove</Submit></ActionForm>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
        {canEdit && (
          <ActionForm action={addAlias} reset className="grid gap-3 border-t border-cx-line p-5 sm:grid-cols-2">
            <div><label htmlFor="local_part" className={labelCls}>Address name</label><input id="local_part" name="local_part" required maxLength={40} placeholder="registrar" className={inputCls} /></div>
            <div><label htmlFor="label" className={labelCls}>Office</label><input id="label" name="label" maxLength={120} placeholder="Registrar office" className={inputCls} /></div>
            <div><label htmlFor="team_id" className={labelCls}>Send to queue</label>
              <select id="team_id" name="team_id" className={inputCls} defaultValue=""><option value="">Default routing</option>{(teams ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
            <div><label htmlFor="type_id" className={labelCls}>Request type</label>
              <select id="type_id" name="type_id" className={inputCls} defaultValue=""><option value="">No type</option>{(types ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2 sm:col-span-2"><input type="checkbox" name="confidential" className="h-4 w-4" /> Confidential address: every mail becomes a confidential case, visible only to the people named on it (use for a committee or cell).</label>
            <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Adding">Add address</Submit></div>
          </ActionForm>
        )}
      </Section>

      <Section title="Set up forwarding" desc="You keep your own address. Your mail system forwards a copy to the Eternity address, and keeps its own copy too.">
        <div className="grid gap-3 text-[13.5px] text-cx-text-2">
          <details className="rounded-md border border-cx-line p-3" open>
            <summary className="cursor-pointer font-medium text-cx-text">Google Workspace</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>Open the Google Admin console, then Apps, Google Workspace, Gmail, Routing.</li>
              <li>Add a setting for mail to support@ your domain (use the address your people write to), and choose to also deliver to the Eternity address shown above.</li>
              <li>Or, for one mailbox: Gmail, Settings, Forwarding and POP/IMAP, add the Eternity address and choose to keep Gmail's copy.</li>
              <li>Google sends a confirmation email to the Eternity address. It shows up under Mail review or as a new request: open it and copy the confirmation code or link.</li>
            </ol>
          </details>
          <details className="rounded-md border border-cx-line p-3">
            <summary className="cursor-pointer font-medium text-cx-text">Microsoft 365</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>Open the Exchange admin centre, then Recipients, Mailboxes (a shared mailbox such as support@ works well).</li>
              <li>Choose the mailbox, Manage mail flow settings, Email forwarding, and enter the Eternity address. Tick the box to keep a copy in the mailbox.</li>
              <li>Microsoft blocks forwarding to outside addresses by default. In the Microsoft Defender portal, open the outbound spam policy and allow automatic forwarding.</li>
              <li>A mail flow rule that adds the Eternity address as a recipient also works.</li>
            </ol>
          </details>
          <details className="rounded-md border border-cx-line p-3">
            <summary className="cursor-pointer font-medium text-cx-text">cPanel and other hosts</summary>
            <p className="mt-2">Open Forwarders (or the host&apos;s equivalent), add a forwarder from your address to the Eternity address, and keep a copy in the original mailbox.</p>
          </details>
          <p className="text-[12.5px] text-cx-muted">Menu names change from time to time; check them against your provider&apos;s current help. Forwarding can break the sender check (SPF). Desk judges mail by the signature (DKIM) first, so forwarded mail is still accepted; mail that fails both is held for review. We never take over your own mail records.</p>
        </div>
      </Section>

      <Section title="Rules for incoming mail">
        {canEdit ? (
          <ActionForm action={saveMailSettings} className="grid gap-3 sm:grid-cols-3">
            <div><label htmlFor="hourly_cap" className={labelCls}>Mails per sender per hour</label><input id="hourly_cap" name="hourly_cap" type="number" min={1} max={500} defaultValue={s.hourly_cap} className={inputCls} /></div>
            <div><label htmlFor="keep_raw_days" className={labelCls}>Keep original emails (days)</label><input id="keep_raw_days" name="keep_raw_days" type="number" min={7} max={365} defaultValue={s.keep_raw_days} className={inputCls} /></div>
            <label className="flex items-end gap-2 pb-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="send_ack" defaultChecked={s.send_ack} className="h-4 w-4" /> Send an acknowledgement</label>
            <div className="sm:col-span-3"><Submit className={btnPrimary} pending="Saving">Save</Submit></div>
          </ActionForm>
        ) : <p className="text-[13.5px] text-cx-text-2">Only the account owner or a desk admin can change these.</p>}
        <p className="mt-3 text-[12.5px] text-cx-muted">Mail from machines (automatic replies, bounces, newsletters) is ignored. Mail that fails the sender checks, looks forged, is spam or comes too often is held in Mail review, never deleted.</p>
      </Section>

      <Section title="Allow and block lists" desc="Allowed senders skip the sender checks. Blocked senders are stopped." flush>
        {(lists ?? []).length === 0 ? <Empty>No entries.</Empty> : (
          <Table head={[{ label: "List" }, { label: "Sender or domain" }, { label: "Note" }, { label: "", right: true }]}>
            {(lists ?? []).map((l: any) => (
              <tr key={l.id}>
                <td className={td}>{l.kind === "allow" ? "Allow" : "Block"}</td>
                <td className={td}>{l.match_type === "domain" ? "@" : ""}{l.value}</td>
                <td className={td}>{l.reason ?? ""}</td>
                <td className={`${td} text-right`}>{canEdit && <ActionForm action={removeListEntry}><input type="hidden" name="id" value={l.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm>}</td>
              </tr>
            ))}
          </Table>
        )}
        {canEdit && (
          <ActionForm action={addListEntry} reset className="grid gap-3 border-t border-cx-line p-5 sm:grid-cols-[120px_1fr_1fr_auto] sm:items-end">
            <div><label htmlFor="kind" className={labelCls}>List</label><select id="kind" name="kind" className={inputCls}><option value="block">Block</option><option value="allow">Allow</option></select></div>
            <div><label htmlFor="value" className={labelCls}>Email or domain</label><input id="value" name="value" required placeholder="name@example.com or example.com" className={inputCls} /></div>
            <div><label htmlFor="reason" className={labelCls}>Note (optional)</label><input id="reason" name="reason" maxLength={200} className={inputCls} /></div>
            <Submit className={btnGhost} pending="Adding">Add</Submit>
          </ActionForm>
        )}
      </Section>
    </div>
  );
}
