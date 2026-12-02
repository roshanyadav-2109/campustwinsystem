import Link from "next/link";
import { requireArea, unitsOf } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, inputCls, labelCls, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { MaintenanceTabs } from "@/lib/facilities/tabs";
import { CATEGORIES, PRIORITIES, REQ_STATUS, OPEN_REQ, catLabel, prioLabel, prioTone, reqTone, dueIn, fmtWhen } from "@/lib/facilities/labels";
import { raiseRequest } from "./actions";
import { withPeople, staffLink, studentLink } from "@/lib/attach-people";

export const metadata = { title: "Maintenance" };

type Req = { id: number; unit_id: number; title: string; category: string; priority: string; status: string; location: string | null; created_at: string; sla_due_at: string | null;
  facility: { name: string } | null; raised_staff: { full_name: string } | null; raised_student: { full_name: string } | null };

const FILTERS: [string, string][] = [["open", "Open"], ["new", "New (not assigned)"], ["overdue", "Late"], ["done", "Done, not confirmed"], ["closed", "Closed"], ["all", "All"]];

// The request queue: what is reported in my zones (and in the hostels I look after), late ones first.
export default async function Maintenance({ searchParams }: { searchParams: Promise<{ show?: string; zone?: string; cat?: string; asset?: string }> }) {
  const ctx = await requireArea("facilities");
  const sp = await searchParams;
  const show = FILTERS.some(([k]) => k === sp.show) ? sp.show! : "open";
  const zones = unitsOf(ctx, "facility_zone");
  const zone = Number(sp.zone) || 0;
  const db = loose(ctx.db);
  let q = db.schema("ops").from("maintenance_request")
    .select("id, unit_id, title, category, priority, status, location, created_at, sla_due_at, raised_staff_id, raised_student_id, facility:facility!facility_id(name)");
  if (show === "open") q = q.in("status", OPEN_REQ);
  else if (show === "overdue") q = q.in("status", OPEN_REQ).lt("sla_due_at", new Date().toISOString());
  else if (show !== "all") q = q.eq("status", show);
  if (zone) q = q.eq("unit_id", zone);
  if (sp.cat && CATEGORIES.some(([k]) => k === sp.cat)) q = q.eq("category", sp.cat);
  q = OPEN_REQ.includes(show) || show === "open" || show === "overdue" ? q.order("sla_due_at", { ascending: true }) : q.order("created_at", { ascending: false });
  // "Report a problem" on an asset carries the asset here, so the room and place need not be typed
  const assetId = Number(sp.asset) || 0;
  const [{ data }, { data: sum }, { data: facs }, { data: assetRow }] = await Promise.all([
    withPeople(db, q.limit(300), [staffLink("raised_staff_id", "raised_staff"), studentLink("raised_student_id", "raised_student")]),
    db.rpc("facilities_summary"),
    db.schema("ops").from("facility").select("id, name").eq("active", true).order("name").limit(2000),
    assetId && !ctx.readOnly ? db.schema("ops").from("asset").select("id, code, name").eq("id", assetId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const asset = assetRow as { id: number; code: string; name: string } | null;
  const rows = (data ?? []) as Req[];
  const s = (sum ?? {}) as Record<string, number>;
  const canLog = !ctx.readOnly;
  const zoneName = new Map(zones.map((z) => [z.id, z.name]));
  const link = (extra: Record<string, string>) => "?" + new URLSearchParams({ show, ...(zone ? { zone: String(zone) } : {}), ...(sp.cat ? { cat: sp.cat } : {}), ...extra }).toString();

  return (
    <>
      <PageHeader title="Maintenance" sub="Problems reported by staff and hostel students in CampusTwin, and those logged here. Each has a time to fix by its priority." />
      <MaintenanceTabs />
      <div className={kpiStrip}>
        <Kpi label="Open" value={s.open ?? 0} sub={`${s.new ?? 0} not assigned`} />
        <Kpi label="Late" value={s.overdue ?? 0} sub="past the time to fix" />
        <Kpi label="Fixed this week" value={s.done_7d ?? 0} />
        <Kpi label="My work orders" value={s.my_work ?? 0} />
        <Kpi label="Bookings waiting" value={s.pending_bookings ?? 0} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Section flush title="Requests" right={
          <form className="flex flex-wrap items-center gap-2 text-[13px]">
            <select name="show" defaultValue={show} aria-label="Show" className="rounded-md border border-cx-line-strong bg-cx-card px-2 py-1">{FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            {zones.length > 1 && <select name="zone" defaultValue={zone || ""} aria-label="Zone" className="rounded-md border border-cx-line-strong bg-cx-card px-2 py-1"><option value="">All zones</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select>}
            <select name="cat" defaultValue={sp.cat ?? ""} aria-label="Kind" className="rounded-md border border-cx-line-strong bg-cx-card px-2 py-1"><option value="">Every kind</option>{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <button type="submit" className={btnGhost}>Show</button>
          </form>}>
          {rows.length ? (
            <Table head={[{ label: "#" }, { label: "Problem" }, { label: "Where" }, { label: "Priority" }, { label: "Status" }, { label: "Fix by" }]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={`${td} tabular-nums text-cx-muted`}>{r.id}</td>
                  <td className={td}><Link href={`/maintenance/${r.id}`} className="font-medium text-cx-text hover:underline">{r.title}</Link>
                    <span className="block text-[12px] text-cx-muted">{catLabel(r.category)} · {r.raised_staff?.full_name ?? r.raised_student?.full_name ?? ""} · {fmtWhen(r.created_at)}</span></td>
                  <td className={td}>{r.facility?.name ?? r.location ?? ""}{zones.length > 1 && zoneName.get(r.unit_id) ? <span className="block text-[12px] text-cx-muted">{zoneName.get(r.unit_id)}</span> : null}</td>
                  <td className={td}><Status tone={prioTone(r.priority)}>{prioLabel(r.priority)}</Status></td>
                  <td className={td}><Status tone={reqTone(r.status, r.sla_due_at)}>{REQ_STATUS[r.status] ?? r.status}</Status></td>
                  <td className={`${td} whitespace-nowrap`}>{OPEN_REQ.includes(r.status) ? dueIn(r.sla_due_at) : ""}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>{show === "open" ? "Nothing open. Well done." : "Nothing here."} {show !== "all" && <Link className={linkCls} href={link({ show: "all" })}>Show all</Link>}</Empty>}
        </Section>
        {canLog && (
          <div className="order-first lg:order-none"><Section title="Log a problem" desc={asset ? `For ${asset.code} ${asset.name}.` : "For a call or a walk-in. Staff and hostel students can also report from CampusTwin."}>
            <ActionForm action={raiseRequest} className="space-y-3">
              {asset && <input type="hidden" name="asset" value={asset.id} />}
              <div><label htmlFor="title" className={labelCls}>Problem</label><input id="title" name="title" required maxLength={160} className={inputCls} placeholder="Water leaking from the ceiling" /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label htmlFor="category" className={labelCls}>Kind</label><select id="category" name="category" className={inputCls}>{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                <div><label htmlFor="priority" className={labelCls}>Priority</label><select id="priority" name="priority" defaultValue="normal" className={inputCls}>{PRIORITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              </div>
              <div><label htmlFor="facility" className={labelCls}>Room</label><select id="facility" name="facility" className={inputCls} defaultValue=""><option value="">Not in the list</option>{((facs ?? []) as { id: number; name: string }[]).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
              <div><label htmlFor="location" className={labelCls}>Where exactly{asset ? " (optional)" : ""}</label><input id="location" name="location" maxLength={200} className={inputCls} /></div>
              <div><label htmlFor="description" className={labelCls}>Detail (optional)</label><textarea id="description" name="description" rows={3} maxLength={2000} className={inputCls} /></div>
              <Submit className={`${btnPrimary} w-full`} pending="Saving">Log it</Submit>
            </ActionForm>
          </Section></div>
        )}
      </div>
    </>
  );
}
