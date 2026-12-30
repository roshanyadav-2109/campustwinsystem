import Link from "next/link";
import { requireBooks, requireWriter } from "@/lib/context";
import { formChoices, openDocs, type Kind } from "@/lib/data";
import { todayIST, fmtDate, amt, KIND_PATH } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { VoucherForm, type Initial } from "@/components/voucher-form";
import { loose } from "@/lib/loose";
import { saveDraft, postMany } from "@/app/(app)/actions";
import { ActionForm, Submit } from "@/components/action-form";
import { Pic } from "@/components/pic";
import { nameAndNo, Person } from "@/components/people";
import { Chip, tdHide } from "@/components/ui";
import type { PicName } from "@/lib/pictures";
import { Icon } from "@/components/icons";
import { Filters } from "@/components/filters";
import { onPhone } from "@/phone/on-phone";
import { PhoneVouchers } from "@/phone/vouchers";
import { SelectAll } from "@/components/select-all";
import { dimensions } from "@/lib/ledger";

const TITLE: Record<Kind, { list: string; one: string; sub: string }> = {
  sales_invoice: { list: "Invoices", one: "invoice", sub: "" },
  purchase_bill: { list: "Bills", one: "bill", sub: "" },
  receipt: { list: "Receipts", one: "receipt", sub: "" },
  payment: { list: "Payments", one: "payment", sub: "" },
  journal: { list: "Adjustments", one: "journal entry", sub: "Adjustments and transfers" },
};
const PICTURE: Record<Kind, PicName> = { sales_invoice: "receipt", purchase_bill: "calculator", receipt: "in", payment: "out", journal: "books" };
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

  const kindColour = kind === "receipt" ? "text-[#0b8a3e]" : kind === "payment" ? "text-cx-bad" : "";
  const top = (
    <>
      <PageHeader title={overdueOnly ? "Late invoices" : t.list}>
        {canWrite && <Link href={`${base}/new`} className={btnPrimary}>New {t.one}</Link>}
      </PageHeader>
      <Filters action={base}>
        <label htmlFor="q" className="sr-only">Search</label>
        <input id="q" name="q" defaultValue={q} placeholder="Number or reference" className="filter-grey h-10 w-64 rounded-lg px-3.5 text-[13.5px] outline-none max-sm:min-w-0 max-sm:flex-1" />
        <label htmlFor="status" className="sr-only">Status</label>
        <select id="status" name="status" defaultValue={status} className="filter-grey h-10 w-auto shrink-0 rounded-lg px-3 text-[13.5px] outline-none">
          <option value="all">All</option><option value="draft">Drafts</option><option value="posted">Recorded</option><option value="cancelled">Cancelled</option>
        </select>
        <button aria-label="Search" className="filter-grey flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"><Icon name="search" size={17} /></button>
      </Filters>
    </>
  );
  const pager = total > PAGE && (
          <div className="flex items-center justify-between border-t border-cx-line px-5 py-2.5 text-[13px] text-cx-muted">
            <span>{(page - 1) * PAGE + 1} to {Math.min(page * PAGE, total)} of {total}</span>
            <span className="flex gap-2">
              {page > 1 && <Link href={link(page - 1)} className={btnGhost}>Previous</Link>}
              {page * PAGE < total && <Link href={link(page + 1)} className={btnGhost}>Next</Link>}
            </span>
          </div>
        );
  // students are named in the books with their admission number; it gets its own column
  const numbered = (rows ?? []).some((v) => nameAndNo((v.party as unknown as { name: string } | null)?.name ?? "")[1]);
  const nothing = <Empty pic={PICTURE[kind]}>{q || status !== "all" || overdueOnly ? "Nothing matches" : `No ${t.list.toLowerCase()} yet`}</Empty>;
  if (await onPhone() && !bulk) return <div>{top}<PhoneVouchers pic={PICTURE[kind]} colour={kindColour} empty={nothing} rows={(rows ?? []).map((v) => ({ id: v.id, name: (v.party as unknown as { name: string } | null)?.name ?? v.reference ?? v.number ?? "Draft", number: v.number ?? "Draft", date: fmtDate(v.date), status: v.status, amount: amt(v.total ?? v.amount), left: due.get(v.id) ?? 0, late: !!(due.get(v.id) && v.due_date && v.due_date < today) }))} />{pager}</div>;

  return (
    <div>
      {top}
      {bulk && <BulkPostBar />}
      <Section flush>
        {rows?.length ? (
          <Table head={[{ label: t.one.charAt(0).toUpperCase() + t.one.slice(1) }, { label: kind === "journal" ? "Note" : "With" }, ...(numbered ? [{ label: "Admission no", hide: true }] : []), { label: "Date", hide: true }, ...(kind === "sales_invoice" || kind === "purchase_bill" ? [{ label: "Still to pay", right: true, hide: true }] : []), { label: "Amount", right: true }]}>
            {rows.map((v) => {
              const left = due.get(v.id);
              const late = left && v.due_date && v.due_date < today;
              const who = (v.party as unknown as { name: string } | null)?.name;
              return (
                <tr key={v.id}>
                  <td className={td}>
                    <span className="flex items-center gap-3">
                      {bulk && <input type="checkbox" name="pick" value={v.id} form="bulk-post" aria-label={`Tick draft ${v.id}`} className="h-4 w-4" />}
                      <Link href={`/v/${v.id}`} className="group/en flex items-center gap-3"><Pic name={PICTURE[kind]} size={34} /><span className="font-medium group-hover/en:text-cx-link">{v.number ?? "Draft"}</span></Link>
                      {v.status !== "posted" && <Chip tone={v.status === "cancelled" ? "bad" : "warn"}>{v.status === "cancelled" ? "Cancelled" : "Draft"}</Chip>}
                    </span>
                  </td>
                  <td className={td}>{who ? <Person name={who} size={30} /> : v.reference ?? ""}</td>{numbered && <td className={tdHide}>{who && nameAndNo(who)[1]}</td>}
                  <td className={tdHide}>{fmtDate(v.date)}</td>
                  {(kind === "sales_invoice" || kind === "purchase_bill") && <td className={`${tdHide} text-right tabular-nums`}>{left ? <span className="inline-flex items-center gap-2.5">{late && <Chip tone="bad">Late, {fmtDate(v.due_date)}</Chip>}{amt(left)}</span> : v.status === "posted" ? <Chip tone="ok">Paid</Chip> : ""}</td>}
                  <td className={`${td} text-right text-[14px] font-semibold tabular-nums ${v.status === "posted" ? kindColour : ""}`}>{v.status === "draft" && kind !== "receipt" && kind !== "payment" ? "" : amt(v.total ?? v.amount)}</td>
                </tr>
              );
            })}
          </Table>
        ) : nothing}
        {pager}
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
      {missing ? <Section><p className="text-[14px] text-cx-text-2">First add a bank or cash account in the chart of accounts.</p></Section> : (
        !choices.parties.length && kind !== "journal" ? (
          <Section><p className="text-[14px] text-cx-text-2">Add a {kind === "sales_invoice" || kind === "receipt" ? "customer" : "vendor"} first, under <Link href="/parties" className={linkCls}>Customers and suppliers</Link>.</p></Section>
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
      <Submit className={btnPrimary} pending="Posting">Record the ticked ones</Submit>
      <span className="text-[12.5px] text-cx-muted">Up to 25 at a time. Each one is checked as if posted on its own; some may go for approval.</span>
    </ActionForm>
  );
}
