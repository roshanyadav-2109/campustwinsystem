import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { STATES, WEEKDAYS, MONTHS } from "@/lib/states";
import { Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { LogoField } from "@/components/logo-field";
import { saveBranding, addLocation, removeLocation, saveCalendar, addMany } from "@/app/(app)/settings/actions";
import { setLocationCampus } from "@/app/(app)/settings/locations/campus-actions";

// Forms shared by the first-run set-up and the Settings pages.

type SettingsRow = {
  brand_name: string; colour: string; logo_data: string | null; leave_year: string; fy_start_month: number;
  default_state: string | null; week_offs: number[]; sub_address: string | null;
};

export async function loadSettings(ctx: Ctx): Promise<SettingsRow> {
  const { data } = await loose(ctx.db).from("settings")
    .select("brand_name, colour, logo_data, leave_year, fy_start_month, default_state, week_offs, sub_address").eq("org_id", ctx.org.id).maybeSingle();
  return data ?? { brand_name: ctx.brand.name, colour: ctx.brand.colour, logo_data: null, leave_year: "financial", fy_start_month: 4, default_state: null, week_offs: [0], sub_address: null };
}

export function StateSelect({ id, name, value, required }: { id: string; name: string; value?: string | null; required?: boolean }) {
  return (
    <select id={id} name={name} defaultValue={value ?? ""} required={required} className={inputCls}>
      <option value="">{required ? "Choose a state" : "Not set"}</option>
      {STATES.map((s) => <option key={s} value={s}>{s}</option>)}
    </select>
  );
}

export function BrandForm({ s, canEdit }: { s: SettingsRow; canEdit: boolean }) {
  const preview = s.logo_data;
  return (
    <Section title="Branding" desc="Your name, logo and colour show on every page for everyone in your organisation.">
      {canEdit ? (
        <ActionForm action={saveBranding} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="brand_name" className={labelCls}>Name to show</label>
              <input id="brand_name" name="brand_name" required maxLength={120} defaultValue={s.brand_name} className={inputCls} />
            </div>
            <div>
              <label htmlFor="colour" className={labelCls}>Accent colour</label>
              <input required id="colour" name="colour" type="color" defaultValue={s.colour} className="h-9 w-20 cursor-pointer rounded-md border border-cx-line-strong bg-cx-card p-1" />
            </div>
          </div>
          <LogoField current={preview} />
          <Submit className={btnPrimary} pending="Saving">Save branding</Submit>
        </ActionForm>
      ) : <p className="text-[13.5px] text-cx-text-2">Only the account owner or an HR Head can change the branding.</p>}
    </Section>
  );
}

export function CalendarForm({ s, canEdit }: { s: SettingsRow; canEdit: boolean }) {
  return (
    <Section title="Year and week-offs" desc="When your leave year starts, which day is the weekly off, and the state used by default.">
      <ActionForm action={saveCalendar} className="space-y-4">
        <fieldset disabled={!canEdit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="leave_year" className={labelCls}>Leave year</label>
              <select required id="leave_year" name="leave_year" defaultValue={s.leave_year} className={inputCls}>
                <option value="calendar">Calendar year (Jan to Dec)</option>
                <option value="financial">Financial year (Apr to Mar)</option>
                <option value="academic">Academic year</option>
              </select>
            </div>
            <div>
              <label htmlFor="fy_start_month" className={labelCls}>Financial year starts in</label>
              <select required id="fy_start_month" name="fy_start_month" defaultValue={String(s.fy_start_month)} className={inputCls}>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="default_state" className={labelCls}>Default state</label>
              <StateSelect id="default_state" name="default_state" value={s.default_state} />
            </div>
          </div>
          <div>
            <p className={labelCls}>Weekly off</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {WEEKDAYS.map((d, i) => (
                <label key={d} className="flex items-center gap-1.5 text-[13.5px] text-cx-text-2">
                  <input type="checkbox" name="week_offs" value={i} defaultChecked={s.week_offs?.includes(i)} /> {d}
                </label>
              ))}
            </div>
          </div>
          {canEdit && <Submit className={btnPrimary} pending="Saving">Save</Submit>}
        </fieldset>
      </ActionForm>
    </Section>
  );
}

export async function LocationsBox({ ctx, defaultState }: { ctx: Ctx; defaultState?: string | null }) {
  const [{ data }, { data: ci }] = await Promise.all([
    loose(ctx.db).from("location").select("id, name, state, is_head_office, campus_id").eq("org_id", ctx.org.id).order("is_head_office", { ascending: false }).order("name"),
    loose(ctx.db).rpc("role_campus_info", { p_org: ctx.org.id }),
  ]);
  const rows = (data ?? []) as { id: number; name: string; state: string | null; is_head_office: boolean; campus_id: number | null }[];
  // 0891: in an organisation serving two or more campuses, each location says which campus it is at (staff there count as that campus's)
  const campuses = ((ci as { campuses?: { id: number; name: string }[] } | null)?.campuses ?? []);
  const multi = campuses.length >= 2;
  return (
    <Section title="Locations" desc="Each campus or branch, with its state. The state decides Professional Tax." flush>
      {rows.length ? (
        <ul className="divide-y divide-cx-line">
          {rows.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 px-5 py-2">
              <span className="text-[14px] text-cx-text">{l.name}{l.is_head_office && !/head office/i.test(l.name) && <span className="text-cx-faint"> (head office)</span>}<span className="block text-[12.5px] text-cx-muted">{l.state ?? "No state"}</span></span>
              {multi && (
                <ActionForm action={setLocationCampus} className="ml-auto flex items-center gap-2">
                  <input type="hidden" name="id" value={l.id} />
                  <label htmlFor={`lc${l.id}`} className="sr-only">Campus</label>
                  <select id={`lc${l.id}`} name="campus_id" defaultValue={l.campus_id ?? ""} className={`${inputCls} w-48`}>
                    <option value="">No campus</option>
                    {campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <Submit className={btnGhost} pending="Saving">Save</Submit>
                </ActionForm>
              )}
              {!l.is_head_office && (
                <ActionForm action={removeLocation}>
                  <input type="hidden" name="id" value={l.id} />
                  <Submit className={btnQuiet} pending="Removing">Remove</Submit>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      ) : <Empty>No locations yet.</Empty>}
      <ActionForm action={addLocation} reset className="grid gap-2 border-t border-cx-line p-4 sm:grid-cols-[1fr_1fr_auto]">
        <label htmlFor="loc-name" className="sr-only">Location name</label>
        <input id="loc-name" name="name" required maxLength={120} placeholder="e.g. Pune campus" className={inputCls} />
        <label htmlFor="loc-state" className="sr-only">State</label>
        <StateSelect id="loc-state" name="state" value={defaultState} required />
        <Submit className={btnGhost} pending="Adding">Add location</Submit>
      </ActionForm>
    </Section>
  );
}

export function NamesForm({ table, title, placeholder, count }: { table: "department" | "designation"; title: string; placeholder: string; count: number }) {
  return (
    <Section title={title} desc={count ? `${count} already added.` : "None yet."}>
      <ActionForm action={addMany} reset className="space-y-2">
        <input type="hidden" name="table" value={table} />
        <label htmlFor={`many-${table}`} className="sr-only">{title}</label>
        <textarea id={`many-${table}`} name="names" rows={4} placeholder={placeholder} className={inputCls} />
        <Submit className={btnGhost} pending="Adding">Add</Submit>
      </ActionForm>
    </Section>
  );
}
