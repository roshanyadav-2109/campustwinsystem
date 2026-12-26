import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/loose";
import { DAYS, weeklyText, type Weekly } from "@/lib/sla";
import { Section, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Tabs } from "@/components/tabs";
import { saveHours, deleteHours } from "../sla/actions";

export const metadata = { title: "Working hours" };
export const dynamic = "force-dynamic";

type Hours = { id: number; name: string; weekly: Weekly; timezone: string };
const DEFAULT: Weekly = { mon: [["09:00", "17:00"]], tue: [["09:00", "17:00"]], wed: [["09:00", "17:00"]], thu: [["09:00", "17:00"]], fri: [["09:00", "17:00"]], sat: [["09:00", "13:00"]] };

export default async function Hours() {
  const { db, org } = await requireConfig();
  const { data } = await loose(db).from("business_hours").select("id, name, weekly, timezone").eq("org_id", org.id).order("name");
  const list = (data ?? []) as Hours[];
  return (
    <div>
      <Tabs items={[{ href: "/settings/sla", label: "Time limits" }, { href: "/settings/hours", label: "Working hours" }, { href: "/settings/holidays", label: "Holidays" }]} />
      <p className="mb-4 max-w-3xl text-[13.5px] text-cx-text-2">Time outside these hours, and on holidays, is not counted.</p>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {list.map((h) => (
          <Section key={h.id} title={h.name} desc={weeklyText(h.weekly)}>
            <HoursForm h={h} />
            <div className="mt-2"><ActionForm action={deleteHours}><input type="hidden" name="id" value={h.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm></div>
          </Section>
        ))}
        <Section title="Add working hours"><HoursForm /></Section>
      </div>
    </div>
  );
}

function HoursForm({ h }: { h?: Hours }) {
  const w = h?.weekly ?? DEFAULT, k = h?.id ?? "new";
  return (
    <ActionForm action={saveHours} reset={!h} className="space-y-3">
      {h && <input type="hidden" name="id" value={h.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={labelCls} htmlFor={`hn${k}`}>Name</label><input id={`hn${k}`} name="name" required maxLength={80} defaultValue={h?.name ?? ""} placeholder="Office hours" className={inputCls} /></div>
        <div><label className={labelCls} htmlFor={`tz${k}`}>Time zone</label><input id={`tz${k}`} name="timezone" defaultValue={h?.timezone ?? "Asia/Kolkata"} className={inputCls} /></div>
      </div>
      <table className="w-full text-[13.5px]">
        <thead><tr className="text-left text-[12.5px] text-cx-muted"><th className="py-1 font-medium">Day</th><th className="py-1 font-medium">Open</th><th className="py-1 font-medium">From</th><th className="py-1 font-medium">To</th></tr></thead>
        <tbody>
          {DAYS.map(([d, label]) => {
            const win = w[d]?.[0];
            return (
              <tr key={d}>
                <td className="py-1 text-cx-text">{label}</td>
                <td className="py-1"><label className="sr-only" htmlFor={`on${d}${k}`}>{label} is a working day</label><input id={`on${d}${k}`} type="checkbox" name={`on_${d}`} value="1" defaultChecked={!!win} className="h-4 w-4 accent-cx-text" /></td>
                <td className="py-1 pr-2"><label className="sr-only" htmlFor={`f${d}${k}`}>{label} from</label><input id={`f${d}${k}`} type="time" name={`from_${d}`} data-req-if={`on_${d}=1`} defaultValue={win?.[0] ?? "09:00"} className={inputCls} /><span className="req-day ml-1 text-cx-bad" aria-hidden="true">*</span></td>
                <td className="py-1"><label className="sr-only" htmlFor={`t${d}${k}`}>{label} to</label><input id={`t${d}${k}`} type="time" name={`to_${d}`} data-req-if={`on_${d}=1`} defaultValue={win?.[1] ?? "17:00"} className={inputCls} /><span className="req-day ml-1 text-cx-bad" aria-hidden="true">*</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <Submit className={h ? btnGhost : btnPrimary}>{h ? "Save hours" : "Add hours"}</Submit>
    </ActionForm>
  );
}
