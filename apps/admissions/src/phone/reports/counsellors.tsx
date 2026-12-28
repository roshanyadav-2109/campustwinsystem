import { PhoneGroup, PhoneRow } from "@/phone/list";
import { Meter } from "@/components/ui";
import { Face } from "@/components/dash/marks";

type L = { user_id: string; name: string; calls: number; connected: number; leads: number; applied: number; admitted: number; overdue: number; t_leads: number | null; t_calls: number | null; t_applications: number | null; t_admissions: number | null };
/** Counsellors on a phone: each with their numbers against the targets. */
export function PhoneCounsellors({ rows }: { rows: L[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => (
        <PhoneRow key={r.user_id} name={r.name} mark={<span className="self-start pt-1"><Face name={r.name} size={42} /></span>}
          small={<span>{r.calls} calls, {r.connected} connected</span>} end={r.overdue ? <><b className="text-[15px] tabular-nums text-cx-bad">{r.overdue}</b><span className="text-cx-muted">overdue</span></> : undefined}
          below={
            <span className="mt-2 block space-y-1.5">
              {([["Calls", r.calls, r.t_calls], ["Enquiries", r.leads, r.t_leads], ["Applied", r.applied, r.t_applications], ["Admitted", r.admitted, r.t_admissions]] as [string, number, number | null][]).map(([l, v, t]) => (
                <span key={l} className="flex items-center gap-3 text-[13px]"><span className="w-[68px] shrink-0 text-cx-muted">{l}</span><span className="min-w-0 flex-1">{t != null ? <Meter value={v} of={t} /> : <b className="block text-right tabular-nums">{v}</b>}</span></span>
              ))}
            </span>
          } />
      ))}
    </PhoneGroup>
  );
}
