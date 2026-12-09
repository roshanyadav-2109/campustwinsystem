/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { hostelScope } from "@/lib/hostel/data";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { switchBooking } from "./actions";
import { HostelFrame } from "../parts";
import { WINDOW_STATUS, WindowForm, type BookingWindow } from "./parts";

export const metadata = { title: "Hostel booking" };

// Hostel booking windows: students apply in CampusTwin; hostel staff allot here. On by default for colleges and universities;
// a school switches it on when it has boarding.
export default async function Booking({ searchParams }: { searchParams: Promise<{ h?: string; b?: string }> }) {
  const s = await hostelScope(await searchParams);
  const [{ data: st }, { data: ws }, { data: pr }] = await Promise.all([
    s.ldb.rpc("ops_hostel_booking_settings"),
    s.ldb.rpc("ops_hostel_booking_windows"),
    s.ldb.from("programme").select("id, name").order("name").limit(300),
  ]);
  const set = (st ?? {}) as { on?: boolean; higher_ed?: boolean; manage?: boolean };
  const windows = (ws ?? []) as BookingWindow[];
  const programmes = ((pr ?? []) as any[]).map((p) => ({ id: Number(p.id), name: String(p.name) }));
  const manage = !!set.manage && !s.ctx.readOnly;
  return (
    <>
      <PageHeader title="Hostel booking" sub={set.on ? "Students apply in CampusTwin; rooms are given here." : "Off for this institution."} />
      {s.hostel && <HostelFrame s={s} at="/booking" />}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <Section flush>
            {windows.length ? (
              <Table head={[{ label: "Booking" }, { label: "Dates" }, { label: "Applied", right: true }, { label: "Waiting", right: true }, { label: "Offered", right: true }, { label: "Allotted", right: true }]}>
                {windows.map((w) => (
                  <tr key={w.id}>
                    <td className={td}><Link href={`/hostel/booking/${w.id}`} className="font-medium text-cx-text hover:underline">{w.name}</Link>
                      <span className="ml-2"><Status tone={w.status === "open" ? "ok" : w.status === "draft" ? "warn" : "off"}>{WINDOW_STATUS[w.status] ?? w.status}</Status></span></td>
                    <td className={td}>{fmtDate(w.opens_at.slice(0, 10))} to {fmtDate(w.closes_at.slice(0, 10))}{w.check_in ? <span className="block text-[12.5px] text-cx-muted">Check-in {fmtDate(w.check_in)}</span> : null}</td>
                    <td className={`${td} text-right tabular-nums`}>{w.applied}</td>
                    <td className={`${td} text-right tabular-nums`}>{w.waiting}</td>
                    <td className={`${td} text-right tabular-nums`}>{w.offered}</td>
                    <td className={`${td} text-right tabular-nums`}>{w.confirmed + w.checked_in}</td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>No hostel booking yet.</Empty>}
          </Section>
        </div>
        <div className="space-y-4">
          {manage && (
            <Section title="Booking from CampusTwin" desc={set.higher_ed ? "On unless you switch it off." : "Schools: switch on only if you have boarding."}>
              <ActionForm action={switchBooking}>
                <input type="hidden" name="on" value={set.on ? "no" : "yes"} />
                <Submit className={`${btnGhost} w-full`} pending="Saving">{set.on ? "Switch hostel booking off" : "Switch hostel booking on"}</Submit>
              </ActionForm>
            </Section>
          )}
          {manage && set.on && <Section title="New booking" desc="Saved as a draft; add room types, then open it."><WindowForm programmes={programmes} /></Section>}
          {!manage && <Section><p className="text-[13px] text-cx-text-2">The hostel head or the office sets up booking. Hostel staff allot rooms in their hostels.</p></Section>}
        </div>
      </div>
    </>
  );
}
