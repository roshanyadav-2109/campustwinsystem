import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx, seesArea } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST, addDays } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, btnGhost, btnPrimary, inputBase, labelCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setCategoryPerson, addField, removeField } from "./actions";
import { SHOW, assetQuery, ownFields } from "@/lib/facilities/asset-list";
import { AssetForm } from "@/lib/facilities/asset-form";
import { assetStatusLabel, money } from "@/lib/facilities/labels";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Assets" };

type Row = { id: number; unit_id: number; code: string; name: string; category: string | null; sub_category: string | null; status: string; warranty_to: string | null; amc_to: string | null; amc_vendor: string | null;
  purchase_value: number | null; facility: { name: string } | null; holder: { full_name: string } | null };

// The asset register: what the campus owns, where it is, who has it, and when warranty and AMC run out.
export default async function Assets({ searchParams }: { searchParams: Promise<{ show?: string; q?: string; unit?: string; add?: string; people?: string; fields?: string }> }) {
  const ctx = await getOpsCtx();
  if (!seesArea(ctx, "assets") && !seesArea(ctx, "facilities")) redirect("/home");
  const sp = await searchParams;
  const units = ctx.units.filter((u) => (u.kind === "asset_store" || u.kind === "facility_zone") && u.active);
  const writable = ctx.readOnly ? [] : units.filter((u) => u.myRole !== "viewer");
  const today = todayIST();
  const db = loose(ctx.db);
  const { q, show, term } = assetQuery(db, "id, unit_id, code, name, category, sub_category, status, warranty_to, amc_to, amc_vendor, purchase_value, assigned_staff_id, facility:facility!facility_id(name)", sp);
  const adding = !!sp.add && writable.length > 0;
  const [{ data }, { data: sum }, facRes, staffRes, { data: peopleData }] = await Promise.all([
    withPeople(db, q.order("code").limit(500), [staffLink("assigned_staff_id", "holder")]),
    db.rpc("facilities_summary"),
    adding ? db.schema("ops").from("facility").select("id, name").eq("active", true).order("name").limit(2000) : Promise.resolve({ data: [] }),
    adding ? db.rpc("fac_staff_options") : Promise.resolve({ data: [] }),
    // only the office and the head of facilities get an answer (1130)
    db.rpc("ops_asset_category_people"),
  ]);
  const [fields, { data: waiting }] = await Promise.all([
    ownFields(db),
    withPeople(db, db.schema("ops").from("asset_return").select("id, staff_id, created_at, asset:asset!asset_id(id, code, name)").eq("status", "asked").order("id").limit(200), [staffLink("staff_id", "staff")]),
  ]);
  const returns = ((waiting ?? []) as { id: number; created_at: string; asset: { id: number; code: string; name: string } | null; staff: { full_name: string } | null }[]).filter((r) => r.asset);
  const cat = (peopleData ?? null) as { people: { category: string; staff_id: number; name: string }[]; categories: string[]; staff: { id: number; name: string }[] } | null;
  const people = !!sp.people && !!cat && !ctx.readOnly;
  const managing = !!sp.fields && !!cat && !ctx.readOnly;
  const download = `/assets/export?${new URLSearchParams(Object.entries({ show, q: sp.q ?? "", unit: sp.unit ?? "" }).filter(([, v]) => v))}`;
  const rows = (data ?? []) as Row[];
  // a scanned or typed tag that matches one asset exactly opens it
  const exact = term ? rows.filter((r) => r.code.toLowerCase() === term.toLowerCase()) : [];
  if (exact.length === 1) redirect(`/assets/${exact[0].id}`);
  const s = (sum ?? {}) as Record<string, number>;
  const unitName = new Map(units.map((u) => [u.id, u.name]));
  const soon = (d: string | null, days: number) => !!d && d >= today && d <= addDays(today, days);

  return (
    <>
      <PageHeader title="Assets" sub="Everything the campus owns that needs looking after: where it is, who has it, warranty and AMC.">
        {cat && !ctx.readOnly && !people && <Link className={btnGhost} href="?people=1">Who looks after what</Link>}
        {cat && !ctx.readOnly && !managing && <Link className={btnGhost} href="?fields=1">Extra fields</Link>}
        <a className={btnGhost} href={download}>Download list</a>
        {writable.length > 0 && !adding && <Link className={btnGhost} href="?add=1">Add an asset</Link>}
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Assets" value={s.assets ?? 0} />
        <Kpi label="Warranty ends in 30 days" value={s.warranty_30d ?? 0} />
        <Kpi label="AMC ends in 30 days" value={s.amc_30d ?? 0} />
        <Kpi label="AMC lapsed (90 days)" value={s.amc_lapsed ?? 0} />
      </div>
      {returns.length > 0 && (
        <div className="mb-4">
          <Section title="Returns waiting" flush>
            <Table head={[{ label: "Asset" }, { label: "From" }, { label: "Asked on" }]}>
              {returns.map((r) => (
                <tr key={r.id}><td className={td}><Link className="text-cx-text hover:underline" href={`/assets/${r.asset!.id}`}>{r.asset!.code} {r.asset!.name}</Link></td>
                  <td className={td}>{r.staff?.full_name}</td><td className={td}>{fmtDate(r.created_at.slice(0, 10))}</td></tr>
              ))}
            </Table>
          </Section>
        </div>
      )}
      {managing && cat && (
        <div className="mb-4">
          <Section title="Extra fields" right={<Link className="text-[13px] text-cx-link hover:underline" href="/assets">Close</Link>} flush>
            {fields.length > 0 && (
              <Table head={[{ label: "Category" }, { label: "Field" }, { label: "Kind" }, { label: "" }]}>
                {fields.map((x) => (
                  <tr key={x.id}><td className={td}>{x.category}</td><td className={td}>{x.name}{x.required && " (needed)"}</td><td className={td}>{x.kind === "yesno" ? "Yes or no" : x.kind === "number" ? "Number" : x.kind === "date" ? "Date" : "Text"}</td>
                    <td className={`${td} text-right`}><ActionForm action={removeField}><input type="hidden" name="id" value={x.id} /><Submit className={btnGhost} pending="Removing">Remove</Submit></ActionForm></td></tr>
                ))}
              </Table>
            )}
            <ActionForm action={addField} className="flex flex-wrap items-end gap-2 px-5 py-4" reset>
              <div><label className={labelCls} htmlFor="fcat">Category</label><input id="fcat" name="category" list="fcats" required maxLength={60} className={inputBase} />
                <datalist id="fcats">{cat.categories.map((c) => <option key={c} value={c} />)}</datalist></div>
              <div><label className={labelCls} htmlFor="fname">Field name</label><input id="fname" name="name" required maxLength={40} className={inputBase} /></div>
              <div><label className={labelCls} htmlFor="fkind">Kind</label><select id="fkind" name="kind" defaultValue="text" className={inputBase}><option value="text">Text</option><option value="number">Number</option><option value="date">Date</option><option value="yesno">Yes or no</option></select></div>
              <label className="flex items-center gap-1.5 py-1.5 text-[13px]"><input type="checkbox" name="required" /> Needed</label>
              <Submit className={btnPrimary} pending="Saving">Add field</Submit>
            </ActionForm>
          </Section>
        </div>
      )}
      {people && cat && (
        <div className="mb-4">
          <Section title="Who looks after what" right={<Link className="text-[13px] text-cx-link hover:underline" href="/assets">Close</Link>} flush>
            {cat.people.length > 0 && (
              <Table head={[{ label: "Category" }, { label: "Person" }, { label: "" }]}>
                {cat.people.map((p) => (
                  <tr key={`${p.category}-${p.staff_id}`}><td className={td}>{p.category}</td><td className={td}>{p.name}</td>
                    <td className={`${td} text-right`}><ActionForm action={setCategoryPerson}><input type="hidden" name="category" value={p.category} /><input type="hidden" name="staff" value={p.staff_id} /><input type="hidden" name="on" value="0" /><Submit className={btnGhost} pending="Removing">Remove</Submit></ActionForm></td></tr>
                ))}
              </Table>
            )}
            <ActionForm action={setCategoryPerson} className="flex flex-wrap items-end gap-2 px-5 py-4" reset>
              <div><label className={labelCls} htmlFor="cat">Category</label><input id="cat" name="category" list="cats" required maxLength={60} className={inputBase} />
                <datalist id="cats">{cat.categories.map((c) => <option key={c} value={c} />)}</datalist></div>
              <div><label className={labelCls} htmlFor="who">Person</label><select id="who" name="staff" required defaultValue="" className={inputBase}><option value="" disabled>Choose</option>{cat.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
              <Submit className={btnPrimary} pending="Saving">Add person</Submit>
              <p className="w-full text-[12.5px] text-cx-muted">They can see and change assets of that category in every zone and store.</p>
            </ActionForm>
          </Section>
        </div>
      )}
      <div className={adding ? "grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]" : ""}>
        <Section flush title={`${rows.length}${rows.length === 500 ? "+" : ""} asset${rows.length === 1 ? "" : "s"}`} right={
          <form className="flex flex-wrap items-center gap-2 text-[13px]">
            <input name="q" defaultValue={sp.q ?? ""} placeholder="Scan or type a tag, name, serial" aria-label="Search" autoComplete="off" className="w-40 rounded-md border border-cx-line-strong bg-cx-card px-2 py-1" />
            <select name="show" defaultValue={show} aria-label="Show" className="rounded-md border border-cx-line-strong bg-cx-card px-2 py-1">{SHOW.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            {units.length > 1 && <select name="unit" defaultValue={sp.unit ?? ""} aria-label="Where" className="rounded-md border border-cx-line-strong bg-cx-card px-2 py-1"><option value="">Everywhere</option>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>}
            <button type="submit" className={btnGhost}>Show</button>
          </form>}>
          {rows.length ? (
            <Table head={[{ label: "Tag" }, { label: "Asset" }, { label: "Where" }, { label: "Status" }, { label: "Warranty" }, { label: "AMC" }, { label: "Cost", right: true }]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={`${td} whitespace-nowrap font-medium`}><Link className="text-cx-text hover:underline" href={`/assets/${r.id}`}>{r.code}</Link></td>
                  <td className={td}>{r.name}{r.category ? <span className="block text-[12px] text-cx-muted">{[r.category, r.sub_category].filter(Boolean).join(", ")}</span> : null}</td>
                  <td className={td}>{r.facility?.name ?? unitName.get(r.unit_id) ?? ""}{r.holder ? <span className="block text-[12px] text-cx-muted">with {r.holder.full_name}</span> : null}</td>
                  <td className={td}><Status tone={r.status === "in_use" || r.status === "in_store" ? "ok" : r.status === "under_repair" ? "warn" : "off"}>{assetStatusLabel(r.status)}</Status></td>
                  <td className={td}>{r.warranty_to ? <Status tone={r.warranty_to < today ? "off" : soon(r.warranty_to, 30) ? "warn" : "ok"}>{fmtDate(r.warranty_to)}</Status> : ""}</td>
                  <td className={td}>{r.amc_to ? <Status tone={r.amc_to < today ? "bad" : soon(r.amc_to, 30) ? "warn" : "ok"}>{fmtDate(r.amc_to)}</Status> : ""}{r.amc_vendor ? <span className="block text-[12px] text-cx-muted">{r.amc_vendor}</span> : null}</td>
                  <td className={`${td} text-right tabular-nums`}>{money(r.purchase_value)}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>{writable.length ? "No assets here yet. Add one to start the register." : "No assets here."}</Empty>}
        </Section>
        {adding && (
          <section className="rounded-[10px] border border-cx-line bg-cx-card p-5">
            <div className="mb-3 flex items-center justify-between"><h2 className="text-[16px] font-semibold">Add an asset</h2><Link className="text-[13px] text-cx-link hover:underline" href="/assets">Close</Link></div>
            <AssetForm fields={fields} units={writable.map((u) => ({ id: u.id, name: u.name }))} facilities={(facRes.data ?? []) as { id: number; name: string }[]}
              staff={((staffRes.data ?? []) as { id: number; full_name: string }[]).map((x) => ({ id: x.id, name: x.full_name }))} />
          </section>
        )}
      </div>
    </>
  );
}
