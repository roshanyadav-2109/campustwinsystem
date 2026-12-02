import Link from "next/link";
import { notFound } from "next/navigation";
import { requireBooks, requireWriter } from "@/lib/context";
import { formChoices, openDocs } from "@/lib/data";
import { todayIST, fmtDate, amt, STATES } from "@/lib/format";
import { loose } from "@/lib/loose";
import { CATEGORIES, INVOICE_TYPES, einvoice, type TdsSection, type TaxRate } from "@/lib/tax";
import { PageHeader, Section, Empty, Table, td, inputBase, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { TaxDocForm, type TaxDocInitial } from "@/components/tax-fields";
import { saveTaxDoc, tdsPreview } from "@/app/(app)/tax-actions";
import { BulkPostBar } from "@/components/voucher-pages";

type Kind = "sales_invoice" | "purchase_bill";
const T = { sales_invoice: { list: "Invoices", one: "invoice", base: "/invoices", sub: "Sales with GST, HSN or SAC and place of supply" },
            purchase_bill: { list: "Bills", one: "bill", base: "/bills", sub: "Purchases with input credit, reverse charge and TDS" } } as const;
const PAGE = 50;

export async function TaxList({ kind, searchParams }: { kind: Kind; searchParams: Promise<{ status?: string; q?: string; page?: string; show?: string }> }) {
  const ctx = await requireBooks();
  const { db, org, canWrite } = ctx;
  const sp = await searchParams;
  const t = T[kind];
  const status = ["draft", "posted", "cancelled"].includes(sp.status ?? "") ? sp.status! : "all";
  const page = Math.max(1, Number(sp.page) || 1);
  const q = (sp.q ?? "").trim().replace(/[%_,()\\"*:]/g, " ").trim().slice(0, 60);
  let query = db.from("voucher").select("id, number, date, subtotal, tax_total, total, status, reference, party:party!voucher_org_id_party_id_fkey(name)", { count: "exact" }).eq("org_id", org.id).eq("kind", kind);
  if (status !== "all") query = query.eq("status", status);
  if (q) query = query.or(`number.ilike.%${q}%,reference.ilike.%${q}%`);
  // Home's "See overdue invoices" lands here (the open documents are read only for this view)
  const overdueOnly = sp.show === "overdue" && kind === "sales_invoice";
  if (overdueOnly) { const today = todayIST(); query = query.in("id", (await openDocs(db, org.id, kind)).filter((d) => d.due_date && d.due_date < today).map((d) => d.id).concat([-1])); }
  const { data: rows, count } = await query.order("date", { ascending: false }).order("id", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  const ids = (rows ?? []).map((r) => r.id);
  const [tds, ein] = await Promise.all([
    kind === "purchase_bill" && ids.length ? loose(db).from("tds_deduction").select("voucher_id, tds_amount").in("voucher_id", ids).eq("status", "deducted") : Promise.resolve({ data: [] }),
    kind === "sales_invoice" ? einvoice(ctx) : Promise.resolve(null),
  ]);
  const tdsBy = new Map<number, number>((tds.data ?? []).map((d: { voucher_id: number; tds_amount: number }) => [d.voucher_id, Number(d.tds_amount)]));
  const total = count ?? 0;
  const bulk = canWrite && status === "draft" && (rows?.length ?? 0) > 1;
  const link = (p: number) => `${t.base}?${new URLSearchParams({ ...(status !== "all" && { status }), ...(q && { q }), page: String(p) })}`;
  return (
    <div>
      <PageHeader title={overdueOnly ? "Overdue invoices" : t.list} sub={overdueOnly ? <Link href={t.base} className={linkCls}>Show all invoices</Link> : t.sub}>{canWrite && <Link href={`${t.base}/new`} className={btnPrimary}>New {t.one}</Link>}</PageHeader>
      {ein?.required && (
        <p className="mb-3 rounded-md border border-cx-line bg-cx-raised px-4 py-2.5 text-[13px] text-cx-text-2">
          Your turnover is above the e-invoice limit (₹{amt(ein.threshold)}). Invoices to registered businesses and exports need an invoice reference number (IRN) from the government portal, which you generate with your own provider. Eternity does not call the portal: add the IRN on the invoice once you have it.
        </p>
      )}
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
          <Table head={[{ label: "Number" }, { label: kind === "sales_invoice" ? "Customer" : "Vendor" }, { label: "Date" }, { label: "Before tax", right: true }, { label: "GST", right: true }, ...(kind === "purchase_bill" ? [{ label: "TDS", right: true }] : []), { label: "Total", right: true }]}>
            {rows.map((v) => (
              <tr key={v.id}>
                <td className={td}>
                  {bulk && <input type="checkbox" name="pick" value={v.id} form="bulk-post" aria-label={`Tick draft ${v.id}`} className="mr-2.5 h-4 w-4 align-middle" />}
                  <Link href={v.status === "draft" ? `${t.base}/${v.id}/edit` : `/v/${v.id}`} className={linkCls}>{v.number ?? "Draft"}</Link>
                  {v.status === "cancelled" && <span className="ml-2 text-[12px] text-cx-muted">cancelled</span>}
                </td>
                <td className={td}>{(v.party as unknown as { name: string } | null)?.name ?? v.reference ?? ""}</td>
                <td className={td}>{fmtDate(v.date)}</td>
                <td className={`${td} text-right tabular-nums`}>{v.status === "draft" ? "" : amt(v.subtotal)}</td>
                <td className={`${td} text-right tabular-nums`}>{v.status === "draft" ? "" : amt(v.tax_total, true)}</td>
                {kind === "purchase_bill" && <td className={`${td} text-right tabular-nums`}>{amt(tdsBy.get(v.id) ?? 0, true)}</td>}
                <td className={`${td} text-right tabular-nums`}>{v.status === "draft" ? <Status tone="warn">Draft</Status> : amt(v.total)}</td>
              </tr>
            ))}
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

export async function TaxEdit({ kind, id, party, copy }: { kind: Kind; id?: number; party?: number | null; copy?: string }) {
  const { db, org } = await requireWriter();
  const t = T[kind];
  const l = loose(db);
  const [choices, itemsQ, ratesQ, secQ, panQ, profQ] = await Promise.all([
    formChoices(db, org.id, kind),
    l.from("tax_item").select("id, name, hsn_sac, uqc, category, default_rate, account_id").eq("org_id", org.id).eq("active", true).order("name"),
    l.from("gst_rate_ref").select("rate, valid_from, valid_to"),
    l.rpc("tds_sections", { p_date: null }),
    l.from("party_tax").select("party_id, pan").eq("org_id", org.id),
    l.from("tax_profile").select("org_id").eq("org_id", org.id).maybeSingle(),
  ]);
  const gstins = await db.from("party").select("id, gstin").eq("org_id", org.id).in("id", choices.parties.map((p) => p.id).concat([-1]));
  const gst = new Map((gstins.data ?? []).map((p) => [p.id, p.gstin]));
  const pan = new Map<number, string | null>(((panQ.data ?? []) as { party_id: number; pan: string | null }[]).map((p) => [p.party_id, p.pan]));
  const parties = choices.parties.map((p) => ({ ...p, gstin: gst.get(p.id) ?? null, pan: pan.get(p.id) ?? null }));

  let initial: TaxDocInitial = { date: todayIST(), party_id: party ?? null };
  // ?copy=<id> or ?copy=last: a new draft that starts with the lines of an earlier invoice or bill (read only when asked for)
  let src = id ?? null, copied = false;
  if (!id && copy) {
    if (/^\d+$/.test(copy)) src = Number(copy);
    else if (copy === "last") src = ((await l.from("voucher").select("id").eq("org_id", org.id).eq("kind", kind).eq("status", "posted").is("source_product", null).eq("book_mode", "regular").order("posted_at", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).limit(1).maybeSingle()).data as { id: number } | null)?.id ?? null;
    copied = !!src;
  }
  if (src) {
    const id = src;
    const [{ data: v }, { data: items }, { data: it }, { data: vt }] = await Promise.all([
      db.from("voucher").select("id, status, kind, date, due_date, party_id, reference, narration").eq("org_id", org.id).eq("id", id).maybeSingle(),
      db.from("voucher_item").select("line_no, description, account_id, qty, rate, tax_rate").eq("voucher_id", id).order("line_no"),
      l.from("voucher_item_tax").select("line_no, hsn_sac, category, rcm_rate").eq("voucher_id", id),
      l.from("voucher_tax").select("place_of_supply, reverse_charge, itc, invoice_type, tds_apply, tds_section").eq("voucher_id", id).maybeSingle(),
    ]);
    if (copied && (!v || v.kind !== kind)) copied = false;
    else if (!v || v.kind !== kind || (!copied && v.status !== "draft")) notFound();
    if (v && v.kind === kind) {
    type TX = { line_no: number; hsn_sac: string | null; category: string; rcm_rate: number };
    const tx = new Map<number, TX>(((it ?? []) as TX[]).map((x) => [x.line_no, x]));
    initial = {
      id, date: v.date, due_date: v.due_date, party_id: v.party_id, reference: v.reference, narration: v.narration,
      place_of_supply: vt?.place_of_supply ?? null, reverse_charge: vt?.reverse_charge ?? false, itc: vt?.itc ?? null, invoice_type: vt?.invoice_type ?? "regular",
      tds_apply: vt?.tds_apply ?? false, tds_section: vt?.tds_section ?? null,
      lines: (items ?? []).map((x) => { const y = tx.get(x.line_no); return { description: x.description, account: String(x.account_id), hsn: y?.hsn_sac ?? "", category: y?.category ?? "taxable", qty: String(x.qty), rate: String(x.rate), tax: String(Number(x.tax_rate)), rcm: String(Number(y?.rcm_rate ?? 0)) }; }),
    };
    if (copied) initial = { ...initial, id: undefined, date: todayIST(), due_date: null, reference: kind === "purchase_bill" ? null : initial.reference };
    }
  }
  return (
    <div>
      <PageHeader title={id ? `Edit ${t.one}` : `New ${t.one}`} sub={copied ? "A copy, dated today. Check it, then save." : t.sub}>
        {!id && !copied && <Link href={`${t.base}/new?copy=last`} className={btnGhost}>Copy the last {t.one}</Link>}
        {!id && copy && !copied && <span className="text-[13px] text-cx-muted">Nothing to copy yet.</span>}
      </PageHeader>
      {!profQ.data && <p className="mb-3 rounded-md border border-cx-line bg-cx-raised px-4 py-2.5 text-[13px] text-cx-text-2">Tax is not set up yet: input credit and TDS accounts are missing. <Link href="/gst/settings" className={linkCls}>Open tax settings</Link>.</p>}
      {!parties.length ? <Section><p className="text-[14px] text-cx-text-2">Add a {kind === "sales_invoice" ? "customer" : "vendor"} first, under <Link href="/parties" className={linkCls}>Customers and vendors</Link>.</p></Section> : (
        <Section>
          <TaxDocForm kind={kind} action={saveTaxDoc} preview={tdsPreview} initial={initial} parties={parties} accounts={choices.accounts} items={itemsQ.data ?? []} rates={(ratesQ.data ?? []) as TaxRate[]}
            sections={(secQ.data ?? []) as TdsSection[]} orgState={choices.orgState} states={STATES} categories={CATEGORIES} invoiceTypes={INVOICE_TYPES} />
        </Section>
      )}
    </div>
  );
}
