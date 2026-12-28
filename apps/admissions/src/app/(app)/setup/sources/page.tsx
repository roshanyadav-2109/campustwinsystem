import { PhoneSources } from "@/phone/setup/sources";
import { onPhone } from "@/phone/on-phone";
import { headers } from "next/headers";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { sourcesOf } from "@/lib/data";
import { funnelOf } from "@/lib/funnel";
import { SourceMark } from "@/components/dash/marks";
import { SOURCE_KINDS, SOURCE_KIND_NAME, type Source } from "@/lib/leads";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, inputCls, labelCls, btnPrimary, btnQuiet } from "@/components/ui";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { saveSource, newSourceKey } from "../actions";

export const metadata = { title: "Sources and campaigns" };
export const dynamic = "force-dynamic";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

function Fields({ s }: { s?: Source }) {
  const k = s ? `-${s.id}` : "";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {s && <input type="hidden" name="id" value={s.id} />}
      <div><label htmlFor={`name${k}`} className={labelCls}>Name<Req /></label><input id={`name${k}`} name="name" required maxLength={80} defaultValue={s?.name ?? ""} placeholder="Jaipur education fair" className={inputCls} /></div>
      <div><label htmlFor={`kind${k}`} className={labelCls}>Kind</label>
        <select id={`kind${k}`} name="kind" defaultValue={s?.kind ?? "other"} className={inputCls}>{SOURCE_KINDS.filter(([v]) => v !== "legacy").map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor={`camp${k}`} className={labelCls}>Campaign</label><input id={`camp${k}`} name="campaign" maxLength={120} defaultValue={s?.campaign ?? ""} placeholder="B.Tech 2027 search ads" className={inputCls} /></div>
      <div><label htmlFor={`cost${k}`} className={labelCls}>Money spent (₹)</label><input id={`cost${k}`} name="cost" type="number" min={0} step={1} defaultValue={s?.cost ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`us${k}`} className={labelCls}>Link tag: source</label><input id={`us${k}`} name="utm_source" maxLength={80} defaultValue={s?.utm_source ?? ""} placeholder="google" className={inputCls} /></div>
      <div><label htmlFor={`um${k}`} className={labelCls}>Link tag: medium</label><input id={`um${k}`} name="utm_medium" maxLength={80} defaultValue={s?.utm_medium ?? ""} placeholder="cpc" className={inputCls} /></div>
      <div><label htmlFor={`uc${k}`} className={labelCls}>Link tag: campaign</label><input id={`uc${k}`} name="utm_campaign" maxLength={120} defaultValue={s?.utm_campaign ?? ""} className={inputCls} /></div>
      <div className="grid grid-cols-2 gap-3 sm:col-span-2">
        <div><label htmlFor={`st${k}`} className={labelCls}>From</label><input id={`st${k}`} name="starts_on" type="date" defaultValue={s?.starts_on ?? ""} className={inputCls} /></div>
        <div><label htmlFor={`en${k}`} className={labelCls}>To</label><input id={`en${k}`} name="ends_on" type="date" defaultValue={s?.ends_on ?? ""} className={inputCls} /></div>
      </div>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="is_active" defaultChecked={s ? s.is_active : true} className="h-4 w-4 accent-cx-text" /> In use</label>
    </div>
  );
}

// Where enquiries come from. Each source has its own key: a landing page link (the enquiry form tagged with this source) and a lead
// feed address for Google / Meta lead forms, aggregators or a landing-page builder.
export default async function Sources() {
  const ctx = await requireHead();
  const [list, { data: keys }, f, h] = await Promise.all([sourcesOf(ctx), loose(ctx.db).rpc("source_keys", { p_org: ctx.org.id }), funnelOf(ctx), headers()]);
  const key = new Map(((keys ?? []) as { id: number; intake_key: string }[]).map((x) => [x.id, x.intake_key]));
  const leads = new Map((f?.sources ?? []).map((s) => [s.name, s.leads]));
  const most = Math.max(1, ...list.map((s) => leads.get(s.name) ?? 0));
  const origin = `https://${h.get("host") ?? ""}`;
  const phone = await onPhone();
  const sheet = (s: Source) => (
    <>
                      {ctx.publicCode && key.get(s.id) && (
                        <details className="mb-5 rounded-md bg-[#f2f5ff] px-4 py-3">
                          <summary className="cursor-pointer text-[13.5px] font-medium text-cx-link">Show links</summary>
                          <p className={`${labelCls} mt-3`}>Link to the enquiry form</p>
                          <input readOnly aria-label="Landing page link" value={`${origin}/enquire/${ctx.publicCode}?src=${key.get(s.id)}`} className={`${inputCls} text-[12px]`} />
                          <p className={`${labelCls} mt-3`}>Lead feed address, with the header x-source-key</p>
                          <input readOnly aria-label="Lead feed address" value={`${origin}/api/leads`} className={`${inputCls} text-[12px]`} />
                          <input readOnly aria-label="Source key" value={key.get(s.id)} className={`${inputCls} mt-2 font-mono text-[12px]`} />
                          <ActionForm action={newSourceKey} className="mt-2"><input type="hidden" name="id" value={s.id} /><Submit className={btnQuiet} pending="Making">Make a new key (the old links stop working)</Submit></ActionForm>
                        </details>
                      )}
                      <ActionForm action={saveSource} className="space-y-4"><Fields s={s} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
    </>
  );
  return (
    <div>
      <PageHeader title="Sources and campaigns">
        <Panel button="For developers" title="Send enquiries from your own site">
          <div className="space-y-3 text-[13px] leading-6 text-cx-text-2">
            <p>POST to <code className="rounded bg-[#f6f7fb] px-1">/api/leads</code> with the headers <code className="rounded bg-[#f6f7fb] px-1">content-type: application/json</code> and <code className="rounded bg-[#f6f7fb] px-1">x-source-key</code> (the source&apos;s key).</p>
            <pre className="overflow-x-auto rounded-md bg-[#f6f7fb] p-3 text-[12px] leading-5 text-cx-text">{`{
  "full_name": "Riya Sharma",
  "phone": "9876543210",
  "email": "riya@example.com",
  "city": "Jaipur",
  "state": "Rajasthan",
  "programme_code": "BTECH-CSE",
  "consent": true,
  "utm": { "utm_source": "meta",
           "utm_campaign": "btech27" }
}`}</pre>
            <p>Without <code>consent: true</code> it is refused. A repeat phone or email goes on the existing enquiry.</p>
          </div>
        </Panel>
        <Panel button="Add source" title="Add source or campaign" className={btnPrimary}>
          <ActionForm action={saveSource} reset className="space-y-4"><Fields /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
        </Panel>
      </PageHeader>
      {phone && list.length ? <PhoneSources rows={list} count={(n) => leads.get(n) ?? 0} sheet={(id) => sheet(list.find((s) => s.id === id)!)} /> : (
      <Section className="pt-4" flush>
        {list.length ? (
          <Table head={[{ label: "Source" }, { label: "Kind", hide: true }, { label: "Enquiries", width: "30%" }, { label: "Spent", right: true, hide: true }, { label: "State", hide: true }, { label: "" }]}>
            {list.map((s) => {
              const n = leads.get(s.name) ?? 0;
              return (
                <tr key={s.id}>
                  <td className={td}>
                    <span className="flex items-center gap-3"><SourceMark kind={s.kind} name={s.name} size={22} />
                      <span className="min-w-0"><span className={`block font-medium ${s.is_active ? "" : "text-cx-faint"}`}>{s.name}</span>
                        {s.campaign && <span className="block text-[12.5px] text-cx-muted">{s.campaign}</span>}
                        {(s.starts_on || s.ends_on) && <span className="block text-[12px] text-cx-muted">{fmtDate(s.starts_on)} to {fmtDate(s.ends_on)}</span>}</span></span>
                  </td>
                  <td className={tdHide}>{SOURCE_KIND_NAME[s.kind] ?? s.kind}</td>
                  <td className={td}><span className="flex items-center gap-2.5"><span aria-hidden="true" className="h-[8px] min-w-[30px] flex-1 overflow-hidden rounded-full bg-[#dfe9f7]"><span className="block h-full rounded-full bg-cx-blue" style={{ width: `${(n / most) * 100}%` }} /></span><span className="w-9 text-right font-semibold tabular-nums">{n.toLocaleString("en-IN")}</span></span></td>
                  <td className={`${tdHide} text-right tabular-nums`}>{s.cost != null ? `₹${s.cost.toLocaleString("en-IN")}` : ""}</td>
                  <td className={tdHide}><Chip tone={s.is_active ? "ok" : "off"}>{s.is_active ? "In use" : "Not used"}</Chip></td>
                  <td className={`${td} text-right`}>
                    <Panel button="Open" title={s.name} label={`Open ${s.name}`}>{sheet(s)}                    </Panel>
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No sources yet</Empty>}
      </Section>
      )}
    </div>
  );
}
