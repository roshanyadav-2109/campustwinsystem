import { headers } from "next/headers";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { sourcesOf } from "@/lib/data";
import { funnelOf } from "@/lib/funnel";
import { SourceMark } from "@/components/dash/marks";
import { SOURCE_KINDS, SOURCE_KIND_NAME, type Source } from "@/lib/leads";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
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
      <div><label htmlFor={`us${k}`} className={labelCls}>utm_source</label><input id={`us${k}`} name="utm_source" maxLength={80} defaultValue={s?.utm_source ?? ""} placeholder="google" className={inputCls} /></div>
      <div><label htmlFor={`um${k}`} className={labelCls}>utm_medium</label><input id={`um${k}`} name="utm_medium" maxLength={80} defaultValue={s?.utm_medium ?? ""} placeholder="cpc" className={inputCls} /></div>
      <div><label htmlFor={`uc${k}`} className={labelCls}>utm_campaign</label><input id={`uc${k}`} name="utm_campaign" maxLength={120} defaultValue={s?.utm_campaign ?? ""} className={inputCls} /></div>
      <div className="grid grid-cols-2 gap-3">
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
  const origin = `https://${h.get("host") ?? ""}`;
  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title="Sources and campaigns" sub="Tag every enquiry with where it came from, so the funnel can show the cost per enquiry and per admission." />
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Source" }, { label: "Kind" }, { label: "Enquiries", right: true }, { label: "Spent", right: true }, { label: "Links" }, { label: "" }]}>
            {list.map((s) => (
              <tr key={s.id} className="align-top">
                <td className={td}><span className={`flex items-center gap-2.5 ${s.is_active ? "text-cx-text" : "text-cx-faint"}`}><SourceMark kind={s.kind} name={s.name} />{s.name}</span>{s.campaign && <span className="block text-[12.5px] text-cx-muted">{s.campaign}</span>}
                  {(s.starts_on || s.ends_on) && <span className="block text-[12px] text-cx-faint">{fmtDate(s.starts_on)} to {fmtDate(s.ends_on)}</span>}</td>
                <td className={td}>{SOURCE_KIND_NAME[s.kind] ?? s.kind}</td>
                <td className={`${td} text-right tabular-nums`}>{leads.get(s.name) ?? 0}</td>
                <td className={`${td} text-right tabular-nums`}>{s.cost != null ? `₹${s.cost.toLocaleString("en-IN")}` : ""}</td>
                <td className={`${td} max-w-[360px]`}>
                  {ctx.publicCode && key.get(s.id) && (
                    <details>
                      <summary className="cursor-pointer text-[13px] text-cx-link">Show links</summary>
                      <p className="mt-2 text-[12px] text-cx-muted">Landing page link (the enquiry form, tagged with this source)</p>
                      <input readOnly aria-label="Landing page link" value={`${origin}/enquire/${ctx.publicCode}?src=${key.get(s.id)}`} className={`${inputCls} text-[12px]`} />
                      <p className="mt-2 text-[12px] text-cx-muted">Lead feed: POST JSON to this address with the header x-source-key</p>
                      <input readOnly aria-label="Lead feed address" value={`${origin}/api/leads`} className={`${inputCls} text-[12px]`} />
                      <input readOnly aria-label="Source key" value={key.get(s.id)} className={`${inputCls} mt-1 font-mono text-[12px]`} />
                      <ActionForm action={newSourceKey} className="mt-2"><input type="hidden" name="id" value={s.id} /><Submit className={btnQuiet} pending="Making">Make a new key (the old links stop working)</Submit></ActionForm>
                    </details>
                  )}
                </td>
                <td className={`${td} text-right`}>
                  <details className="text-left">
                    <summary className={`${btnGhost} cursor-pointer list-none`}>Edit</summary>
                    <div className="mt-3 w-[min(640px,80vw)] rounded-md border border-cx-line bg-cx-card p-4">
                      <ActionForm action={saveSource} className="space-y-3"><Fields s={s} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                    </div>
                  </details>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No sources yet.</Empty>}
      </Section>
      <Section title="Add a source or campaign">
        <ActionForm action={saveSource} reset className="space-y-3"><Fields /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
      </Section>
      <Section title="Lead feed format">
        <p className="text-[13px] leading-6 text-cx-text-2">POST to <code className="rounded bg-cx-raised px-1">/api/leads</code> with headers <code className="rounded bg-cx-raised px-1">content-type: application/json</code> and <code className="rounded bg-cx-raised px-1">x-source-key: &lt;the source&apos;s key&gt;</code>. Body:</p>
        <pre className="mt-2 overflow-x-auto rounded-md bg-cx-raised p-3 text-[12px] text-cx-text">{`{ "full_name": "Riya Sharma", "phone": "9876543210", "email": "riya@example.com",
  "city": "Jaipur", "state": "Rajasthan", "programme_code": "BTECH-CSE",
  "consent": true, "utm": { "utm_source": "meta", "utm_campaign": "btech27" } }`}</pre>
        <p className="mt-2 text-[12.5px] text-cx-muted">A lead without <code>consent: true</code> is refused. A repeat phone or email in this cycle is added to the existing enquiry&apos;s timeline.</p>
      </Section>
    </div>
  );
}
