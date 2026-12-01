import Link from "next/link";
import { headsArea } from "@/lib/context";
import { HOSTEL_KIND, hostelScope } from "@/lib/hostel/data";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setupHostel } from "./actions";
import { HostelFrame } from "./parts";

export const metadata = { title: "Hostels" };

// Hostels the person works in, with today's numbers; hostel units made in Units that still need their hostel record.
export default async function HostelHome({ searchParams }: { searchParams: Promise<{ h?: string; b?: string }> }) {
  const s = await hostelScope(await searchParams);
  const { data: bare } = headsArea(s.ctx, "hostel") && !s.ctx.readOnly
    ? await s.ldb.schema("ops").from("ops_unit").select("id, name").eq("kind", "hostel").is("legacy_ref", null).eq("active", true).order("name")
    : { data: [] };
  const pending = (bare ?? []) as { id: number; name: string }[];
  return (
    <>
      <PageHeader title="Hostels" sub="Rooms and beds, passes, the nightly roll, the hostel desk and complaints. You see only the hostels and blocks you work in." />
      {s.hostel && <HostelFrame s={s} at="" />}
      {s.hostels.length ? (
        <Section flush>
          <Table head={[{ label: "Hostel" }, { label: "Beds taken", right: true }, { label: "Passes asked", right: true }, { label: "Out now", right: true }, { label: "Late", right: true }, { label: "Open complaints", right: true }, { label: "You" }]}>
            {s.hostels.map((h) => (
              <tr key={h.hostel_id}>
                <td className={td}><Link href={`/hostel/rooms?h=${h.hostel_id}`} className="font-medium text-cx-text hover:underline">{h.name}</Link>
                  <span className="ml-1.5 text-[12.5px] text-cx-muted">{HOSTEL_KIND[h.kind] ?? h.kind}{h.warden ? ` · warden ${h.warden}` : ""}</span></td>
                <td className={`${td} text-right tabular-nums`}>{h.taken} / {h.beds}</td>
                <td className={`${td} text-right tabular-nums`}><Link className="hover:underline" href={`/hostel/passes?h=${h.hostel_id}`}>{h.pending_passes}</Link></td>
                <td className={`${td} text-right tabular-nums`}>{h.out_now}</td>
                <td className={`${td} text-right tabular-nums`}>{h.late_now ? <Status tone="bad">{h.late_now}</Status> : 0}</td>
                <td className={`${td} text-right tabular-nums`}><Link className="hover:underline" href={`/hostel/complaints?h=${h.hostel_id}`}>{h.open_complaints}</Link></td>
                <td className={td}>{{ head: "Head", staff: "Staff", viewer: "Read only", block: "Your block" }[h.my_level]}</td>
              </tr>
            ))}
          </Table>
        </Section>
      ) : (
        <Section><Empty>No hostel is assigned to you yet. The office or the hostel head adds you to a hostel or block under Units.</Empty></Section>
      )}
      {pending.length > 0 && (
        <div className="mt-4"><Section title="Hostel units to set up" desc="These hostels were added under Units. Set each one up once so students can be given beds and families can ask for passes in CampusTwin.">
          <ul className="space-y-3">
            {pending.map((u) => (
              <li key={u.id}>
                <ActionForm action={setupHostel} className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="unit" value={u.id} />
                  <span className="min-w-40 flex-1 text-[13.5px] font-medium text-cx-text">{u.name}</span>
                  <div><label className={labelCls} htmlFor={`k${u.id}`}>For</label>
                    <select id={`k${u.id}`} name="kind" className={inputCls} defaultValue="mixed"><option value="boys">Boys</option><option value="girls">Girls</option><option value="mixed">Mixed</option></select></div>
                  <Submit className={btnPrimary} pending="Setting up">Set up</Submit>
                </ActionForm>
              </li>
            ))}
          </ul>
        </Section></div>
      )}
    </>
  );
}
