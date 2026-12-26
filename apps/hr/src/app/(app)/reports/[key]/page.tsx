import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { loadLookups } from "@/lib/lookups";
import { REPORT_FIELDS, LISTS, argsFrom, cell, type Column } from "@/lib/reports";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";

export const dynamic = "force-dynamic";

type Result = { key: string; title: string; columns: Column[]; rows: unknown[][]; more: boolean; note?: string };

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return { title: key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) };
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { key } = await params;
  if (!REPORT_FIELDS[key]) redirect("/reports");
  const sp = await searchParams;
  const get = (n: string) => { const v = sp[n]; return Array.isArray(v) ? v[0] : v; };
  const args = argsFrom(key, get);
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const fields = REPORT_FIELDS[key];
  const needs = fields.some((f) => f.from === "departments" || f.from === "locations");

  const [res, lk, lt] = await Promise.all([
    db.rpc("report", { p_org: ctx.org.id, p_key: key, p_args: args, p_export: false }),
    needs ? loadLookups(db, ctx.org.id) : Promise.resolve(null),
    fields.some((f) => f.from === "leave_types") ? db.from("leave_type").select("id, name").eq("org_id", ctx.org.id).order("name") : Promise.resolve({ data: [] }),
  ]);
  if (res.error && /cannot open this report/i.test(res.error.message)) redirect("/reports");
  const r = res.data as Result | null;

  const lists: Record<string, [string, string][]> = {
    departments: (lk?.departments ?? []).map((o) => [String(o.id), o.name]),
    locations: (lk?.locations ?? []).map((o) => [String(o.id), o.name]),
    categories: LISTS.categories,
    types: LISTS.types,
    leave_types: ((lt.data ?? []) as { id: number; name: string }[]).map((o) => [String(o.id), o.name]),
  };
  const qs = new URLSearchParams(args).toString();

  return (
    <div className="space-y-4">
      <PageHeader show title={r?.title ?? "Report"} sub={<Link href="/reports" className="text-cx-link hover:underline">All reports</Link>}>
        {r && r.rows.length > 0 && <a href={`/reports/${key}/csv${qs ? `?${qs}` : ""}`} className={btnPrimary}>Download CSV</a>}
      </PageHeader>

      <Section title="Filters">
        <form method="get" className="flex flex-wrap items-end gap-3">
          {fields.map((f) => (
            <div key={f.name} className={f.type === "check" ? "flex items-center gap-2 pb-1.5" : undefined}>
              {f.type === "check" ? (
                <>
                  <input id={`f-${f.name}`} name={f.name} type="checkbox" value="1" defaultChecked={get(f.name) === "1"} />
                  <label htmlFor={`f-${f.name}`} className="text-[13px] text-cx-text-2">{f.label}</label>
                </>
              ) : (
                <>
                  <label htmlFor={`f-${f.name}`} className={labelCls}>{f.label}</label>
                  {f.type === "select" ? (
                    <select id={`f-${f.name}`} name={f.name} defaultValue={get(f.name) ?? ""} className={inputCls}>
                      <option value="">{f.from ? "All" : "Default"}</option>
                      {(f.options ?? lists[f.from ?? ""] ?? []).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  ) : (
                    <input id={`f-${f.name}`} name={f.name} type={f.type === "number" ? "number" : f.type} defaultValue={get(f.name) ?? ""} placeholder={f.hint} className={inputCls} />
                  )}
                </>
              )}
            </div>
          ))}
          <button className={btnGhost}>Show</button>
        </form>
      </Section>

      <Section flush>
        {res.error ? (
          <p role="alert" className="px-5 py-6 text-[13.5px] text-cx-bad">{res.error.message}</p>
        ) : r && r.rows.length ? (
          <>
            <Table head={r.columns.map((c) => ({ label: c.label, right: c.kind !== "text" && c.kind !== "date" }))}>
              {r.rows.map((row, i) => (
                <tr key={i} className={String(row[0]) === "Total" || String(row[0]) === "Whole period" ? "bg-cx-raised font-medium" : undefined}>
                  {row.map((v, j) => {
                    const c = r.columns[j];
                    return <td key={j} className={`${td} ${c.kind !== "text" && c.kind !== "date" ? "text-right tabular-nums" : ""}`}>{cell(v, c.kind)}</td>;
                  })}
                </tr>
              ))}
            </Table>
            {r.more && <p className="border-t border-cx-line px-5 py-3 text-[13px] text-cx-muted">Showing the first {r.rows.length} rows. Download the CSV for the rest.</p>}
            {r.note && <p className="border-t border-cx-line px-5 py-3 text-[12.5px] text-cx-muted">{r.note}</p>}
          </>
        ) : <Empty>Nothing found. Change the filters and press Show.</Empty>}
      </Section>
    </div>
  );
}
