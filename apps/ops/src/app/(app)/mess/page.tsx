/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { messScope, MEALS, mealsText, rupees } from "@/lib/mess/data";
import { getHostels } from "@/lib/hostel/data";
import { seesArea } from "@/lib/context";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { Bars, Card } from "@/components/charts";
import { MessCard } from "@/components/home-cards";
import { ActionForm, Submit } from "@/components/action-form";
import { saveSettings } from "./actions";
import { Hidden, MessFrame, NoMess } from "./parts";

export const metadata = { title: "Mess" };

// Messes the person works in; the mess head sets rates, billing and the meals served.
export default async function MessHome({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const s = await messScope(await searchParams);
  if (!s.mess) return <><PageHeader title="Mess" /><NoMess /></>;
  const [{ data: st }, hostels] = await Promise.all([
    s.ldb.rpc("ops_mess_settings", { p_mess: s.mess.unit_id }),
    s.isHead && seesArea(s.ctx, "hostel") ? getHostels(s.ctx) : Promise.resolve([]),
  ]);
  const set = (st ?? {}) as any;
  return (
    <>
      <PageHeader title="Mess" />
      <MessFrame s={s} at="" />
      <div className="mb-6 grid items-start gap-4 md:grid-cols-2">
        <MessCard ctx={s.ctx} />
        <Card title="Members" href={`/mess/members${s.qs}`}>
          <Bars label="Members" rows={s.messes.map((m) => ({ label: m.name, v: Number(m.members ?? 0), ...(m.capacity ? { text: `${m.members} of ${m.capacity} seats` } : {}) }))} />
        </Card>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Section flush>
          <Table head={[{ label: "Mess" }, { label: "Hostel" }, { label: "Billing" }, { label: "Members", right: true }, { label: "You" }]}>
            {s.messes.map((m) => (
              <tr key={m.unit_id}>
                <td className={td}><Link href={`/mess/meals?m=${m.unit_id}`} className="font-medium text-cx-text hover:underline">{m.name}</Link>{!m.has_settings && <span className="block text-[12.5px] text-cx-bad">Rates not set yet</span>}</td>
                <td className={td}>{m.hostel_name ?? <span className="text-cx-muted">{s.isHead ? "Not linked (set it in Settings)" : "Not linked"}</span>}</td>
                <td className={td}>{m.billing === "flat" ? "Monthly rate" : "Per meal"}</td>
                <td className={`${td} tabular-nums`}>{m.members}</td>
                <td className={td}>{{ head: "Head", staff: "Staff", viewer: "Read only" }[m.my_level]}</td>
              </tr>
            ))}
          </Table>
          <div className="px-5 py-3 text-[13px] text-cx-text-2">
            {s.mess.name}: {set.billing === "flat" ? `${rupees(set.monthly_rate)} a month, less whole days away on a hostel pass (from ${set.rebate_min_days} days)` :
              `breakfast ${rupees(set.rate_breakfast)}, lunch ${rupees(set.rate_lunch)}, snacks ${rupees(set.rate_snacks)}, dinner ${rupees(set.rate_dinner)}; meals skipped in time or away on a pass are not charged`}.
            {" "}Serves {mealsText(Number(set.meals ?? 15)).toLowerCase()}. Guests {rupees(set.guest_rate)} a meal. Students may skip a meal up to {set.skip_cutoff_hours} hours before.
          </div>
        </Section>
        {s.isHead && (
          <Section title="Settings" desc="Mess head or office only.">
            <ActionForm action={saveSettings} className="space-y-3">
              <Hidden name="mess" value={s.mess.unit_id} />
              <div><label className={labelCls} htmlFor="billing">Billing</label>
                <select id="billing" name="billing" defaultValue={set.billing ?? "per_meal"} className={inputCls}><option value="per_meal">Per meal eaten (planned meals)</option><option value="flat">Monthly rate</option></select></div>
              <div className="grid grid-cols-2 gap-2">
                {MEALS.map(([k, l]) => (
                  <div key={k}><label className={labelCls} htmlFor={`rate_${k}`}>{l} (Rs)</label><input id={`rate_${k}`} name={`rate_${k}`} type="number" min={0} step="0.5" defaultValue={set[`rate_${k}`] ?? 0} className={inputCls} /></div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className={labelCls} htmlFor="monthly_rate">Monthly rate (Rs)</label><input id="monthly_rate" name="monthly_rate" type="number" min={0} defaultValue={set.monthly_rate ?? 0} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="rebate_min_days">Rebate from (days away)</label><input id="rebate_min_days" name="rebate_min_days" type="number" min={1} max={31} defaultValue={set.rebate_min_days ?? 3} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="guest_rate">Guest meal (Rs)</label><input id="guest_rate" name="guest_rate" type="number" min={0} defaultValue={set.guest_rate ?? 0} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="skip_cutoff_hours">Skip until (hours before)</label><input id="skip_cutoff_hours" name="skip_cutoff_hours" type="number" min={0} max={72} defaultValue={set.skip_cutoff_hours ?? 6} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="fee_due_days">Bill due in (days)</label><input id="fee_due_days" name="fee_due_days" type="number" min={0} max={90} defaultValue={set.fee_due_days ?? 15} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="capacity">Seats</label><input id="capacity" name="capacity" type="number" min={1} defaultValue={set.capacity ?? ""} className={inputCls} /></div>
              </div>
              <fieldset><legend className={labelCls}>Meals served</legend>
                <div className="flex flex-wrap gap-3 text-[13px]">{MEALS.map(([k, l, b]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" name="meals" value={b} defaultChecked={(Number(set.meals ?? 15) & b) > 0} />{l}</label>)}</div></fieldset>
              {hostels.length > 0 && <div><label className={labelCls} htmlFor="hostel">Serves hostel</label>
                <select id="hostel" name="hostel" defaultValue={set.hostel_id ?? ""} className={inputCls}><option value="">{set.hostel_id ? "Not linked" : "Not linked yet: choose a hostel"}</option>{hostels.map((h) => <option key={h.hostel_id} value={h.hostel_id}>{h.name}</option>)}</select></div>}
              {!hostels.length && set.hostel_id && <Hidden name="hostel" value={set.hostel_id} />}
              {!hostels.length && !set.hostel_id && <p className="text-[12.5px] text-cx-muted">This mess is not linked to a hostel. The main admin or the Operations head can link it here once a hostel exists.</p>}
              <Submit className={`${btnPrimary} w-full`} pending="Saving">Save settings</Submit>
            </ActionForm>
          </Section>
        )}
        {!s.isHead && !s.mess.has_settings && <Section><Empty>Rates not set yet.</Empty></Section>}
      </div>
    </>
  );
}
