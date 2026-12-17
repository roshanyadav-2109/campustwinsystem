import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { CAP_STATUS, QUOTA, SEAT_CAT, type CapRow } from "@/lib/selection";
import { phoneText } from "@/lib/leads";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { CapImportForm } from "./import-form";
import { setCapStatus } from "../actions";

export const metadata = { title: "State counselling" };
export const dynamic = "force-dynamic";

const CSV_HELP = "cap_ref, full_name, email, phone, dob (YYYY-MM-DD), category, seat_category, quota, score";

// Seats given by the state's counselling (CAP): the head imports the list; the office marks who reported at the institute.
export default async function Cap({ searchParams }: { searchParams: Promise<{ programme?: string }> }) {
  const ctx = await requireOffice();
  const sp = await searchParams;
  const progId = /^\d{1,18}$/.test(sp.programme ?? "") ? Number(sp.programme) : null;
  const programmes = await programmesOf(ctx);
  let q = loose(ctx.db).from("cap_allotment").select("id, programme_id, round_label, cap_ref, full_name, email, phone, category, seat_category, quota, score, application_id, lead_id, status, reported_at")
    .eq("org_id", ctx.org.id);
  if (progId) q = q.eq("programme_id", progId);
  const { data } = await q.order("programme_id").order("round_label").order("full_name").limit(1000);
  const rows = (data ?? []) as CapRow[];
  const groups = new Map<string, CapRow[]>();
  for (const r of rows) { const k = `${r.programme_id}|${r.round_label}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  const prog = (id: number) => programmes.find((p) => p.id === id)?.name ?? "A programme";
  const act = (r: CapRow, status: string, label: string) => (
    <ActionForm action={setCapStatus}>
      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value={status} />
      <Submit className={status === "cancelled" ? btnQuiet : btnGhost} pending="Saving">{label}</Submit>
    </ActionForm>
  );
  return (
    <div className="max-w-[1180px] space-y-4">
      <PageHeader title="State counselling" sub="Students given a seat here by the state's counselling. Mark them when they report at the institute: a reported student holds the seat." />
      {ctx.isHead && (
        <Section title="Import an allotment list">
          <CapImportForm programmes={programmes.map((p) => ({ id: p.id, name: p.name }))} />
          <p className="mt-4 text-[12.5px] leading-5 text-cx-muted">The first row names the columns: {CSV_HELP}. Needed: cap_ref and full_name. People are matched to an application or enquiry by email, mobile, or name with date of birth.</p>
        </Section>
      )}
      <form action="/selection/cap" className="flex items-end gap-2">
        <div><label htmlFor="programme" className="mb-1 block text-[12px] text-cx-muted">Programme</label>
          <select id="programme" name="programme" defaultValue={progId ?? ""} className={inputBase}><option value="">All</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <button className={btnGhost}>Show</button>
      </form>
      {groups.size ? [...groups.entries()].map(([k, list]) => (
        <Section key={k} title={`${prog(list[0].programme_id)}, ${list[0].round_label}`} desc={`${list.length} students · ${list.filter((r) => r.status === "reported").length} reported`} flush>
          <Table head={[{ label: "Student" }, { label: "CAP reference" }, { label: "Quota" }, { label: "Seat category" }, { label: "Score" }, { label: "Status" }, { label: "Linked to" }, { label: "" }]}>
            {list.map((r) => (
              <tr key={r.id} className="align-top">
                <td className={td}><span className="text-cx-text">{r.full_name}</span><span className="block text-[12.5px] text-cx-muted">{[r.email, phoneText(r.phone)].filter(Boolean).join(" · ")}</span></td>
                <td className={td}>{r.cap_ref}</td>
                <td className={td}>{QUOTA[r.quota] ?? r.quota}</td>
                <td className={td}>{SEAT_CAT[r.seat_category] ?? r.seat_category}</td>
                <td className={td}>{r.score ?? ""}</td>
                <td className={td}>{CAP_STATUS[r.status] ?? r.status}</td>
                <td className={td}>
                  {r.application_id ? <Link href={`/applications/${r.application_id}`} className={linkCls}>Application</Link>
                    : r.lead_id ? <Link href={`/leads/${r.lead_id}`} className={linkCls}>Enquiry</Link> : <span className="text-cx-muted">Not matched</span>}
                </td>
                <td className={`${td} text-right`}>
                  {ctx.isCounsellor && r.status !== "cancelled" && (
                    <div className="flex flex-wrap justify-end gap-2">
                      {r.status !== "reported" && act(r, "reported", "Reported")}
                      {r.status !== "not_reported" && act(r, "not_reported", "Did not report")}
                      {act(r, "cancelled", "Cancel")}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </Section>
      )) : <Section><Empty>No allotment lists imported yet.</Empty></Section>}
    </div>
  );
}
