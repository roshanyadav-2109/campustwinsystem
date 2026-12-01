import Link from "next/link";
import { notFound } from "next/navigation";
import { getOpsCtx, KIND_LABEL, KIND_AREA, AREA_LABEL, type UnitKind } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveUnit, setUnitStaff, endUnitStaff, linkStore } from "../actions";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Unit" };

type Unit = { id: number; kind: UnitKind; name: string; code: string | null; parent_id: number | null; active: boolean; legacy_ref: number | null };
type Assign = { id: number; staff_id: number; unit_role: string; starts_on: string; ends_on: string | null; legacy: boolean; staff: { full_name: string; role: string } | null };
const ROLE: Record<string, string> = { head: "In charge", staff: "Staff", viewer: "View only" };

// One unit: its name, the units inside it, and who works in it (with dates). Never oneself.
export default async function UnitPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const ctx = await getOpsCtx();
  const db = loose(ctx.db);
  const [{ data: u }, { data: staffRows }, { data: kids }] = await Promise.all([
    db.schema("ops").from("ops_unit").select("id, kind, name, code, parent_id, active, legacy_ref").eq("id", id).maybeSingle(),
    withPeople(db, db.schema("ops").from("ops_unit_staff").select("id, staff_id, unit_role, starts_on, ends_on, legacy").eq("unit_id", id).order("starts_on", { ascending: false }), [staffLink("staff_id", "staff", "full_name, role")]),
    db.schema("ops").from("ops_unit").select("id, name, active").eq("parent_id", id).order("name"),
  ]);
  const unit = u as Unit | null;
  if (!unit) notFound();
  const area = KIND_AREA[unit.kind];
  const canEdit = !ctx.readOnly && (ctx.admin || ctx.writeAreas.includes(area));
  // the person in charge of a unit (or of its parent) adds staff and view-only people (0421); heads of the area do everything
  const mine = ctx.units.find((x) => x.id === unit.id);
  const unitHead = !ctx.readOnly && !canEdit && mine?.myRole === "head";
  const canAssign = canEdit || unitHead;
  const linksKind = unit.kind === "store" ? "store" : unit.kind === "mess" || unit.kind === "facility_zone" ? "taker" : null;
  const [{ data: opts }, { data: linkRows }] = await Promise.all([
    canAssign ? db.rpc("opsg_staff_options", { p_unit: unit.id }) : Promise.resolve({ data: [] }),
    linksKind === "store" ? db.rpc("opsg_store_takers", { p_store: unit.id }) : linksKind === "taker" ? db.rpc("opsg_unit_stores", { p_unit: unit.id }) : Promise.resolve({ data: [] }),
  ]);
  const canLink = linksKind === "store" && !ctx.readOnly && (ctx.admin || mine?.myRole === "head");
  const takers = (linksKind === "store" ? linkRows ?? [] : []) as { unit_id: number; kind: string; name: string; linked: boolean }[];
  const stores = (linksKind === "taker" ? linkRows ?? [] : []) as { store_id: number; store_name: string; linked: boolean }[];
  const { data: parent } = unit.parent_id ? await db.schema("ops").from("ops_unit").select("id, name").eq("id", unit.parent_id).maybeSingle() : { data: null };
  const today = todayIST();
  const rows = (staffRows ?? []) as Assign[];
  const current = rows.filter((r) => !r.ends_on || r.ends_on >= today);
  const past = rows.filter((r) => r.ends_on && r.ends_on < today);
  const people = ((opts ?? []) as { id: number; full_name: string; role: string; employee_code: string | null }[]).filter((p) => p.id !== ctx.staff.id);

  return (
    <>
      <PageHeader title={unit.name} sub={<>{KIND_LABEL[unit.kind]} · {AREA_LABEL[area]}{parent ? <> · inside <Link href={`/units/${(parent as { id: number }).id}`} className="text-cx-link hover:underline">{(parent as { name: string }).name}</Link></> : null}{!unit.active ? " · archived" : ""}</>}>
        <Link href="/units" className={btnGhost}>All units</Link>
      </PageHeader>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Section title="Who works here" desc="In charge and staff can work in this unit (and the units inside it); view only can look." flush>
            {current.length ? (
              <Table head={[{ label: "Name" }, { label: "Access" }, { label: "From" }, { label: "Until" }, { label: "" }]}>
                {current.map((r) => (
                  <tr key={r.id}>
                    <td className={td}><span className="text-cx-text">{r.staff?.full_name ?? `Staff ${r.staff_id}`}</span>{r.legacy && <span className="ml-1.5 text-[12px] text-cx-muted">warden on the CampusTwin hostel</span>}</td>
                    <td className={td}>{ROLE[r.unit_role] ?? r.unit_role}</td>
                    <td className={td}>{fmtDate(r.starts_on)}</td>
                    <td className={td}>{r.ends_on ? fmtDate(r.ends_on) : "No end date"}</td>
                    <td className={`${td} text-right`}>
                      {(canEdit || (unitHead && r.unit_role !== "head")) && !r.legacy && r.staff_id !== ctx.staff.id && (
                        <ActionForm action={endUnitStaff}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Saving">Take off</Submit></ActionForm>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>No one is assigned yet.</Empty>}
          </Section>
          {linksKind === "store" && (
            <Section title="Who draws from this store" desc="Messes and facilities zones linked here can take stock from this store. Only this store's staff and linked units can." flush>
              {takers.length ? (
                <ul className="divide-y divide-cx-line">
                  {takers.map((t) => (
                    <li key={t.unit_id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13.5px]">
                      <span>{t.name} <span className="text-cx-muted">· {KIND_LABEL[t.kind as UnitKind] ?? t.kind}</span></span>
                      {canLink ? (
                        <ActionForm action={linkStore}>
                          <input type="hidden" name="store" value={unit.id} /><input type="hidden" name="unit" value={t.unit_id} /><input type="hidden" name="on" value={t.linked ? "0" : "1"} />
                          <Submit className={t.linked ? btnQuiet : btnGhost} pending="Saving">{t.linked ? "Stop" : "Let it draw"}</Submit>
                        </ActionForm>
                      ) : <span className="text-cx-muted">{t.linked ? "Draws from here" : "Not linked"}</span>}
                    </li>
                  ))}
                </ul>
              ) : <Empty>There is no mess or facilities zone yet.</Empty>}
            </Section>
          )}
          {linksKind === "taker" && (
            <Section title="Stores it draws from" desc="Stock for this unit can be taken only from these stores. The stores head links them, on the store's page." flush>
              {stores.filter((x) => x.linked).length ? (
                <ul className="divide-y divide-cx-line">
                  {stores.filter((x) => x.linked).map((x) => <li key={x.store_id} className="px-5 py-2.5 text-[13.5px]">{x.store_name}</li>)}
                </ul>
              ) : <Empty>No store is linked yet.</Empty>}
            </Section>
          )}
          {past.length > 0 && (
            <Section title="Earlier" flush>
              <Table head={[{ label: "Name" }, { label: "Access" }, { label: "From" }, { label: "Until" }]}>
                {past.map((r) => (
                  <tr key={r.id}><td className={td}>{r.staff?.full_name}</td><td className={td}>{ROLE[r.unit_role]}</td><td className={td}>{fmtDate(r.starts_on)}</td><td className={td}>{fmtDate(r.ends_on)}</td></tr>
                ))}
              </Table>
            </Section>
          )}
          {((kids ?? []) as { id: number; name: string; active: boolean }[]).length > 0 && (
            <Section title="Inside this unit" flush>
              <ul className="divide-y divide-cx-line">
                {((kids ?? []) as { id: number; name: string; active: boolean }[]).map((k) => (
                  <li key={k.id} className="flex items-center justify-between px-5 py-2.5 text-[13.5px]">
                    <Link href={`/units/${k.id}`} className="text-cx-text hover:underline">{k.name}</Link>
                    {!k.active && <Status tone="off">Archived</Status>}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
        {canAssign && (
          <div className="space-y-4">
            <Section title="Assign staff" desc={unitHead ? "You are in charge here: you can add staff and view-only people. The head of the area makes someone in charge." : undefined}>
              <ActionForm action={setUnitStaff} className="space-y-3" reset>
                <input type="hidden" name="unit" value={unit.id} />
                <div><label htmlFor="staff" className={labelCls}>Staff member</label>
                  <select id="staff" name="staff" required className={inputCls} defaultValue="">
                    <option value="" disabled>Choose</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}{p.employee_code ? ` (${p.employee_code})` : ""}</option>)}
                  </select></div>
                <div><label htmlFor="role" className={labelCls}>Access</label>
                  <select id="role" name="role" className={inputCls} defaultValue="staff">
                    {canEdit && <option value="head">In charge</option>}<option value="staff">Staff</option><option value="viewer">View only</option>
                  </select></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label htmlFor="starts" className={labelCls}>From</label><input id="starts" name="starts" type="date" defaultValue={today} className={`${inputBase} w-full`} /></div>
                  <div><label htmlFor="ends" className={labelCls}>Until (optional)</label><input id="ends" name="ends" type="date" className={`${inputBase} w-full`} /></div>
                </div>
                <Submit className={`${btnPrimary} w-full`} pending="Saving">Assign</Submit>
                <p className="text-[12px] leading-5 text-cx-faint">You cannot assign yourself. One person can work in several units.</p>
              </ActionForm>
            </Section>
            {canEdit && <Section title="Details">
              <ActionForm action={saveUnit} className="space-y-3">
                <input type="hidden" name="id" value={unit.id} />
                <input type="hidden" name="parent" value={unit.parent_id ?? ""} />
                <input type="hidden" name="active" value={unit.active ? "on" : "off"} />
                <div><label htmlFor="uname" className={labelCls}>Name</label>
                  <input id="uname" name="name" defaultValue={unit.name} maxLength={80} required readOnly={!!unit.legacy_ref} className={inputCls} />
                  {unit.legacy_ref ? <p className="mt-1 text-[12px] text-cx-faint">Rename a hostel in CampusTwin&apos;s hostel list.</p> : null}</div>
                <div><label htmlFor="ucode" className={labelCls}>Short code</label><input id="ucode" name="code" defaultValue={unit.code ?? ""} maxLength={20} readOnly={unit.code === "MAIN"} className={inputCls} /></div>
                <Submit className={btnGhost} pending="Saving">Save</Submit>
              </ActionForm>
            </Section>}
          </div>
        )}
      </div>
    </>
  );
}
