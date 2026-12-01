import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { amt, fmtDate, KIND_LABEL } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { makeRegular } from "../depth-actions";

export const metadata = { title: "Memo and optional vouchers" };

type V = { id: number; kind: string; date: string; book_mode: string; narration: string | null; amount: string | null; party: { name: string } | null };

export default async function Memo() {
  const { db, org, canWrite } = await requireBooks();
  const l = loose(db);
  const [{ data }, { data: rev }] = await Promise.all([
    l.from("voucher").select("id, kind, date, book_mode, narration, amount, party:party!voucher_org_id_party_id_fkey(name)").eq("org_id", org.id).eq("status", "draft").neq("book_mode", "regular").order("date", { ascending: false }).limit(500),
    l.from("voucher").select("id, number, date, reverse_on, narration").eq("org_id", org.id).eq("kind", "journal").eq("status", "posted").not("reverse_on", "is", null).order("reverse_on", { ascending: false }).limit(200),
  ]);
  const list = (data ?? []) as unknown as V[];
  const reversing = (rev ?? []) as { id: number; number: string; date: string; reverse_on: string; narration: string | null }[];
  return (
    <div>
      <PageHeader title="Memo and optional vouchers" sub="Kept apart from the books. They cannot be posted until you make them regular. Open any draft and use Voucher options to mark it as memo or optional." />
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Voucher" }, { label: "Date" }, { label: "Kept as" }, { label: "Amount", right: true }, { label: "" }]}>
            {list.map((v) => (
              <tr key={v.id}>
                <td className={td}><Link href={`/v/${v.id}?back=/memo`} className={linkCls}>{KIND_LABEL[v.kind] ?? v.kind}</Link><div className="text-[12px] text-cx-muted">{v.party?.name ?? v.narration ?? ""}</div></td>
                <td className={td}>{fmtDate(v.date)}</td>
                <td className={td}>{v.book_mode === "memo" ? "Memo" : "Optional"}</td>
                <td className={`${td} text-right tabular-nums`}>{v.amount ? amt(v.amount) : ""}</td>
                <td className={`${td} text-right`}>{canWrite && <ActionForm action={makeRegular}><input type="hidden" name="id" value={v.id} /><Submit className={btnQuiet} pending="...">Make regular</Submit></ActionForm>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No memo or optional vouchers.</Empty>}
      </Section>
      <h2 className="mb-2 mt-6 text-[15px] font-semibold text-cx-text">Reversing journals</h2>
      <Section flush>
        {reversing.length ? (
          <Table head={[{ label: "Journal" }, { label: "Date" }, { label: "Reverses on" }, { label: "Note" }]}>
            {reversing.map((j) => (
              <tr key={j.id}><td className={td}><Link href={`/v/${j.id}?back=/memo`} className={linkCls}>{j.number}</Link></td><td className={td}>{fmtDate(j.date)}</td><td className={td}>{fmtDate(j.reverse_on)}</td><td className={td}>{j.narration ?? ""}</td></tr>
            ))}
          </Table>
        ) : <Empty>No journal is set to reverse itself. Choose a reversal date under Voucher options on a journal draft.</Empty>}
      </Section>
    </div>
  );
}
