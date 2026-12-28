import { PickField } from "@/components/picker";
import { peopleOptions, sourceOptions } from "@/lib/options";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, sourcesOf, counsellorsOf } from "@/lib/data";
import { STAGES, TEMPERATURES } from "@/lib/leads";
import { CHANNEL_NAME } from "@/lib/channels";
import { Section, inputCls, labelCls, btnGhost, btnPrimary } from "@/components/ui";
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
  const pick = (k: string, label: string, options: React.ReactNode) => (
    <div><label htmlFor={`f-${k}`} className={labelCls}>{label}</label><select id={`f-${k}`} name={k} defaultValue={v(k)} className={inputCls}><option value="">Any</option>{options}</select></div>
  );
  const box = (k: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div><label htmlFor={`f-${k}`} className={labelCls}>{label}</label><input id={`f-${k}`} name={k} defaultValue={v(k)} className={inputCls} {...props} /></div>
  );
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Section title="Who">
        <form action="/messages/send" className="space-y-4">
          <input type="hidden" name="go" value="1" />
          <fieldset><legend className={labelCls}>Stages <span className="font-normal text-cx-muted">(none ticked means all)</span></legend>
            <div className="flex flex-wrap gap-2">{STAGES.map(([k, l]) => (
              <label key={k} className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-[#f6f7fb] px-2.5 text-[13px] text-cx-text has-[:checked]:bg-[#e9eefe]"><input type="checkbox" name="stage" value={k} defaultChecked={stages.includes(k)} className="h-4 w-4 accent-[#2b4fd8]" />{l}</label>
            ))}</div></fieldset>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {pick("programme_id", "Programme", programmes.map((p) => <option key={p.id} value={p.id}>{p.code}</option>))}
            <div><label htmlFor="f-source_id" className={labelCls}>Source</label><PickField id="f-source_id" name="source_id" defaultValue={v("source_id")} className={inputCls} options={[["", "Any", { icon: "announcements" }], ...sourceOptions(sources)]} /></div>
            {pick("temperature", "Interest", TEMPERATURES.map(([k, l]) => <option key={k} value={k}>{l}</option>))}
            <div><label htmlFor="f-owner_id" className={labelCls}>Counsellor</label><PickField id="f-owner_id" name="owner_id" defaultValue={v("owner_id")} className={inputCls} options={[["", "Any", { icon: "team" }], ...peopleOptions(counsellors)]} /></div>
            {box("city", "City", { maxLength: 80 })}
            {box("min_score", "Lowest score", { type: "number", min: 0, max: 999 })}
            {box("created_from", "Came in from", { type: "date" })}
            {box("created_to", "Came in until", { type: "date" })}
          </div>
          <button className={btnGhost}>Show how many</button>
        </form>
      </Section>
      <Section title="Send">
        {!asked ? <p className="rounded-md bg-[#f6f7fb] px-4 py-8 text-center text-[13.5px] text-cx-text-2">Choose who, then show how many</p>
          : n === 0 ? <p className="rounded-md bg-[#fff0df] px-4 py-8 text-center text-[13.5px] text-cx-text">Nobody matches. Widen the filter.</p> : (
          <>
            <div className="mb-4 rounded-md bg-[#f2f5ff] px-4 py-4 text-center">
              <p className="text-[32px] font-semibold leading-10 tracking-[-0.02em] tabular-nums">{n == null ? "?" : n.toLocaleString("en-IN")}</p>
              <p className="text-[13px] text-cx-text-2">{n == null ? "Count not available" : `${n === 1 ? "enquiry" : "enquiries"} who agreed to be contacted`}</p>
            </div>
            <ActionForm action={sendBulk} className="space-y-4">
              {stages.map((s) => <input key={s} type="hidden" name="stage" value={s} />)}
              {["programme_id", "source_id", "temperature", "owner_id", "city", "min_score", "created_from", "created_to"].map((k) => <input key={k} type="hidden" name={k} value={v(k)} />)}
              <div><label htmlFor="b-tpl" className={labelCls}>Template<span className="text-cx-bad" aria-hidden="true"> *</span></label>
                <select id="b-tpl" name="template" required defaultValue="" className={inputCls}><option value="">Choose</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({CHANNEL_NAME[t.channel] ?? t.channel})</option>)}</select></div>
              <ConfirmSubmit className={btnPrimary + " w-full"} message={`Queue this message for ${n ?? "these"} enquiries?`} pending="Queuing">Send to {n ?? "all of"} {n === 1 ? "enquiry" : "enquiries"}</ConfirmSubmit>
              <p className="text-[12.5px] text-cx-muted">Anyone without an email or mobile for the channel is skipped.</p>
            </ActionForm>
          </>
        )}
      </Section>
    </div>
  );
}
