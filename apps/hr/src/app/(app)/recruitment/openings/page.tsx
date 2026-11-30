import Link from "next/link";
import { requireEditor } from "@/lib/editor";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { OPENING_STATUS } from "@/lib/recruit";
import { loadLookups, nameOf } from "@/lib/lookups";
import { PageHeader, Section, Empty, Status, Table, td, btnPrimary } from "@/components/ui";
import { OpeningForm } from "./opening-form";

export const metadata = { title: "Openings" };

type Op = { id: number; title: string; department_id: number | null; location_id: number | null; status: string; closes_on: string | null; positions: number; is_public: boolean };

export default async function Openings() {
  const ctx = await requireEditor();
  const db = loose(ctx.db);
  const [{ data }, { data: apps }, lk, { data: reqs }] = await Promise.all([
    db.from("opening").select("id, title, department_id, location_id, status, closes_on, positions, is_public").eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(200),
    db.from("application").select("opening_id, stage").eq("org_id", ctx.org.id).limit(5000),
    loadLookups(db, ctx.org.id),
    db.from("requisition").select("id, title, positions").eq("org_id", ctx.org.id).eq("status", "approved").order("created_at", { ascending: false }).limit(100),
  ]);
  const rows = (data ?? []) as Op[];
  const n = new Map<number, number>();
  for (const a of (apps ?? []) as { opening_id: number; stage: string }[]) if (!["rejected", "withdrawn"].includes(a.stage)) n.set(a.opening_id, (n.get(a.opening_id) ?? 0) + 1);

  return (
    <div>
      <PageHeader title="Openings" sub="Posts on your careers page">
        <Link href="#new" className={btnPrimary}>New opening</Link>
      </PageHeader>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Post" }, { label: "Where" }, { label: "Candidates", right: true }, { label: "Closes" }, { label: "Status" }]}>
            {rows.map((o) => (
              <tr key={o.id} className="border-t border-cx-line">
                <td className={td}><Link href={`/recruitment/openings/${o.id}`} className="font-medium text-cx-text hover:underline">{o.title}</Link>
                  <p className="text-[12.5px] text-cx-muted">{o.positions} {o.positions === 1 ? "position" : "positions"}{o.is_public ? "" : " · not on the careers page"}</p></td>
                <td className={td}>{[nameOf(lk.departments, o.department_id), nameOf(lk.locations, o.location_id)].filter(Boolean).join(", ")}</td>
                <td className={`${td} text-right tabular-nums`}>{n.get(o.id) ?? 0}</td>
                <td className={td}>{o.closes_on ? fmtDate(o.closes_on) : ""}</td>
                <td className={td}><Status tone={o.status === "open" ? "ok" : o.status === "draft" ? "warn" : "off"}>{OPENING_STATUS[o.status]}</Status></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No openings yet.</Empty>}
      </Section>
      <div id="new" className="mt-4">
        <Section title="New opening" desc="It stays a draft until you open it. If it comes from a requisition, the requisition must be approved first.">
          <OpeningForm lk={lk} reqs={(reqs ?? []) as { id: number; title: string; positions: number }[]} />
        </Section>
      </div>
    </div>
  );
}
