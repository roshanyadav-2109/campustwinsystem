import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { Section, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, Status, Empty } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { CopyText } from "@/components/mail-copy";
import { addAlias, setAlias, editAlias, setupStandard, saveMailSettings, saveOfficialDomains, addListEntry, removeListEntry } from "./actions";

export const metadata = { title: "Email" };
export const dynamic = "force-dynamic";
/* eslint-disable @typescript-eslint/no-explicit-any */

const DOMAIN = "mail.campustwin.org";

function ForwardSteps({ from, to }: { from: string | null; to: string }) {
  const src = from || "your own address (for example office@yourcollege.edu)";
  return (
    <div className="grid gap-2 text-[13px] text-cx-text-2">
      <p>Forward <span className="font-medium text-cx-text">{src}</span> to <span className="font-medium text-cx-text">{to}</span>. Keep a copy in your own mailbox.</p>
      <details className="rounded-md border border-cx-line p-3">
        <summary className="cursor-pointer font-medium text-cx-text">Google Workspace steps</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Google Admin console, Apps, Google Workspace, Gmail, Routing, Add another rule.</li>
          <li>Envelope recipient: {from || "your address"}. Add more recipients: {to}. Save.</li>
          <li>Or, for one mailbox: Gmail, Settings, Forwarding and POP/IMAP, add {to}, and keep Gmail&apos;s copy.</li>
          <li>Google mails a confirmation code to {to}. It appears in Mail review: open it and copy the code.</li>
        </ol>
      </details>
      <details className="rounded-md border border-cx-line p-3">
        <summary className="cursor-pointer font-medium text-cx-text">Microsoft 365 steps</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Exchange admin centre, Recipients, Mailboxes (or Shared mailboxes), choose {from || "the mailbox"}.</li>
          <li>Manage mail flow settings, Email forwarding, forward to {to}, and keep a copy in the mailbox.</li>
          <li>Outside forwarding is blocked by default: allow automatic forwarding in the Microsoft Defender outbound spam policy.</li>
        </ol>
      </details>
    </div>
  );
}

export default async function EmailSettings() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const canEdit = ctx.isOwner || ctx.isDeskAdmin || ctx.it;
  const [{ data: st }, { data: od }, { data: ms }, { data: aliases }, { data: teams }, { data: types }, { data: lists }] = await Promise.all([
    db.from("settings").select("public_code").eq("org_id", ctx.org.id).maybeSingle(),
    (ctx.db as any).schema("public").rpc("desk_official_domains", { p_org: ctx.org.id }),
    db.from("mail_settings").select("*").eq("org_id", ctx.org.id).maybeSingle(),
    db.from("mail_alias").select("id, local_part, label, team_id, type_id, staff_type_id, confidential, enabled, purpose, standard, smart, default_priority, forward_from").eq("org_id", ctx.org.id).order("standard", { ascending: false }).order("local_part"),
    db.from("team_unit").select("id, name").eq("org_id", ctx.org.id).order("name"),
    db.from("ticket_type").select("id, name").eq("org_id", ctx.org.id).order("name"),
    db.from("mail_block").select("id, kind, match_type, value, reason").eq("org_id", ctx.org.id).order("kind").order("value"),
  ]);
  const teamName = new Map<number, string>((teams ?? []).map((t: any) => [t.id, t.name]));
  const typeName = new Map<number, string>((types ?? []).map((t: any) => [t.id, t.name]));
  const main = st?.public_code ? `${st.public_code}@${DOMAIN}` : null;
  const standardCount = (aliases ?? []).filter((a: any) => a.standard).length;
  const s = ms ?? { hourly_cap: 20, keep_raw_days: 90, send_ack: true, last_received_at: null };

  return (
    <div className="grid max-w-[900px] gap-4">
      <Section title="Where your email arrives" desc="Mail forwarded to these addresses becomes a request. Only people who write in can add to their own request; replies from anyone else are held for review.">
        <dl className="grid gap-2 text-[13.5px]">
          <div className="flex flex-wrap items-center gap-2"><dt className="w-40 text-cx-muted">Main address</dt><dd>{main ? <CopyText text={main} label="main address" /> : "Set up the help desk first."}</dd></div>
          <div className="flex flex-wrap items-center gap-2"><dt className="w-40 text-cx-muted">Last mail received</dt><dd className="text-cx-text-2">{s.last_received_at ? fmtWhen(s.last_received_at) : "Nothing yet. Forward a test email once forwarding is set up."}</dd></div>
        </dl>
      </Section>

      <Section title="Addresses by purpose" desc="Each address has its own queue, request type, priority and visibility, so mail is sorted before anyone opens it. Your institution keeps its own addresses (finance@yourcollege.edu) and forwards them to the matching address here." flush>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-3 border-b border-cx-line px-5 py-3">
            <ActionForm action={setupStandard}><Submit className={standardCount ? btnGhost : btnPrimary} pending="Setting up">{standardCount ? "Add any missing standard addresses" : "Set up standard addresses"}</Submit></ActionForm>
            <span className="text-[12.5px] text-cx-muted">Creates support, academic, administration, finance, HR, IT, exams, admissions, hostel, transport, library, registrar and the confidential grievance, Internal Committee, anti-ragging and SC/ST addresses, with their queues, request types and keyword rules. Nothing is sent. Safe to run again.</span>
          </div>
        )}
        {(aliases ?? []).length === 0 ? <Empty>No addresses yet. The main address above works on its own.</Empty> : (
          <ul className="divide-y divide-cx-line">
            {(aliases ?? []).map((a: any) => {
              const to = `${a.local_part}@${DOMAIN}`;
              return (
                <li key={a.id}>
                  <details className="group">
                    <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-[13.5px] hover:bg-cx-raised">
                      <span className="min-w-[260px] font-medium text-cx-text">{to}</span>
                      <span className="text-cx-text-2">{a.label || "-"}</span>
                      <span className="text-cx-muted">{a.team_id ? teamName.get(a.team_id) ?? "" : "No queue"}{a.type_id ? `, ${typeName.get(a.type_id) ?? ""}` : ""}</span>
                      {a.confidential && <span className="text-[12.5px] text-cx-muted">confidential</span>}
                      {a.smart && <span className="text-[12.5px] text-cx-muted">sorted by keywords</span>}
                      <span className="ml-auto"><Status tone={a.enabled ? "ok" : "off"}>{a.enabled ? "On" : "Off"}</Status></span>
                    </summary>
                    <div className="grid gap-4 border-t border-cx-line bg-cx-raised/40 px-5 py-4">
                      <div className="flex flex-wrap items-center gap-3 text-[13.5px]"><span className="text-cx-muted">Forward to</span><CopyText text={to} label="address" /></div>
                      <ForwardSteps from={a.forward_from} to={to} />
                      {canEdit && (
                        <>
                          <ActionForm action={editAlias} className="grid gap-3 sm:grid-cols-2">
                            <input type="hidden" name="id" value={a.id} />
                            <div><label className={labelCls}>Office name</label><input name="label" defaultValue={a.label ?? ""} maxLength={120} className={inputCls} /></div>
                            <div><label className={labelCls}>Address name (before the @)</label><input name="local_part" defaultValue={a.local_part} required maxLength={40} className={inputCls} /></div>
                            <div><label className={labelCls}>Owner queue</label>
                              <select name="team_id" defaultValue={a.team_id ?? ""} className={inputCls}><option value="">Default routing</option>{(teams ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
                            <div><label className={labelCls}>Request type</label>
                              <select name="type_id" defaultValue={a.type_id ?? ""} className={inputCls}><option value="">No type</option>{(types ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
                            <div><label className={labelCls}>Request type when a staff member writes</label>
                              <select name="staff_type_id" defaultValue={a.staff_type_id ?? ""} className={inputCls}><option value="">Same as above</option>{(types ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
                            <div><label className={labelCls}>Default priority</label>
                              <select name="default_priority" defaultValue={a.default_priority ?? ""} className={inputCls}><option value="">From the request type</option><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></div>
                            <div className="sm:col-span-2"><label className={labelCls}>Your own address that forwards here (optional, used in the steps above)</label><input name="forward_from" type="email" defaultValue={a.forward_from ?? ""} maxLength={254} placeholder="finance@yourcollege.edu" className={inputCls} /></div>
                            {a.confidential
                              ? <p className="text-[12.5px] text-cx-muted sm:col-span-2">Confidential address: every mail becomes a confidential case, visible only to the people named on it. It is never sorted by keywords.</p>
                              : <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2 sm:col-span-2"><input type="checkbox" name="smart" defaultChecked={a.smart} className="h-4 w-4" /> Sort mail on this address by the keyword rules (for a general address)</label>}
                            <div className="flex items-center gap-4 sm:col-span-2"><Submit className={btnPrimary} pending="Saving">Save address</Submit></div>
                          </ActionForm>
                          <div className="flex items-center gap-4">
                            <ActionForm action={setAlias}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="enabled" value={a.enabled ? "0" : "1"} /><Submit className={btnQuiet}>{a.enabled ? "Turn off" : "Turn on"}</Submit></ActionForm>
                            <ActionForm action={setAlias}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="remove" value="1" /><Submit className={btnQuiet}>Remove</Submit></ActionForm>
                          </div>
                        </>
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
        {canEdit && (
          <ActionForm action={addAlias} reset className="grid gap-3 border-t border-cx-line p-5 sm:grid-cols-2">
            <p className="text-[13.5px] font-medium text-cx-text sm:col-span-2">Add your own address</p>
            <div><label htmlFor="local_part" className={labelCls}>Address name</label><input id="local_part" name="local_part" required maxLength={40} placeholder="scholarships" className={inputCls} /></div>
            <div><label htmlFor="label" className={labelCls}>Office</label><input id="label" name="label" maxLength={120} placeholder="Scholarship office" className={inputCls} /></div>
            <div><label htmlFor="team_id" className={labelCls}>Send to queue</label>
              <select id="team_id" name="team_id" className={inputCls} defaultValue=""><option value="">Default routing</option>{(teams ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
            <div><label htmlFor="type_id" className={labelCls}>Request type</label>
              <select id="type_id" name="type_id" className={inputCls} defaultValue=""><option value="">No type</option>{(types ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
            <div><label htmlFor="default_priority" className={labelCls}>Default priority</label>
              <select id="default_priority" name="default_priority" className={inputCls} defaultValue=""><option value="">From the request type</option><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></div>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2 sm:self-end sm:pb-2"><input type="checkbox" name="confidential" className="h-4 w-4" /> Confidential address (committee or cell)</label>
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
              <li>Or, for one mailbox: Gmail, Settings, Forwarding and POP/IMAP, add the Eternity address and choose to keep Gmail&apos;s copy.</li>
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

      <Section title="Official email domains" desc="Your own mail domains, for example college.edu and students.college.edu. When an email request comes from an exact address on one of these, the person sees it under My requests in CampusTwin once they sign in with that address. Gmail, Yahoo, Outlook and other public domains cannot be added: those requests stay here, and the sender gets normal email replies. This is the institution's one list, shared by every Eternity product: office staff and wardens must sign in with an address on it.">
        {canEdit ? (
          <ActionForm action={saveOfficialDomains} className="grid gap-3">
            <div><label htmlFor="domains" className={labelCls}>Domains, one on each line <span className="text-red-600">*</span></label>
              <textarea id="domains" name="domains" rows={4} defaultValue={((od as any)?.domains ?? []).join("\n")} className={inputCls} placeholder="college.edu" /></div>
            <div><Submit className={btnPrimary} pending="Saving">Save</Submit></div>
          </ActionForm>
        ) : <p className="text-[13.5px] text-cx-text-2">{((od as any)?.domains ?? []).join(", ") || "None added."} Only the main admin, the IT coordinator or a desk admin can change this.</p>}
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

      {/* people's email addresses: not for the IT coordinator alone (0976) */}
      {!ctx.itOnly && <Section title="Allow and block lists" desc="Allowed senders skip the sender checks. Blocked senders are stopped." flush>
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
      </Section>}
    </div>
  );
}
