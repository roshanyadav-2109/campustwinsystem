import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, sourcesOf, counsellorsOf } from "@/lib/data";
import { STAGES, TEMPERATURES } from "@/lib/leads";
import { CHANNEL_NAME } from "@/lib/channels";
import { Section, inputCls, inputBase, labelCls, btnGhost, btnPrimary } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { audienceFilter } from "../filter";
import { sendBulk } from "../actions";

export const metadata = { title: "Send to many" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] ?? "" : v ?? "");

// One template to many enquiries. Pick who, look at the count, then confirm. Only enquiries who agreed to be contacted and have not
// withdrawn consent are reached. The messages are kept in Sent and waiting.
export default async function SendMany({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireHead();
  const sp = await searchParams;
  const stages = (Array.isArray(sp.stage) ? sp.stage : sp.stage ? [sp.stage] : []).map(String);
  const filter = audienceFilter((k) => one(sp[k]), stages);
  const asked = sp.go === "1";
  const [programmes, sources, counsellors, { data: tpls }, count] = await Promise.all([
    programmesOf(ctx), sourcesOf(ctx), counsellorsOf(ctx),
    loose(ctx.db).from("template").select("id, channel, name").eq("org_id", ctx.org.id).eq("is_active", true).order("name"),
    asked ? loose(ctx.db).rpc("audience_count", { p_org: ctx.org.id, f: filter }) : Promise.resolve({ data: null }),
  ]);
  const templates = (tpls ?? []) as { id: number; channel: string; name: string }[];
  const n = typeof count.data === "number" ? count.data : null;
  const v = (k: string) => one(sp[k]);
  return (
    <div className="max-w-[900px] space-y-4">
      <Section title="Who">
        <form action="/messages/send" className="space-y-3">
          <input type="hidden" name="go" value="1" />
          <fieldset><legend className={labelCls}>Stages (none ticked: all)</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">{STAGES.map(([k, l]) => (
              <label key={k} className="flex items-center gap-1.5 text-[13.5px] text-cx-text"><input type="checkbox" name="stage" value={k} defaultChecked={stages.includes(k)} className="h-4 w-4 accent-cx-text" />{l}</label>
            ))}</div></fieldset>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label htmlFor="f-prog" className={labelCls}>Programme</label>
              <select id="f-prog" name="programme_id" defaultValue={v("programme_id")} className={inputCls}><option value="">Any</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}</select></div>
            <div><label htmlFor="f-src" className={labelCls}>Source</label>
              <select id="f-src" name="source_id" defaultValue={v("source_id")} className={inputCls}><option value="">Any</option>{sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
            <div><label htmlFor="f-temp" className={labelCls}>Interest</label>
              <select id="f-temp" name="temperature" defaultValue={v("temperature")} className={inputCls}><option value="">Any</option>{TEMPERATURES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div><label htmlFor="f-owner" className={labelCls}>Counsellor</label>
              <select id="f-owner" name="owner_id" defaultValue={v("owner_id")} className={inputCls}><option value="">Any</option>{counsellors.map((c) => <option key={c.user_id} value={c.user_id}>{c.name}</option>)}</select></div>
            <div><label htmlFor="f-city" className={labelCls}>City</label><input id="f-city" name="city" maxLength={80} defaultValue={v("city")} className={inputCls} /></div>
            <div><label htmlFor="f-score" className={labelCls}>Lowest score</label><input id="f-score" name="min_score" type="number" min={0} max={999} defaultValue={v("min_score")} className={inputCls} /></div>
            <div><label htmlFor="f-from" className={labelCls}>Came in from</label><input id="f-from" name="created_from" type="date" defaultValue={v("created_from")} className={inputCls} /></div>
            <div><label htmlFor="f-to" className={labelCls}>Came in until</label><input id="f-to" name="created_to" type="date" defaultValue={v("created_to")} className={inputCls} /></div>
          </div>
          <button className={btnGhost}>Show how many</button>
        </form>
      </Section>
      {asked && (
        <Section title={n == null ? "Count not available" : `${n.toLocaleString("en-IN")} ${n === 1 ? "enquiry" : "enquiries"} would get this`} desc="Only people who agreed to be contacted and have not withdrawn. Anyone without an email or mobile for the channel is skipped.">
          {n === 0 ? <p className="text-[13.5px] text-cx-muted">Nobody matches. Widen the filter.</p> : (
            <ActionForm action={sendBulk} className="space-y-3">
              {stages.map((s) => <input key={s} type="hidden" name="stage" value={s} />)}
              {["programme_id", "source_id", "temperature", "owner_id", "city", "min_score", "created_from", "created_to"].map((k) => <input key={k} type="hidden" name={k} value={v(k)} />)}
              <div><label htmlFor="b-tpl" className={labelCls}>Template<span className="text-cx-bad" aria-hidden="true"> *</span></label>
                <select id="b-tpl" name="template" required defaultValue="" className={`${inputBase} w-full max-w-md`}><option value="">Choose</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({CHANNEL_NAME[t.channel] ?? t.channel})</option>)}</select></div>
              <ConfirmSubmit className={btnPrimary} message={`Queue this message for ${n ?? "these"} enquiries?`} pending="Queuing">Send to {n ?? "all of"} {n === 1 ? "enquiry" : "enquiries"}</ConfirmSubmit>
              <p className="text-[12.5px] text-cx-muted">The messages are kept in Sent and waiting. Nothing leaves here until your institution connects its provider (in the demo, never).</p>
            </ActionForm>
          )}
        </Section>
      )}
    </div>
  );
}
