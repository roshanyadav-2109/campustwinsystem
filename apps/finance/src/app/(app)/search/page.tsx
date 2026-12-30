import { Who } from "@/components/who";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { isCashierOnly } from "@/lib/roles";
import { loose } from "@/lib/loose";
import { amt, fmtDate, KIND_LABEL } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, inputBase, btnGhost, linkCls } from "@/components/ui";

export const metadata = { title: "Search" };

type V = { id: number; kind: string; number: string | null; date: string; status: string; reference: string | null; total: number | null; amount: number | null; party: { name: string } | null };
type R = { id: number; number: string; receipt_date: string; amount: number; status: string; payer: { name: string; admission_no: string } | null };
type P = { id: number; name: string; kind: string; gstin: string | null };
type Y = { id: number; name: string; admission_no: string; class_key: string | null };

// The one search box in the top bar: a voucher, invoice, bill or fee receipt number opens that document straight away;
// otherwise matching documents, customers and vendors, and payers are listed. Row security decides what each person sees.
export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await getCtx();
  const { db, org } = ctx;
  const raw = ((await searchParams).q ?? "").trim().slice(0, 60);
  const q = raw.replace(/[%_,()\\"*:]/g, " ").trim();
  const books = ctx.setUp && ctx.books && !isCashierOnly(ctx);
  const l = loose(db);

  let vouchers: V[] = [], receipts: R[] = [], parties: P[] = [], payers: Y[] = [];
  if (q) {
    const [v, r, p, y] = await Promise.all([
      books ? db.from("voucher").select("id, kind, number, date, status, reference, total, amount, party:party!voucher_org_id_party_id_fkey(name)").eq("org_id", org.id)
        .or(`number.ilike.%${q}%,reference.ilike.%${q}%`).order("date", { ascending: false }).limit(25) : Promise.resolve({ data: [] }),
      l.from("fee_receipt").select("id, number, receipt_date, amount, status, payer:payer!fee_receipt_org_id_payer_id_fkey(name, admission_no)").eq("org_id", org.id)
        .ilike("number", `%${q}%`).order("receipt_date", { ascending: false }).limit(15),
      books ? db.from("party").select("id, name, kind, gstin").eq("org_id", org.id).or(`name.ilike.%${q}%,gstin.ilike.%${q}%`).order("name").limit(15) : Promise.resolve({ data: [] }),
      l.from("payer").select("id, name, admission_no, class_key").eq("org_id", org.id).or(`name.ilike.%${q}%,admission_no.ilike.%${q}%`).order("name").limit(15),
    ]);
    vouchers = (v.data ?? []) as unknown as V[];
    receipts = (r.data ?? []) as R[];
    parties = (p.data ?? []) as P[];
    payers = (y.data ?? []) as Y[];
    // an exact number opens the document (or the payer) directly
    const low = q.toLowerCase();
    const ev = vouchers.filter((x) => x.number?.toLowerCase() === low), er = receipts.filter((x) => x.number.toLowerCase() === low), ey = payers.filter((x) => x.admission_no.toLowerCase() === low);
    if (ev.length + er.length + ey.length === 1) {
      if (ev.length) redirect(`/v/${ev[0].id}`);
      if (er.length) redirect(`/print/receipt/${er[0].id}`);
      redirect(`/fees/payers/${ey[0].id}`);
    }
  }
  const none = !vouchers.length && !receipts.length && !parties.length && !payers.length;

  return (
    <div className="space-y-4">
      <PageHeader title="Search" sub="Entry, invoice, bill or receipt number, reference, customer, supplier, student or admission number" />
      <form className="flex flex-wrap items-center gap-2">
        <label htmlFor="sq" className="sr-only">Search</label>
        <input id="sq" name="q" type="search" defaultValue={raw} autoFocus className={`${inputBase} w-full sm:w-80`} />
        <button className={btnGhost}>Search</button>
      </form>
      {!q ? <Section><Empty>Type a number, a name or a reference.</Empty></Section> : none ? <Section><Empty>Nothing matches “{raw}”.</Empty></Section> : (
        <>
          {vouchers.length > 0 && (
            <Section title="Documents" flush>
              <Table head={[{ label: "Number" }, { label: "Type" }, { label: "With" }, { label: "Date" }, { label: "Amount", right: true }]}>
                {vouchers.map((x) => (
                  <tr key={x.id}>
                    <td className={td}><Link href={`/v/${x.id}`} className={linkCls}>{x.number ?? "Draft"}</Link>{x.status !== "posted" && <span className="ml-2 text-[12px] text-cx-muted">{x.status}</span>}</td>
                    <td className={td}>{KIND_LABEL[x.kind] ?? x.kind}</td>
                    <td className={td}>{x.party?.name ?? x.reference ?? ""}</td>
                    <td className={td}>{fmtDate(x.date)}</td>
                    <td className={`${td} text-right tabular-nums`}>{amt(x.total ?? x.amount)}</td>
                  </tr>
                ))}
              </Table>
            </Section>
          )}
          {receipts.length > 0 && (
            <Section title="Fee receipts" flush>
              <Table head={[{ label: "Receipt no" }, { label: "Paid by" }, { label: "Admission no", hide: true }, { label: "Date" }, { label: "Amount", right: true }]}>
                {receipts.map((x) => (
                  <tr key={x.id}>
                    <td className={td}><Link href={`/print/receipt/${x.id}`} className={linkCls}>{x.number}</Link>{x.status !== "posted" && <span className="ml-2 text-[12px] text-cx-muted">{x.status}</span>}</td>
                    <td className={td}>{x.payer && <Who id={x.payer.admission_no} name={x.payer.name} />}</td><td className={tdHide}>{x.payer?.admission_no}</td>
                    <td className={td}>{fmtDate(x.receipt_date)}</td>
                    <td className={`${td} text-right tabular-nums`}>{amt(x.amount)}</td>
                  </tr>
                ))}
              </Table>
            </Section>
          )}
          {parties.length > 0 && (
            <Section title="Customers and suppliers" flush>
              <Table head={[{ label: "Name" }, { label: "Kind" }, { label: "GSTIN" }]}>
                {parties.map((x) => (
                  <tr key={x.id}><td className={td}><Link href={`/parties/${x.id}`} className={linkCls}>{x.name}</Link></td><td className={td}>{x.kind === "both" ? "Customer and supplier" : x.kind === "customer" ? "Customer" : "Supplier"}</td><td className={td}>{x.gstin ?? ""}</td></tr>
                ))}
              </Table>
            </Section>
          )}
          {payers.length > 0 && (
            <Section title="Students" flush>
              <Table head={[{ label: "Name" }, { label: "Admission no", hide: true }, { label: "Class" }, { label: "" }]}>
                {payers.map((x) => (
                  <tr key={x.id}><td className={td}><Who id={x.id} name={x.name} href={`/fees/payers/${x.id}`} /></td><td className={tdHide}>{x.admission_no}</td><td className={td}>{x.class_key ?? ""}</td>
                    <td className={`${td} text-right`}><Link href={`/fees/collect?payer=${x.id}`} className={linkCls}>Collect</Link></td></tr>
                ))}
              </Table>
            </Section>
          )}
        </>
      )}
    </div>
  );
}
