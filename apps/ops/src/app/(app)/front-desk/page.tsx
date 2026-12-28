/* eslint-disable @typescript-eslint/no-explicit-any */
import { gateScope, startOfTodayIso } from "@/lib/frontdesk/data";
import { UnitSwitch } from "@/lib/library/ui";
import { ActBtn } from "@/lib/library/buttons";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { Bars, Card, Ring } from "@/components/charts";
import { ActionForm, Submit } from "@/components/action-form";
import { fmtTime } from "@/lib/format";
import Link from "next/link";
import { visitorIn, visitorOut, visitorOutByBadge } from "./actions";
import { PhotoCapture } from "./photo-capture";
import { photoStoreReady } from "@/lib/frontdesk/photo";

export const metadata = { title: "Front desk" };

const COLS = "id, name, phone, purpose, meeting, badge_no, vehicle, in_at, out_at, photo_key, in_gate, out_gate";

// Visitors in and out at the chosen desk or gate. The health room and medicines stay in CampusTwin (school nurse).
export default async function FrontDesk({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const s = await gateScope(await searchParams, "desk");
  if (!s.unit) return (<><PageHeader title="Front desk" /><Section><Empty>No desk yet. Ask the office to add you under Units.</Empty></Section></>);
  const t0 = startOfTodayIso();
  // Visitor phone, ID and vehicle are for the desk's own staff (0423, owner's decision); read-only heads get names and times.
  const [today, still, sum, brief, camera] = await Promise.all([
    s.canAct ? s.ldb.schema("ops").from("visitor").select(COLS).eq("ops_unit_id", s.unit.id).gte("in_at", t0).order("in_at", { ascending: false }).limit(500) : Promise.resolve({ data: [] }),
    s.canAct ? s.ldb.schema("ops").from("visitor").select(COLS).eq("ops_unit_id", s.unit.id).is("out_at", null).lt("in_at", t0).order("in_at", { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
    s.ldb.rpc("ops_fd_summary", { p_unit: s.unit.id }),
    s.canAct ? Promise.resolve({ data: [] }) : s.ldb.rpc("opsg_visitors_brief", { p_unit: s.unit.id, p_from: t0 }),
    s.canAct ? photoStoreReady() : Promise.resolve(false),
  ]);
  const k = (sum.data ?? {}) as Record<string, number>;
  const rows = s.canAct ? [...((still.data ?? []) as any[]), ...((today.data ?? []) as any[])] : ((brief.data ?? []) as any[]);
  const field = (n: string, l: string, p = "", max = 80, extra: { list?: string; inputMode?: "tel"; required?: boolean } = {}) => (
    <div><label className={labelCls} htmlFor={`v-${n}`}>{l}</label>
      <input id={`v-${n}`} name={n} placeholder={p} maxLength={max} autoComplete="off" {...extra} className={inputCls} /></div>
  );
  // suggestions from the visitors already on screen: the same purposes and people come up all day
  const uniq = (k: "purpose" | "meeting") => [...new Set(rows.map((v) => (v[k] ?? "").trim()).filter(Boolean))].slice(0, 30);
  return (
    <>
      <PageHeader title="Front desk" />
      <UnitSwitch units={s.units} current={s.unit.id} base="/front-desk" label="Desk" />
      <div className="mb-4 grid items-start gap-4 md:grid-cols-2">
        <Card title="Visitors today" href={`/front-desk/day${s.qs}`}>
          <Ring part={Math.min(k.visitors_inside ?? 0, Math.max(k.visitors_today ?? 0, k.visitors_inside ?? 0))} whole={Math.max(k.visitors_today ?? 0, k.visitors_inside ?? 0)} label="Visitors still inside" facts={[{ label: "Signed in today", v: k.visitors_today ?? 0 }, { label: "Still inside", v: k.visitors_inside ?? 0 }]} />
        </Card>
        <Card title="Open at the desk">
          <Bars label="Open at the desk" rows={[
            ...(s.ctx.school.higherEd ? [] : [{ label: "Pick-up passes waiting", v: k.passes_waiting ?? 0, href: `/front-desk/passes${s.qs}` }, { label: "Pick-up passes for today", v: k.passes_today ?? 0, href: `/front-desk/passes${s.qs}` }]),
            { label: "Calls and couriers open", v: Math.max(0, (k.open_items ?? 0) - (k.keys_out ?? 0)), href: `/front-desk/log${s.qs}` }, { label: "Keys out", v: k.keys_out ?? 0, href: `/front-desk/log${s.qs}&f=key` },
          ]} />
        </Card>
      </div>
      {s.canAct && (
        <div className="mb-4">
          <Section title="Sign a visitor in">
            <ActionForm action={visitorIn} reset className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
              <input type="hidden" name="unit" value={s.unit.id} />
              {field("name", "Name", "", 80, { required: true })}{field("phone", "Phone", "", 16, { inputMode: "tel" })}{field("purpose", "Purpose", "Admission enquiry", 120, { list: "fd-purpose" })}{field("meeting", "To meet", "Principal", 80, { list: "fd-meeting" })}
              <datalist id="fd-purpose">{uniq("purpose").map((x) => <option key={x} value={x} />)}</datalist>
              <datalist id="fd-meeting">{uniq("meeting").map((x) => <option key={x} value={x} />)}</datalist>
              {field("id_proof", "ID seen", "Driving licence", 60)}{field("vehicle", "Vehicle number", "", 20)}{field("badge", "Badge number", "V-12", 20)}
              {camera && <PhotoCapture />}
              <div className="flex items-end"><Submit className={btnPrimary}>Sign in</Submit></div>
            </ActionForm>
            <ActionForm action={visitorOutByBadge} reset className="mt-4 flex flex-wrap items-end gap-2 pt-3">
              <input type="hidden" name="unit" value={s.unit.id} />
              <div className="min-w-48 flex-1 sm:max-w-xs"><label className={labelCls} htmlFor="v-out">Sign out: scan or type the badge number</label>
                <input required id="v-out" name="badge" maxLength={20} autoComplete="off" className={inputCls} /></div>
              <Submit className={btnGhost}>Sign out</Submit>
            </ActionForm>
          </Section>
        </div>
      )}
      <Section flush title="Visitors" desc="Photos are deleted after 90 days; phone and ID after 180 days.">
        {!rows.length ? <Empty>No visitors today.</Empty> : (
          <Table head={[{ label: "Visitor" }, { label: "Purpose" }, ...(rows.some((v) => v.in_gate) ? [{ label: "Gate" }] : []), { label: "Badge" }, { label: "In" }, { label: "Out" }, { label: "" }]}>
            {rows.map((v) => (
              <tr key={v.id}>
                <td className={td}>{v.photo_key && <a href={`/api/visitor-photo/${v.id}`} target="_blank" rel="noopener" className="mr-2 inline-block align-middle">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/visitor-photo/${v.id}`} alt={`Photo of ${v.name}`} title={v.in_gate ? `${v.name}, ${v.in_gate}` : undefined} loading="lazy" className="h-9 w-9 rounded object-cover" /></a>}
                  <span className="font-medium text-cx-text">{v.name}</span> <span className="text-[12.5px] text-cx-muted">{[v.phone, v.vehicle].filter(Boolean).join(", ")}</span></td>
                <td className={td}>{[v.purpose, v.meeting ? `to meet ${v.meeting}` : null].filter(Boolean).join(", ") || "n/a"}</td>
                {rows.some((x) => x.in_gate) && <td className={td}>{v.in_gate ?? "n/a"}{v.out_gate && v.out_gate !== v.in_gate ? <span className="block text-[12px] text-cx-muted">out: {v.out_gate}</span> : null}</td>}
                <td className={td}>{v.badge_no ?? "n/a"}{!v.out_at && <Link href={`/front-desk/badge/${v.id}`} className="ml-2 text-[12.5px] text-cx-link hover:underline">Print</Link>}</td>
                <td className={td}>{v.in_at < t0 ? new Date(v.in_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) + " " : ""}{fmtTime(v.in_at)}</td>
                <td className={td}>{v.out_at ? fmtTime(v.out_at) : <span className="text-cx-muted">inside</span>}</td>
                <td className={td}>{s.canAct && !v.out_at && <ActBtn action={visitorOut} fields={{ id: v.id }} label="Sign out" />}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </>
  );
}
