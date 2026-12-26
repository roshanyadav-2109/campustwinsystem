import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST, addDays } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, inputBase, labelCls, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { AssetForm, type AssetRow } from "@/lib/facilities/asset-form";
import { ASSET_EVENTS, ASSET_STATUS, assetStatusLabel, eventLabel, money, WO_STATUS, REQ_STATUS, fmtWhen } from "@/lib/facilities/labels";
import { addEvent, decideReturn } from "../actions";
import { ownFields, ownValue } from "@/lib/facilities/asset-list";
import { presignGetNamed, storageReady } from "@/lib/r2";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Asset" };

// One asset: details, warranty and AMC, history (service, repairs, moves), its work orders and reported problems.
export default async function AssetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const ctx = await getOpsCtx();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const sp = await searchParams;
  const db = loose(ctx.db);
  const { data } = await withPeople(db, db.schema("ops").from("asset").select("*, facility:facility!facility_id(name)").eq("id", id).maybeSingle(), [staffLink("assigned_staff_id", "holder")]);
  if (!data) notFound();
  const a = data as AssetRow & { facility: { name: string } | null; holder: { full_name: string } | null };
  const unit = ctx.units.find((u) => u.id === a.unit_id);
  const units = ctx.units.filter((u) => (u.kind === "asset_store" || u.kind === "facility_zone") && u.active);
  // a person named for this category (1130) may change it wherever it is kept
  const { data: mine } = await db.rpc("ops_my_asset_categories");
  const byCategory = ((mine ?? []) as string[]).includes((a.category ?? "").trim().toLowerCase());
  const canEdit = !ctx.readOnly && ((!!unit && unit.myRole !== "viewer") || byCategory);
  const editing = canEdit && !!sp.edit;
  const [{ data: ev }, { data: wos }, { data: reqs }, facRes, staffRes, { data: finData }] = await Promise.all([
    withPeople(db, db.schema("ops").from("asset_event").select("id, kind, on_date, cost, note, work_order_id, from_unit_id, to_unit_id, by_staff_id").eq("asset_id", id).order("on_date", { ascending: false }).order("id", { ascending: false }).limit(200), [staffLink("by_staff_id", "by")]),
    db.schema("ops").from("work_order").select("id, title, status, request_id, finished_at, created_at").eq("asset_id", id).order("id", { ascending: false }).limit(50),
    db.schema("ops").from("maintenance_request").select("id, title, status, created_at").eq("asset_id", id).order("id", { ascending: false }).limit(50),
    canEdit ? db.schema("ops").from("facility").select("id, name").eq("active", true).order("name").limit(2000) : Promise.resolve({ data: [] }),
    canEdit ? db.rpc("fac_staff_options") : Promise.resolve({ data: [] }),
    // Finance's part of this asset (cost, depreciation), when the institution links Operations and Finance (0584)
    db.rpc("ops_asset_finance", { p_asset: id }),
  ]);
  const [fields, { data: retData }] = await Promise.all([
    ownFields(db),
    // requests to return it (1140): the database shows them to the person in charge and to viewers of the place
    withPeople(db, db.schema("ops").from("asset_return").select("id, staff_id, note, photos, status, condition, reply, created_at").eq("asset_id", id).order("id", { ascending: false }).limit(20), [staffLink("staff_id", "staff")]),
  ]);
  const returns = await Promise.all(((retData ?? []) as { id: number; note: string | null; photos: string[]; status: string; condition: string | null; reply: string | null; created_at: string; staff: { full_name: string } | null }[])
    .map(async (r) => ({ ...r, links: storageReady() ? await Promise.all(r.photos.map((k, i) => presignGetNamed(k, `return-${r.id}-${i + 1}.${k.split(".").pop()}`).catch(() => null))) : [] })));
  const mineFields = fields.filter((f) => f.category.trim().toLowerCase() === (a.category ?? "").trim().toLowerCase());
  const fin = finData as { status: string; books: string; tag: string | null; cost: number | null; depreciation: number | null } | null;
  const staff = ((staffRes.data ?? []) as { id: number; full_name: string }[]).map((x) => ({ id: x.id, name: x.full_name }));
  const unitName = new Map(ctx.units.map((u) => [u.id, u.name]));
  const today = todayIST();
  const amcTone = !a.amc_to ? "off" : a.amc_to < today ? "bad" : a.amc_to <= addDays(today, 30) ? "warn" : "ok";
  const spent = ((ev ?? []) as { cost: number | null }[]).reduce((n, e) => n + (Number(e.cost) || 0), 0);

  return (
    <>
      <PageHeader title={`${a.code} · ${a.name}`} sub={<>{a.category ?? ""}{a.facility ? ` · ${a.facility.name}` : ""}{unit ? ` · ${unit.name}` : ""}{a.holder ? ` · with ${a.holder.full_name}` : ""}</>}>
        <Status tone={a.status === "in_use" || a.status === "in_store" ? "ok" : a.status === "under_repair" ? "warn" : "off"}>{assetStatusLabel(a.status)}</Status>
        {canEdit && !editing && <Link className={btnGhost} href="?edit=1">Edit</Link>}
        {!ctx.readOnly && <Link className={btnGhost} href={`/maintenance?asset=${id}`}>Report a problem</Link>}
      </PageHeader>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          {editing ? (
            <Section title="Edit asset" right={<Link className={linkCls} href={`/assets/${id}`}>Cancel</Link>}>
              <AssetForm a={a} units={[...units.filter((u) => u.myRole !== "viewer" || u.id === a.unit_id).map((u) => ({ id: u.id, name: u.name })), ...(units.some((u) => u.id === a.unit_id) ? [] : [{ id: a.unit_id, name: unit?.name ?? "Where it is now" }])]} facilities={(facRes.data ?? []) as { id: number; name: string }[]} staff={staff} fields={fields} />
            </Section>
          ) : (
            <Section title="Details">
              <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-1.5 text-[13.5px]">
                {(a.make || a.model) && <><dt className="text-cx-muted">Make and model</dt><dd>{[a.make, a.model].filter(Boolean).join(" ")}</dd></>}
                {a.serial_no && <><dt className="text-cx-muted">Serial no.</dt><dd>{a.serial_no}</dd></>}
                {mineFields.map((f) => a.extra?.[String(f.id)] && <Fragment key={f.id}><dt className="text-cx-muted">{f.name}</dt><dd>{f.kind === "date" ? fmtDate(a.extra[String(f.id)]) : ownValue(f, a.extra[String(f.id)])}</dd></Fragment>)}
                {a.sub_category && <><dt className="text-cx-muted">Sub-category</dt><dd>{a.sub_category}</dd></>}
                {(a.insurer || a.insured_to) && <><dt className="text-cx-muted">Insurance</dt><dd>{a.insured_to ? <Status tone={a.insured_to < today ? "bad" : a.insured_to <= addDays(today, 30) ? "warn" : "ok"}>{a.insured_to < today ? "Ended " : "Until "}{fmtDate(a.insured_to)}</Status> : "No end date"}<span className="block text-cx-text-2">{[a.insurer, a.policy_no && `policy ${a.policy_no}`].filter(Boolean).join(", ")}</span></dd></>}
                <dt className="text-cx-muted">Bought</dt><dd>{[fmtDate(a.purchase_date), money(a.purchase_value), a.supplier, a.invoice_no && `invoice ${a.invoice_no}`].filter(Boolean).join(" · ") || "Not recorded"}</dd>
                <dt className="text-cx-muted">Warranty</dt><dd>{a.warranty_to ? <Status tone={a.warranty_to < today ? "off" : a.warranty_to <= addDays(today, 30) ? "warn" : "ok"}>{a.warranty_to < today ? "Ended " : "Until "}{fmtDate(a.warranty_to)}</Status> : "None recorded"}</dd>
                <dt className="text-cx-muted">AMC</dt><dd>{a.amc_to ? <><Status tone={amcTone}>{fmtDate(a.amc_from)} to {fmtDate(a.amc_to)}{a.amc_to < today ? " (lapsed)" : ""}</Status>
                  <span className="block text-cx-text-2">{[a.amc_vendor, a.amc_contact, a.amc_cost != null && money(a.amc_cost), a.amc_visits_per_year && `${a.amc_visits_per_year} visits a year`].filter(Boolean).join(" · ")}</span></> : "No AMC"}</dd>
                {fin && <><dt className="text-cx-muted">In the accounts</dt><dd>{fin.status === "linked" && fin.tag
                  ? <>{fin.books}: asset {fin.tag} · cost {money(fin.cost)} · depreciation so far {money(fin.depreciation)}</>
                  : <span className="text-cx-muted">Waiting for {fin.books} to add it to the asset register</span>}</dd></>}
                <dt className="text-cx-muted">Spent on it</dt><dd>{money(spent)} <span className="text-cx-muted">(service and repairs recorded)</span></dd>
                {a.notes && <><dt className="text-cx-muted">Notes</dt><dd className="whitespace-pre-line">{a.notes}</dd></>}
              </dl>
            </Section>
          )}
          {returns.length > 0 && (
            <Section title="Return requests" flush>
              <ul className="divide-y divide-cx-line text-[13px]">
                {returns.map((r) => (
                  <li key={r.id} className="space-y-1.5 px-5 py-3 text-cx-text-2">
                    <p><b className="font-medium text-cx-text">{r.staff?.full_name}</b> <span className="text-cx-muted">{fmtWhen(r.created_at)}</span>{" "}
                      <Status tone={r.status === "asked" ? "warn" : r.status === "accepted" ? "ok" : "off"}>{r.status === "asked" ? "Waiting" : r.status === "accepted" ? "Accepted" : r.status === "sent_back" ? "Sent back" : "Closed"}</Status></p>
                    {r.note && <p className="whitespace-pre-line">{r.note}</p>}
                    {r.links.length > 0 && <p className="flex gap-3">{r.links.map((l, i) => l && <a key={i} href={l} target="_blank" rel="noreferrer" className={linkCls}>Picture {i + 1}</a>)}</p>}
                    {(r.condition || r.reply) && <p className="text-cx-muted">{[r.condition && `Condition: ${r.condition === "not_working" ? "not working" : r.condition}`, r.reply].filter(Boolean).join(". ")}</p>}
                    {r.status === "asked" && canEdit && (
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <ActionForm action={decideReturn} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="accept" />
                          <select name="condition" required defaultValue="" aria-label="Condition" className={inputBase}><option value="" disabled>Condition</option><option value="good">Good</option><option value="damaged">Damaged</option><option value="not_working">Not working</option></select>
                          <input name="reply" maxLength={300} placeholder="Note" aria-label="Note" className={inputBase} />
                          <Submit className={btnPrimary} pending="Saving">Accept return</Submit>
                        </ActionForm>
                        <ActionForm action={decideReturn} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="back" />
                          <input name="reply" required minLength={3} maxLength={300} placeholder="Why it is sent back" aria-label="Why it is sent back" className={inputBase} />
                          <Submit className={btnGhost} pending="Saving">Send back</Submit>
                        </ActionForm>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Section title="History" flush>
            {(ev ?? []).length ? (
              <ul className="divide-y divide-cx-line text-[13px]">
                {((ev ?? []) as { id: number; kind: string; on_date: string; cost: number | null; note: string | null; work_order_id: number | null; from_unit_id: number | null; to_unit_id: number | null; by: { full_name: string } | null }[]).map((e) => (
                  <li key={e.id} className="flex gap-3 px-5 py-2">
                    <span className="w-24 shrink-0 text-cx-muted">{fmtDate(e.on_date)}</span>
                    <span className="min-w-0 flex-1 text-cx-text-2"><b className="font-medium text-cx-text">{eventLabel(e.kind)}</b>
                      {e.kind === "move" && ` from ${unitName.get(e.from_unit_id ?? 0) ?? "elsewhere"} to ${unitName.get(e.to_unit_id ?? 0) ?? "elsewhere"}`}
                      {e.cost != null ? ` · ${money(e.cost)}` : ""}{e.by ? ` · ${e.by.full_name}` : ""}
                      {e.work_order_id && <> · <Link className={linkCls} href={`/maintenance/work/${e.work_order_id}`}>work order #{e.work_order_id}</Link></>}
                      {e.note && <span className="block">{e.note}</span>}</span>
                  </li>
                ))}
              </ul>
            ) : <Empty>No history yet.</Empty>}
          </Section>
          {((wos ?? []).length > 0 || (reqs ?? []).length > 0) && (
            <Section title="Work and problems" flush>
              <ul className="divide-y divide-cx-line text-[13px]">
                {((wos ?? []) as { id: number; title: string; status: string; request_id: number | null; created_at: string }[]).map((w) => (
                  <li key={`w${w.id}`} className="flex gap-3 px-5 py-2"><span className="w-28 shrink-0 text-cx-muted">{fmtWhen(w.created_at)}</span>
                    <Link className="flex-1 text-cx-text hover:underline" href={w.request_id ? `/maintenance/${w.request_id}` : `/maintenance/work/${w.id}`}>#{w.id} {w.title}</Link><span className="text-cx-muted">{WO_STATUS[w.status]}</span></li>
                ))}
                {((reqs ?? []) as { id: number; title: string; status: string; created_at: string }[]).filter((r) => !((wos ?? []) as { request_id: number | null }[]).some((w) => w.request_id === r.id)).map((r) => (
                  <li key={`r${r.id}`} className="flex gap-3 px-5 py-2"><span className="w-28 shrink-0 text-cx-muted">{fmtWhen(r.created_at)}</span>
                    <Link className="flex-1 text-cx-text hover:underline" href={`/maintenance/${r.id}`}>Request #{r.id} {r.title}</Link><span className="text-cx-muted">{REQ_STATUS[r.status]}</span></li>
                ))}
              </ul>
            </Section>
          )}
        </div>
        {canEdit && (
          <Section title="Record what happened">
            <ActionForm action={addEvent} className="space-y-3" reset>
              <input type="hidden" name="asset" value={id} />
              <div className="grid grid-cols-2 gap-2">
                <div><label htmlFor="kind" className={labelCls}>What</label><select id="kind" name="kind" defaultValue="service" className={inputCls}>{ASSET_EVENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                <div><label htmlFor="on_date" className={labelCls}>On</label><input id="on_date" name="on_date" type="date" defaultValue={today} className={inputCls} /></div>
              </div>
              <div><label htmlFor="to_unit" className={labelCls}>Moved to (for a move)</label><select id="to_unit" name="to_unit" defaultValue="" className={inputCls}><option value="">Not a move</option>{units.filter((u) => u.id !== a.unit_id && u.myRole !== "viewer").map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
              <div><label htmlFor="person" className={labelCls}>Issued to (for “issued to a person”)</label><select id="person" name="person" defaultValue="" className={inputCls}><option value="">Nobody</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
              <div><label htmlFor="status" className={labelCls}>New status (for “status changed”)</label><select id="status" name="status" defaultValue={a.status} className={inputCls}>{ASSET_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div><label htmlFor="cost" className={labelCls}>Cost (₹, optional)</label><input id="cost" name="cost" inputMode="decimal" className={`${inputBase} w-full`} /></div>
              <div><label htmlFor="note" className={labelCls}>Note</label><input id="note" name="note" maxLength={1000} className={inputCls} placeholder="Needed for a write-off or status change" /></div>
              <Submit className={`${btnPrimary} w-full`} pending="Saving">Save</Submit>
              <p className="text-[12px] text-cx-faint">Repairs and services done through work orders are added here by themselves. History cannot be changed.</p>
            </ActionForm>
          </Section>
        )}
      </div>
    </>
  );
}
