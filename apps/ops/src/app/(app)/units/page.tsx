import Link from "next/link";
import { requireAdminOrHead, KINDS, KIND_LABEL, KIND_AREA, AREA_LABEL, type UnitKind } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveUnit, archiveUnit } from "./actions";

export const metadata = { title: "Units" };

type Row = { id: number; kind: UnitKind; name: string; code: string | null; parent_id: number | null; active: boolean; legacy_ref: number | null };

// Every hostel, block, mess, library, route group, gate, store, facility zone and asset register of the campus, by kind.
export default async function Units({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const ctx = await requireAdminOrHead();
  const sp = await searchParams;
  const [{ data }, { data: counts }] = await Promise.all([
    loose(ctx.db).schema("ops").from("ops_unit").select("id, kind, name, code, parent_id, active, legacy_ref").order("name"),
    loose(ctx.db).schema("ops").from("ops_unit_staff").select("unit_id"),
  ]);
  const rows = ((data ?? []) as Row[]).filter((r) => sp.archived || r.active);
  const staffCount = new Map<number, number>();
  for (const c of (counts ?? []) as { unit_id: number }[]) staffCount.set(c.unit_id, (staffCount.get(c.unit_id) ?? 0) + 1);
  const canKind = (k: UnitKind) => !ctx.readOnly && (ctx.admin || ctx.writeAreas.includes(KIND_AREA[k]));
  const kinds = KINDS.filter(canKind);
  const tops = ((data ?? []) as Row[]).filter((r) => !r.parent_id && r.active && canKind(r.kind));
  const byKind = KINDS.map((k) => ({ k, list: rows.filter((r) => r.kind === k) })).filter((g) => g.list.length);
  const childrenOf = (id: number) => rows.filter((r) => r.parent_id === id);

  return (
    <>
      <PageHeader title="Units" sub="Each unit has its own staff, who see only that unit. Heads of an area see all its units.">
        <Link href={sp.archived ? "/units" : "/units?archived=1"} className="text-[13px] font-medium text-cx-link hover:underline">{sp.archived ? "Hide archived" : "Show archived"}</Link>
      </PageHeader>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          {byKind.length ? byKind.map(({ k, list }) => (
            <Section key={k} title={`${KIND_LABEL[k]}s`} desc={AREA_LABEL[KIND_AREA[k]]} flush>
              <ul className="divide-y divide-cx-line">
                {list.filter((r) => !r.parent_id || !list.some((p) => p.id === r.parent_id)).map((r) => (
                  <UnitLine key={r.id} r={r} staff={staffCount.get(r.id) ?? 0} canEdit={canKind(r.kind)} sub={childrenOf(r.id)} counts={staffCount} />
                ))}
              </ul>
            </Section>
          )) : <Section><Empty>No units yet. Add the campus&apos;s hostels, libraries, gates and stores on the right.</Empty></Section>}
        </div>
        {kinds.length > 0 && (
          <Section title="Add a unit">
            <ActionForm action={saveUnit} className="space-y-3" reset>
              <div><label htmlFor="kind" className={labelCls}>Kind</label>
                <select id="kind" name="kind" className={inputCls} required>{kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]} ({AREA_LABEL[KIND_AREA[k]]})</option>)}</select></div>
              <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" maxLength={80} required className={inputCls} placeholder="Boys Hostel C" /></div>
              <div><label htmlFor="code" className={labelCls}>Short code (optional)</label><input id="code" name="code" maxLength={20} className={inputCls} /></div>
              <div><label htmlFor="parent" className={labelCls}>Inside (optional)</label>
                <select id="parent" name="parent" className={inputCls} defaultValue="">
                  <option value="">Not inside another unit</option>
                  {tops.map((t) => <option key={t.id} value={t.id}>{t.name} ({KIND_LABEL[t.kind]})</option>)}
                </select>
                <p className="mt-1 text-[12px] text-cx-faint">A block inside a hostel, a reading room inside a library. Staff of the outer unit see the inner one too.</p></div>
              <Submit className={`${btnPrimary} w-full`} pending="Adding">Add unit</Submit>
              <p className="text-[12px] leading-5 text-cx-faint">Hostels come from CampusTwin&apos;s hostel list and appear here by themselves.</p>
            </ActionForm>
          </Section>
        )}
      </div>
    </>
  );
}

function UnitLine({ r, staff, canEdit, sub, counts }: { r: Row; staff: number; canEdit: boolean; sub: Row[]; counts: Map<number, number> }) {
  return (
    <li className="px-5 py-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/units/${r.id}`} className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-cx-text hover:underline">
          {r.name}{r.code ? <span className="ml-1.5 font-normal text-cx-muted">{r.code === "MAIN" ? "· main" : `· ${r.code}`}</span> : null}
        </Link>
        <span className="text-[12.5px] text-cx-muted">{staff ? `${staff} assigned` : "No one assigned"}</span>
        {!r.active && <Status tone="off">Archived</Status>}
        {canEdit && !r.legacy_ref && (
          <ActionForm action={archiveUnit}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Saving">{r.active ? "Archive" : "Bring back"}</Submit></ActionForm>
        )}
      </div>
      {sub.length > 0 && (
        <ul className="mt-1 space-y-1 border-l border-cx-line pl-3">
          {sub.map((c) => (
            <li key={c.id} className="flex items-center gap-3 text-[13px]">
              <Link href={`/units/${c.id}`} className="flex-1 truncate text-cx-text-2 hover:underline">{c.name}</Link>
              <span className="text-[12px] text-cx-muted">{counts.get(c.id) ? `${counts.get(c.id)} assigned` : ""}</span>
              {!c.active && <Status tone="off">Archived</Status>}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
