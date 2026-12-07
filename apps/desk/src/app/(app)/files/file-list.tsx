import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PRIORITY_LABEL } from "@/lib/format";
import { ACTION_LABEL, DECISION_LABEL, heldText, type FileRow } from "@/lib/eoffice";
import { Section, Empty, Table, td, Status, inputBase, btnGhost, linkCls } from "@/components/ui";

// One box of files (with me, pending, sent, open, overdue, closed, archived). The database lists only files this person may see.
export async function FileList({ box, days, q }: { box: string; days?: number; q?: string }) {
  const ctx = await getCtx();
  const { data } = await loose(ctx.db).rpc("eo_list", { p_org: ctx.org.id, p_box: box, p_days: box === "pending" ? days ?? 3 : null, p_q: q || null });
  const rows = (data ?? []) as FileRow[];
  const mine = box === "inbox" || box === "pending";
  const base = box === "inbox" ? "/files" : `/files/list/${box}`;
  const empty: Record<string, string> = {
    inbox: "No file is with you.", pending: `No file has been with you for ${days ?? 3} days or more.`, sent: "Nothing you sent is still open.", open: "No open files.",
    overdue: "No file is past the limit.", closed: "No closed files.", archived: "Nothing archived.",
  };
  return (
    <Section flush>
      <form action={base} className="flex flex-wrap items-center gap-2 border-b border-cx-line px-5 py-3">
        <input name="q" defaultValue={q ?? ""} placeholder="File number or subject" aria-label="Search files" className={`${inputBase} w-64`} />
        {box === "pending" && <label className="flex items-center gap-2 text-[13px] text-cx-text-2">Held for at least <input name="days" type="number" min={1} max={365} defaultValue={days ?? 3} className={`${inputBase} w-20`} /> days</label>}
        <button className={btnGhost}>Search</button>
        <Link href={`/api/eoffice-export?r=files&box=${box}${box === "pending" ? `&days=${days ?? 3}` : ""}`} className={`${linkCls} ml-auto text-[13px]`}>Download CSV</Link>
      </form>
      {rows.length ? (
        <Table head={[{ label: "File" }, { label: "Subject" }, { label: mine ? "From" : "With" }, { label: "Asked" }, { label: "Priority" }, { label: box === "closed" || box === "archived" ? "Closed" : "Held" }]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className={`${td} whitespace-nowrap`}><Link href={`/files/${r.id}`} className={linkCls}>{r.file_no}</Link></td>
              <td className={`${td} max-w-[26rem]`}>
                <Link href={`/files/${r.id}`} className="block truncate text-cx-text hover:underline">{r.subject}</Link>
                <span className="text-[12.5px] text-cx-muted">{[r.category, r.confidential ? "Confidential" : null].filter(Boolean).join(", ")}</span>
              </td>
              <td className={td}>{mine ? r.from_name ?? "Started by you" : r.with_name ? `${r.with_name}${r.with_position ? `, ${r.with_position}` : ""}` : ""}</td>
              <td className={td}>{r.status === "closed" ? DECISION_LABEL[r.decision ?? ""] ?? "Closed" : ACTION_LABEL[r.action ?? ""] ?? ""}</td>
              <td className={td}>{PRIORITY_LABEL[r.priority] ?? r.priority}</td>
              <td className={`${td} whitespace-nowrap`}>
                {r.status === "closed" ? fmtDate(r.closed_at) : <Status tone={r.overdue ? "bad" : "off"}>{heldText(r.days_held)}{r.overdue ? ", overdue" : ""}</Status>}
              </td>
            </tr>
          ))}
        </Table>
      ) : <Empty>{q ? "No file matches." : empty[box] ?? "Nothing here."}</Empty>}
    </Section>
  );
}
