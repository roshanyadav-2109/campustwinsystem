import Link from "@/components/ui/hover-link";
import { redirect } from "next/navigation";
import { can, getConsoleUser } from "@/lib/support";
import * as S from "@/lib/sales";
import { ZoneHeader, ConsoleTable, SearchForm } from "@/components/console/table";
import { btnPrimary, btnGhost, inputCls } from "@/components/console/ui";

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ status?: string; type?: string; owner?: string; due?: string; q?: string }> }) {
  const u = await getConsoleUser();
  if (!u) redirect("/console");
  const sp = await searchParams;
  const owner = sp.owner === undefined || sp.owner === "" ? null : Number(sp.owner);
  const [r, off] = await Promise.all([S.leadList(u.email, { status: sp.status, type: sp.type, owner, due: sp.due === "1", q: sp.q }), can(u, "sales.all") ? S.officers(u.email) : Promise.resolve({ officers: [] as { id: number; name: string }[] })]);
  const rows = r.rows ?? [];
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div>
      <ZoneHeader title="Leads" sub={can(u, "sales.all") ? "All leads." : "Leads assigned to you."}>
        <Link href="/console/sales/new" className={btnPrimary}>New lead</Link>
      </ZoneHeader>
      {r.error && <p className="mb-3 text-[13px] text-cx-bad">{r.error}</p>}
      <div className="mb-3">
        <SearchForm action="/console/sales" defaultValue={sp.q} placeholder="Search institution, contact or email">
          <select name="status" defaultValue={sp.status ?? ""} aria-label="Status" className={`${inputCls} !w-auto`}><option value="">Any status</option>{Object.entries(S.STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select name="type" defaultValue={sp.type ?? ""} aria-label="Type" className={`${inputCls} !w-auto`}><option value="">Any type</option>{Object.entries(S.TYPE_NAME).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          {can(u, "sales.all") && <select name="owner" defaultValue={sp.owner ?? ""} aria-label="CSM" className={`${inputCls} !w-auto`}><option value="">Any CSM</option><option value="0">Not assigned</option>{(off.officers ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>}
          <label className="inline-flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" name="due" value="1" defaultChecked={sp.due === "1"} />Follow-up due</label>
          <button className={btnGhost}>Filter</button>
        </SearchForm>
      </div>
      <ConsoleTable
        rows={rows} rowKey={(l) => l.id} empty="No leads yet. Add one, or wait for a Request a demo form."
        columns={[
          { key: "i", label: "Institution", render: (l) => <Link href={`/console/sales/leads/${l.id}`} className="font-medium text-cx-link hover:underline">{l.institution}</Link> },
          { key: "t", label: "Type", render: (l) => S.TYPE_NAME[l.type] },
          { key: "s", label: "Students", align: "right", render: (l) => (l.students ?? 0).toLocaleString("en-IN") },
          { key: "st", label: "Status", render: (l) => S.STATUS[l.status] },
          { key: "o", label: "CSM", render: (l) => l.owner_name ?? <span className="text-cx-muted">Not assigned</span> },
          { key: "f", label: "Next follow-up", render: (l) => l.next_follow_up ? <span className={l.next_follow_up <= today && !["won", "lost"].includes(l.status) ? "text-cx-bad" : ""}>{S.dmy(l.next_follow_up)}</span> : "-" },
          { key: "src", label: "From", render: (l) => (l.source === "demo_form" ? "Website form" : "Added by hand") },
          { key: "d", label: "Check", render: (l) => (l.dup_count > 0 ? <span className="text-cx-warn">Possible duplicate</span> : "") },
        ]}
      />
    </div>
  );
}
