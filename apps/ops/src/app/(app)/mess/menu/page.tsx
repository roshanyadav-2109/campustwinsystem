import Link from "next/link";
import { messScope, MEALS, weekStart } from "@/lib/mess/data";
import { addDays, fmtShort, todayIST } from "@/lib/format";
import { PageHeader, Section, inputBase, btnGhost, labelCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { copyWeek, saveMenu } from "../actions";
import { Hidden, MessFrame, NoMess } from "../parts";

export const metadata = { title: "Mess menu" };

type M = { on_date: string; meal: string; items: string[]; veg: boolean; note: string | null };

// The weekly menu planner: one box per day and meal (items separated by commas); copy last week in one go.
// Students and families see this menu in CampusTwin.
export default async function Menu({ searchParams }: { searchParams: Promise<{ m?: string; w?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess) return <><PageHeader title="Menu" /><NoMess /></>;
  const week = weekStart(sp.w && /^\d{4}-\d{2}-\d{2}$/.test(sp.w) ? sp.w : todayIST());
  const { data } = await s.ldb.rpc("mess_week_menu", { p_mess: s.mess.unit_id, p_from: week });
  const rows = (data ?? []) as M[];
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const at = (d: string, m: string) => rows.find((r) => r.on_date === d && r.meal === m);
  return (
    <>
      <PageHeader title="Menu" sub={`Week of ${fmtShort(week)}. Separate items with commas.`}>
        <Link href={`/mess/menu${s.qs}&w=${addDays(week, -7)}`} className={btnGhost}>Previous week</Link>
        <Link href={`/mess/menu${s.qs}&w=${addDays(week, 7)}`} className={btnGhost}>Next week</Link>
      </PageHeader>
      <MessFrame s={s} at="/menu" />
      {s.canAct && (
        <div className="mb-4"><Section>
          <ActionForm action={copyWeek} className="flex flex-wrap items-end gap-3">
            <Hidden name="mess" value={s.mess.unit_id} /><Hidden name="from" value={addDays(week, -7)} /><Hidden name="to" value={week} />
            <p className="flex-1 text-[13px] text-cx-text-2">Copy the week of {fmtShort(addDays(week, -7))} into this week.</p>
            <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" name="overwrite" /> Replace what is here</label>
            <Submit className={btnGhost} pending="Copying">Copy last week</Submit>
          </ActionForm>
        </Section></div>
      )}
      <div className="space-y-3">
        {days.map((d) => (
          <Section key={d} title={fmtShort(d)}>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {MEALS.map(([k, l]) => {
                const r = at(d, k);
                return s.canAct ? (
                  <ActionForm key={k} action={saveMenu} className="space-y-1.5">
                    <Hidden name="mess" value={s.mess!.unit_id} /><Hidden name="day" value={d} /><Hidden name="meal" value={k} />
                    <label className={labelCls} htmlFor={`${d}-${k}`}>{l}</label>
                    <textarea id={`${d}-${k}`} name="items" rows={2} defaultValue={r?.items.join(", ") ?? ""} className={`${inputBase} w-full`} />
                    <div className="flex items-center gap-2">
                      <select name="veg" defaultValue={r && !r.veg ? "no" : "yes"} aria-label="Vegetarian" className={`${inputBase} w-32`}><option value="yes">Vegetarian</option><option value="no">Has non-veg</option></select>
                      <Submit className={btnGhost} pending="Saving">Save</Submit>
                    </div>
                  </ActionForm>
                ) : (
                  <div key={k}><p className={labelCls}>{l}</p><p className="text-[13px] text-cx-text-2">{r ? r.items.join(", ") : "Not set"}{r && !r.veg ? " (non-veg)" : ""}</p></div>
                );
              })}
            </div>
          </Section>
        ))}
      </div>
    </>
  );
}
