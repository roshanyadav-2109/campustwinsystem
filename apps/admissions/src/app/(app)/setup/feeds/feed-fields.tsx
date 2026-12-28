"use client";
import { PickField } from "@/components/picker";
import { sourceOptions } from "@/lib/options";
import { FEED_KINDS, MAPPING_FIELDS, MERITTO_MAPPING } from "@/lib/channels";
import { inputCls, labelCls } from "@/components/ui";

export type Feed = { id: number; name: string; kind: string; source_id: number | null; header_name: string | null; mapping: Record<string, string>; confirm_field: string | null; confirm_values: string[]; auto_accept: boolean; is_active: boolean };
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

// Choosing Meritto fills the field names Meritto uses (only into empty boxes).
export function FeedFields({ f, sources }: { f?: Feed; sources: { id: number; name: string; kind: string }[] }) {
  const k = f ? `-${f.id}` : "";
  function preset(kind: string) {
    if (kind !== "meritto") return;
    for (const [field, path] of Object.entries(MERITTO_MAPPING)) {
      const el = document.getElementById(`map-${field}${k}`) as HTMLInputElement | null;
      if (el && !el.value) el.value = path;
    }
    const c = document.getElementById(`cf${k}`) as HTMLInputElement | null;
    if (c && !c.value) c.value = "status";
  }
  return (
    <div className="space-y-3">
      {f && <input type="hidden" name="id" value={f.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor={`fn${k}`} className={labelCls}>Name<Req /></label><input id={`fn${k}`} name="name" required maxLength={80} defaultValue={f?.name ?? ""} className={inputCls} /></div>
        <div><label htmlFor={`fk${k}`} className={labelCls}>Kind<Req /></label>
          <select id={`fk${k}`} name="kind" required defaultValue={f?.kind ?? "other"} onChange={(e) => preset(e.target.value)} className={inputCls}>{FEED_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div><label htmlFor={`fs${k}`} className={labelCls}>Source for these enquiries</label>
          <PickField id={`fs${k}`} name="source_id" defaultValue={String(f?.source_id ?? "")} className={inputCls} options={[["", "None", { icon: "announcements" }], ...sourceOptions(sources)]} /></div>
      </div>
      <details className="rounded-md bg-[#f6f7fb] px-4 py-3">
        <summary className="cursor-pointer text-[13.5px] font-medium">Field names and checks</summary>
      <fieldset className="mt-3">
        <legend className={labelCls}>What they call each detail (empty uses the same name)</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {MAPPING_FIELDS.map(([field, label]) => (
            <div key={field}><label htmlFor={`map-${field}${k}`} className="mb-1 block text-[12px] text-cx-muted">{label}</label>
              <input id={`map-${field}${k}`} name={`map_${field}`} maxLength={120} defaultValue={f?.mapping?.[field] ?? ""} className={inputCls} /></div>
          ))}
        </div>
      </fieldset>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div><label htmlFor={`cf${k}`} className={labelCls}>Only take entries where this field...</label><input id={`cf${k}`} name="confirm_field" maxLength={200} defaultValue={f?.confirm_field ?? ""} placeholder="status" className={inputCls} /></div>
        <div><label htmlFor={`cv${k}`} className={labelCls}>...is one of (commas)</label><input id={`cv${k}`} name="confirm_values" defaultValue={(f?.confirm_values ?? []).join(", ")} placeholder="confirmed, verified" className={inputCls} /></div>
        <div><label htmlFor={`hn${k}`} className={labelCls}>Secret header name</label><input id={`hn${k}`} name="header_name" maxLength={60} defaultValue={f?.header_name ?? ""} placeholder="x-feed-secret" className={inputCls} /></div>
        <div><label htmlFor={`hs${k}`} className={labelCls}>Secret header value (empty keeps the old one)</label><input id={`hs${k}`} name="header_secret" type="password" autoComplete="new-password" maxLength={200} className={inputCls} /></div>
      </div>
      </details>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="auto_accept" defaultChecked={f ? f.auto_accept : true} className="h-4 w-4 accent-cx-text" /> Add clean entries as enquiries by themselves</label>
        <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="is_active" defaultChecked={f ? f.is_active : true} className="h-4 w-4 accent-cx-text" /> In use</label>
      </div>
    </div>
  );
}
