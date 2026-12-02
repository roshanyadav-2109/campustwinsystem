import Link from "next/link";
import { requireBooks, requireWriter } from "@/lib/context";
import { formChoices, openDocs, type Kind } from "@/lib/data";
import { todayIST, fmtDate, amt, KIND_PATH } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputBase, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { VoucherForm, type Initial } from "@/components/voucher-form";
import { loose } from "@/lib/loose";
import { saveDraft, postMany } from "@/app/(app)/actions";
import { ActionForm, Submit } from "@/components/action-form";
import { SelectAll } from "@/components/select-all";
import { dimensions } from "@/lib/ledger";

const TITLE: Record<Kind, { list: string; one: string; sub: string }> = {
  sales_invoice: { list: "Invoices", one: "invoice", sub: "Money you are owed" },
  purchase_bill: { list: "Bills", one: "bill", sub: "Money you owe vendors" },
  receipt: { list: "Receipts", one: "receipt", sub: "Money received" },
  payment: { list: "Payments", one: "payment", sub: "Money paid out" },
  journal: { list: "Journal entries", one: "journal entry", sub: "Adjustments, opening balances, salaries and transfers" },
};
const PAGE = 50;

export async function VoucherList({ kind, searchParams }: { kind: Kind; searchParams: Promise<{ status?: string; q?: string; page?: string; show?: string }> }) {
  const { db, org, canWrite } = await requireBooks();
  const sp = await searchParams;
  const status = ["draft", "posted", "cancelled"].includes(sp.status ?? "") ? sp.status! : "all";
  const page = Math.max(1, Number(sp.page) || 1);
  const q = (sp.q ?? "").trim().replace(/[%_,()\\"*:]/g, " ").trim().slice(0, 60);
  const today = todayIST();
  const overdueOnly = sp.show === "overdue" && kind === "sales_invoice";

  let query = db.from("voucher").select("id, number, date, due_date, total, amount, status, reference, party:party!voucher_org_id_party_id_fkey(name)", { count: "exact" })
    .eq("org_id", org.id).eq("kind", kind);
  if (status !== "all") query = query.eq("status", status);
  if (q) query = query.or(`number.ilike.%${q}%,reference.ilike.%${q}%`);
  const open = kind === "sales_invoice" || kind === "purchase_bill" ? await openDocs(db, org.id, kind) : [];
  const due = new Map(open.map((d) => [d.id, d.due]));
  if (overdueOnly) query = query.in("id", open.filter((d) => d.due_date && d.due_date < today).map((d) => d.id).concat([-1]));
  const { data: rows, count } = await query.order("date", { ascending: false }).order("id", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  const t = TITLE[kind];
  const base = KIND_PATH[kind];
  const bulk = canWrite && status === "draft" && (rows?.length ?? 0) > 1;
  const total = count ?? 0;
  const link = (p: number) => `${base}?${new URLSearchParams({ ...(status !== "all" && { status }), ...(q && { q }), page: String(p) })}`;

  return (
    <div>
      <PageHeader title={overdueOnly ? "Overdue invoices" : t.list} sub={t.sub}>
        {canWrite && <Link href={`${base}/new`} className={btnPrimary}>New {t.one}</Link>}
      </PageHeader>
      <form className="mb-3 flex flex-wrap items-center gap-2">
        <label htmlFor="q" className="sr-only">Search</label>
        <input id="q" name="q" defaultValue={q} placeholder="Number or reference" className={`${inputBase} w-56`} />
        <label htmlFor="status" className="sr-only">Status</label>
        <select id="status" name="status" defaultValue={status} className={`${inputBase} w-auto`}>
          <option value="all">All</option><option value="draft">Drafts</option><option value="posted">Posted</option><option value="cancelled">Cancelled</option>
        </select>
        <button className={btnGhost}>Show</button>
      </form>
      {bulk && <BulkPostBar />}
      <Section flush>
        {rows?.length ? (
          <Table head={[{ label: "Number" }, { label: kind === "journal" ? "Note" : "With" }, { label: "Date" }, ...(due.size || kind === "sales_invoice" || kind === "purchase_bill" ? [{ label: "Still due", right: true }] : []), { label: "Amount", right: true }]}>
            {rows.map((v) => {
              const left = due.get(v.id);
              const late = left && v.due_date && v.due_date < today;
              return (
                <tr key={v.id}>
                  <td className={td}>
                    {bulk && <input type="checkbox" name="pick" value={v.id} form="bulk-post" aria-label={`Tick draft ${v.id}`} className="mr-2.5 h-4 w-4 align-middle" />}
                    <Link href={`/v/${v.id}`} className={linkCls}>{v.number ?? "Draft"}</Link>
                    {v.status === "cancelled" && <span className="ml-2 text-[12px] text-cx-muted">cancelled</span>}
                  </td>
                  <td className={td}>{(v.party as unknown as { name: string } | null)?.name ?? v.reference ?? ""}</td>
                  <td className={td}>{fmtDate(v.date)}{late && <div><Status tone="warn">due {fmtDate(v.due_date)}</Status></div>}</td>
                  {(kind === "sales_invoice" || kind === "purchase_bill") && <td className={`${td} text-right tabular-nums`}>{left ? amt(left) : v.status === "posted" ? "Paid" : ""}</td>}
                  <td className={`${td} text-right tabular-nums`}>{v.status === "draft" && kind !== "receipt" && kind !== "payment" ? "" : amt(v.total ?? v.amount)}</td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>{q || status !== "all" || overdueOnly ? "Nothing matches." : `No ${t.list.toLowerCase()} yet.`}</Empty>}
        {total > PAGE && (
          <div className="flex items-center justify-between border-t border-cx-line px-5 py-2.5 text-[13px] text-cx-muted">
            <span>{(page - 1) * PAGE + 1} to {Math.min(page * PAGE, total)} of {total}</span>
            <span className="flex gap-2">
              {page > 1 && <Link href={link(page - 1)} className={btnGhost}>Previous</Link>}
              {page * PAGE < total && <Link href={link(page + 1)} className={btnGhost}>Next</Link>}
            </span>
          </div>
        )}
      </Section>
    </div>
  );
}

// A new draft that starts as a copy of an earlier document of the same kind (?copy=<id>, or ?copy=last for the latest posted one).
// Read only when asked for, so the plain new-document page costs nothing extra.
async function copyOf(db: Awaited<ReturnType<typeof requireWriter>>["db"], org: string, kind: Kind, copy: string): Promise<Initial | null> {
  let q = loose(db).from("voucher").select("id, party_id, reference, narration, amount, cash_account_id").eq("org_id", org).eq("kind", kind);
  // "the last" is the last one a person entered here: not a posting from another product, not an automatic reversal
  if (copy === "last") q = q.eq("status", "posted").is("source_product", null).is("reverses_id", null).eq("book_mode", "regular").order("posted_at", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).limit(1);
  else if (/^\d+$/.test(copy)) q = q.eq("id", Number(copy));
  else return null;
  const { data: v } = (await q.maybeSingle()) as { data: { id: number; party_id: number | null; reference: string | null; narration: string | null; amount: number | null; cash_account_id: number | null } | null };
  if (!v) return null;
  const l = loose(db);
  const [items, lines] = await Promise.all([
    kind === "sales_invoice" || kind === "purchase_bill" ? l.from("voucher_item").select("line_no, description, qty, rate, tax_rate, account_id, cost_centre_id").eq("voucher_id", v.id).order("line_no") : Promise.resolve({ data: [] }),
    kind === "journal" ? l.from("journal_line").select("line_no, account_id, party_id, debit, credit, memo, cost_centre_id, fund_id").eq("voucher_id", v.id).order("line_no") : Promise.resolve({ data: [] }),
  ]);
  const s = (x: unknown) => (x == null ? "" : String(x));
  return {
    date: todayIST(), party_id: v.party_id, reference: kind === "purchase_bill" ? null : v.reference, narration: v.narration,
    amount: v.amount == null ? null : Number(v.amount), cash_account_id: v.cash_account_id,
    items: ((items.data ?? []) as Record<string, unknown>[]).map((i) => ({ description: s(i.description), account: s(i.account_id), qty: s(Number(i.qty)), rate: s(Number(i.rate)), tax: s(Number(i.tax_rate)), cc: s(i.cost_centre_id) })),
    lines: ((lines.data ?? []) as Record<string, unknown>[]).map((x) => ({ account: s(x.account_id), party: s(x.party_id), debit: Number(x.debit) ? s(Number(x.debit)) : "", credit: Number(x.credit) ? s(Number(x.credit)) : "", memo: s(x.memo), cc: s(x.cost_centre_id), fund: s(x.fund_id) })),
  };
}

export async function NewVoucher({ kind, searchParams }: { kind: Kind; searchParams?: Promise<{ party?: string; copy?: string }> }) {
  const { db, org } = await requireWriter();
  const sp = await searchParams;
  const [choices, dims, copied] = await Promise.all([formChoices(db, org.id, kind), dimensions(db, org.id), sp?.copy ? copyOf(db, org.id, kind, sp.copy) : Promise.resolve(null)]);
  const party = Number(sp?.party) || null;
  const t = TITLE[kind];
  const missing = (kind === "receipt" || kind === "payment") && !choices.cashAccounts.length;
  return (
    <div>
      <PageHeader title={`New ${t.one}`} sub={copied ? `A copy, dated today. Check it, then save.` : t.sub}>
        {!copied && <Link href={`${KIND_PATH[kind]}/new?copy=last`} className={btnGhost}>Copy the last {t.one}</Link>}
        {sp?.copy && !copied && <span className="text-[13px] text-cx-muted">Nothing to copy yet.</span>}
      </PageHeader>
      {missing ? <Section><p className="text-[14px] text-cx-text-2">Add a bank or cash account in the chart of accounts first.</p></Section> : (
        !choices.parties.length && kind !== "journal" ? (
          <Section><p className="text-[14px] text-cx-text-2">Add a {kind === "sales_invoice" || kind === "receipt" ? "customer" : "vendor"} first, under <Link href="/parties" className={linkCls}>Customers and vendors</Link>.</p></Section>
        ) : (
          <Section>
            <VoucherForm kind={kind} action={saveDraft} initial={copied ?? { date: todayIST(), party_id: party }} canPost {...choices} {...dims} />
          </Section>
        )
      )}
    </div>
  );
}

// Tick drafts in a list, then post them together.
export function BulkPostBar() {
  return (
    <ActionForm action={postMany} id="bulk-post" className="mb-3 flex flex-wrap items-center gap-3">
      <SelectAll form="bulk-post" name="pick" />
      <Submit className={btnPrimary} pending="Posting">Post ticked</Submit>
      <span className="text-[12.5px] text-cx-muted">Up to 25 at a time. Each one is checked as if posted on its own; some may go for approval.</span>
    </ActionForm>
  );
}
