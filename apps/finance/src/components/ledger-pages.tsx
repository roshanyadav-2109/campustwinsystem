import Link from "next/link";
import { requireBooks, requireWriter } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dimensions } from "@/lib/ledger";
import { todayIST, fmtDate, amt } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ContraForm, NoteForm, type NoteInitial } from "@/components/voucher-ledger";
import { saveContra, saveNote } from "@/app/(app)/ledger-actions";

const PAGE = 50;
type Sp = { status?: string; page?: string };

// ------------------------------------------------------------ contra
export async function ContraList({ searchParams }: { searchParams: Promise<Sp> }) {
  const { db, org, canWrite } = await requireBooks();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const { data: rows, count } = await loose(db).from("voucher")
    .select("id, number, date, amount, status, reference, src:account!voucher_org_id_cash_account_id_fkey(name), dst:account!voucher_to_fk(name)", { count: "exact" })
    .eq("org_id", org.id).eq("kind", "contra").order("date", { ascending: false }).order("id", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  const list = (rows ?? []) as { id: number; number: string | null; date: string; amount: string; status: string; reference: string | null; src: { name: string } | null; dst: { name: string } | null }[];
  return (
    <div>
      <PageHeader title="Contra" sub="Cash deposited or withdrawn, and transfers between your own bank accounts">
        {canWrite && <Link href="/contra/new" className={btnPrimary}>New contra</Link>}
      </PageHeader>
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Number" }, { label: "Date" }, { label: "From" }, { label: "To" }, { label: "Amount", right: true }]}>
            {list.map((v) => (
              <tr key={v.id}>
                <td className={td}><Link href={`/v/${v.id}`} className={linkCls}>{v.number ?? "Draft"}</Link>{v.status === "cancelled" && <span className="ml-2 text-[12px] text-cx-muted">cancelled</span>}</td>
                <td className={td}>{fmtDate(v.date)}</td><td className={td}>{v.src?.name}</td><td className={td}>{v.dst?.name}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(v.amount)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No contra entries yet.</Empty>}
        {(count ?? 0) > PAGE && (
          <div className="flex items-center justify-between border-t border-cx-line px-5 py-2.5 text-[13px] text-cx-muted">
            <span>{(page - 1) * PAGE + 1} to {Math.min(page * PAGE, count ?? 0)} of {count}</span>
            <span className="flex gap-2">
              {page > 1 && <Link href={`/contra?page=${page - 1}`} className={btnGhost}>Previous</Link>}
              {page * PAGE < (count ?? 0) && <Link href={`/contra?page=${page + 1}`} className={btnGhost}>Next</Link>}
            </span>
          </div>
        )}
      </Section>
    </div>
  );
}

async function contraChoices(db: Awaited<ReturnType<typeof requireBooks>>["db"], org: string) {
  const [{ data: cash }, dims] = await Promise.all([
    loose(db).from("account").select("id, code, name").eq("org_id", org).eq("active", true).eq("is_group", false).in("account_type", ["bank", "cash"]).order("code").limit(500),
    dimensions(db, org),
  ]);
  return { cashAccounts: (cash ?? []) as { id: number; name: string }[], ...dims };
}

export async function NewContra() {
  const { db, org } = await requireWriter();
  const c = await contraChoices(db, org.id);
  return (
    <div>
      <PageHeader title="New contra" sub="Moves money between two of your bank or cash accounts" />
      {c.cashAccounts.length < 2
        ? <Section><p className="text-[14px] text-cx-text-2">A contra needs two bank or cash accounts. Add them in the <Link href="/accounts" className={linkCls}>chart of accounts</Link>.</p></Section>
        : <Section><ContraForm action={saveContra} initial={{ date: todayIST() }} cashAccounts={c.cashAccounts} costCentres={c.costCentres} funds={c.funds} /></Section>}
    </div>
  );
}

export async function ContraDraft({ v }: { v: { id: number; date: string; amount: string | null; cash_account_id: number | null; to_account_id: number | null; reference: string | null; narration: string | null; fund_id: number | null; cost_centre_id: number | null } }) {
  const { db, org } = await requireWriter();
  const c = await contraChoices(db, org.id);
  return (
    <ContraForm action={saveContra} cashAccounts={c.cashAccounts} costCentres={c.costCentres} funds={c.funds}
      initial={{ id: v.id, date: v.date, amount: v.amount == null ? null : Number(v.amount), from: v.cash_account_id, to: v.to_account_id, reference: v.reference, narration: v.narration, fund_id: v.fund_id, cost_centre_id: v.cost_centre_id }} />
  );
}

// ------------------------------------------------------------ credit and debit notes
export async function NotesList({ searchParams }: { searchParams: Promise<Sp & { kind?: string }> }) {
  const { db, org, canWrite } = await requireBooks();
  const sp = await searchParams;
  const kind = sp.kind === "debit" ? "debit_note" : sp.kind === "credit" ? "credit_note" : null;
  const page = Math.max(1, Number(sp.page) || 1);
  let q = loose(db).from("voucher")
    .select("id, kind, number, date, total, status, original_id, party:party!voucher_org_id_party_id_fkey(name)", { count: "exact" })
    .eq("org_id", org.id).in("kind", kind ? [kind] : ["credit_note", "debit_note"]);
  q = q.order("date", { ascending: false }).order("id", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  const { data: rows, count } = await q;
  const list = (rows ?? []) as { id: number; kind: string; number: string | null; date: string; total: string | null; status: string; original_id: number | null; party: { name: string } | null }[];
  const origIds = [...new Set(list.map((v) => v.original_id).filter((x): x is number => !!x))];
  const { data: origs } = origIds.length ? await loose(db).from("voucher").select("id, number").eq("org_id", org.id).in("id", origIds) : { data: [] };
  const origNo = new Map(((origs ?? []) as { id: number; number: string }[]).map((o) => [o.id, o.number]));
  return (
    <div>
      <PageHeader title="Credit and debit notes" sub="Corrections to invoices and bills: concessions, returns, price changes">
        {canWrite && <><Link href="/notes/new?kind=credit" className={btnPrimary}>New credit note</Link><Link href="/notes/new?kind=debit" className={btnGhost}>New debit note</Link></>}
      </PageHeader>
      <div className="mb-3 flex gap-1 border-b border-cx-line">
        {[["", "All"], ["credit", "Credit notes (customers)"], ["debit", "Debit notes (vendors)"]].map(([k, label]) => (
          <Link key={k} href={k ? `/notes?kind=${k}` : "/notes"} className={`-mb-px border-b-2 px-3 py-2 text-[13.5px] ${(kind ? kind.slice(0, -5) : "") === k ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>{label}</Link>
        ))}
      </div>
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Number" }, { label: "With" }, { label: "Corrects" }, { label: "Date" }, { label: "Amount", right: true }]}>
            {list.map((v) => (
              <tr key={v.id}>
                <td className={td}><Link href={`/v/${v.id}`} className={linkCls}>{v.number ?? "Draft"}</Link>{v.status === "cancelled" && <span className="ml-2 text-[12px] text-cx-muted">cancelled</span>}</td>
                <td className={td}>{v.party?.name}</td><td className={td}>{v.original_id ? origNo.get(v.original_id) ?? "" : ""}</td><td className={td}>{fmtDate(v.date)}</td>
                <td className={`${td} text-right tabular-nums`}>{v.status === "draft" ? "" : amt(v.total)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No notes yet.</Empty>}
        {(count ?? 0) > PAGE && (
          <div className="flex items-center justify-between border-t border-cx-line px-5 py-2.5 text-[13px] text-cx-muted">
            <span>{(page - 1) * PAGE + 1} to {Math.min(page * PAGE, count ?? 0)} of {count}</span>
            <span className="flex gap-2">
              {page > 1 && <Link href={`/notes?page=${page - 1}${kind ? `&kind=${kind.slice(0, -5)}` : ""}`} className={btnGhost}>Previous</Link>}
              {page * PAGE < (count ?? 0) && <Link href={`/notes?page=${page + 1}${kind ? `&kind=${kind.slice(0, -5)}` : ""}`} className={btnGhost}>Next</Link>}
            </span>
          </div>
        )}
      </Section>
    </div>
  );
}

async function noteChoices(db: Awaited<ReturnType<typeof requireBooks>>["db"], org: string, kind: "credit_note" | "debit_note") {
  const credit = kind === "credit_note";
  const l = loose(db);
  const [{ data: parties }, { data: accts }, { data: docs }, dims] = await Promise.all([
    l.from("party").select("id, name").eq("org_id", org).eq("active", true).in("kind", credit ? ["customer", "both"] : ["vendor", "both"]).order("name").limit(2000),
    l.from("account").select("id, code, name").eq("org_id", org).eq("active", true).eq("is_group", false).in("root_type", credit ? ["income"] : ["expense", "asset"]).is("account_type", null).order("code").limit(1000),
    l.from("voucher").select("id, number, party_id, total").eq("org_id", org).eq("kind", credit ? "sales_invoice" : "purchase_bill").eq("status", "posted").order("date", { ascending: false }).limit(2000),
    dimensions(db, org),
  ]);
  return {
    parties: (parties ?? []) as { id: number; name: string }[],
    accounts: (accts ?? []) as { id: number; code: string; name: string }[],
    originals: ((docs ?? []) as { id: number; number: string; party_id: number; total: string }[]).map((d) => ({ id: d.id, number: d.number, party_id: d.party_id, total: Number(d.total) })),
    ...dims,
  };
}

export async function NewNote({ searchParams }: { searchParams: Promise<{ kind?: string; party?: string; original?: string }> }) {
  const { db, org } = await requireWriter();
  const sp = await searchParams;
  const kind = sp.kind === "debit" ? "debit_note" : "credit_note";
  const c = await noteChoices(db, org.id, kind);
  const initial: NoteInitial = { date: todayIST(), party_id: Number(sp.party) || null, original_id: Number(sp.original) || null };
  return (
    <div>
      <PageHeader title={kind === "credit_note" ? "New credit note" : "New debit note"} sub={kind === "credit_note" ? "Reduces what a customer owes you" : "Reduces what you owe a vendor"} />
      {!c.parties.length
        ? <Section><p className="text-[14px] text-cx-text-2">Add a {kind === "credit_note" ? "customer" : "vendor"} first, under <Link href="/parties" className={linkCls}>Customers and vendors</Link>.</p></Section>
        : <Section><NoteForm kind={kind} action={saveNote} initial={initial} {...c} /></Section>}
    </div>
  );
}

export async function NoteDraft({ v, items }: { v: { id: number; kind: string; date: string; party_id: number | null; original_id: number | null; reference: string | null; narration: string | null; fund_id: number | null }; items: { description: string; account_id: number; qty: string; rate: string; tax_rate: string; cost_centre_id: number | null }[] }) {
  const { db, org } = await requireWriter();
  const kind = v.kind === "debit_note" ? "debit_note" : "credit_note";
  const c = await noteChoices(db, org.id, kind);
  return (
    <NoteForm kind={kind} action={saveNote} {...c}
      initial={{
        id: v.id, date: v.date, party_id: v.party_id, original_id: v.original_id, reference: v.reference, narration: v.narration, fund_id: v.fund_id,
        items: items.map((i) => ({ description: i.description, account: String(i.account_id), qty: String(i.qty), rate: String(i.rate), tax: String(Number(i.tax_rate)), cc: i.cost_centre_id ? String(i.cost_centre_id) : "" })),
      }} />
  );
}
