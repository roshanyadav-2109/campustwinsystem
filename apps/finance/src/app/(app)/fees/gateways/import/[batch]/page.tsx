import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { fmtDate, amt } from "@/lib/format";
import { PROVIDER_LABEL } from "@/lib/gateways";
import { PageHeader, Section, Empty, linkCls } from "@/components/ui";
import { ContinueFetch, ConfirmImport, PaymentRows, type Row } from "../client";

export const metadata = { title: "Past payments" };
const PAGE = 100;
type Counts = Partial<Record<"total" | "amount" | "new" | "new_amount" | "existing" | "existing_amount" | "unmatched" | "unmatched_amount", number>>;
type B = { id: number; gateway_id: number; provider: string; mode: string; source: string; file_name: string | null; from_date: string | null; to_date: string | null; status: string; notes: string[]; counts: Counts };
const SHOW = [["", "All", "total", "amount"], ["new", "New", "new", "new_amount"], ["existing", "Already in Finance", "existing", "existing_amount"], ["unmatched", "Unmatched", "unmatched", "unmatched_amount"]] as const;

export default async function ImportBatch({ params, searchParams }: { params: Promise<{ batch: string }>; searchParams: Promise<{ show?: string; page?: string }> }) {
  const { batch } = await params;
  if (!/^\d+$/.test(batch)) notFound();
  const ctx = await feeCtx("setup");
  if (!ctx.hasAny(["owner", "finance_head"])) redirect("/fees");
  const sp = await searchParams;
  const l = loose(ctx.db);
  const { data } = await l.from("gateway_import").select("id, gateway_id, provider, mode, source, file_name, from_date, to_date, status, notes, counts").eq("org_id", ctx.org.id).eq("id", Number(batch)).maybeSingle();
  if (!data) notFound();
  const b = data as B;
  const head = <p className="text-[13.5px] text-cx-muted"><Link href="/fees/gateways/import" className={linkCls}>Import past payments</Link>{"  "}
    {PROVIDER_LABEL[b.provider] ?? b.provider}{b.mode === "test" ? " (test mode)" : ""}, {b.source === "csv" ? b.file_name : `${fmtDate(b.from_date)} to ${fmtDate(b.to_date)}`}</p>;
  if (b.status === "fetching") return <div className="space-y-4"><PageHeader title="Past payments" />{head}<ContinueFetch batch={b.id} easebuzz={b.provider === "easebuzz"} /></div>;
  if (b.status === "cancelled") return <div className="space-y-4"><PageHeader title="Past payments" />{head}<p className="text-[13.5px] text-cx-muted">This import was cancelled.</p></div>;

  const show = SHOW.find(([v]) => v === sp.show)?.[0] ?? "";
  const page = Math.max(1, Number(sp.page) || 1);
  let q = l.from("gateway_import_row").select("id, payment_id, order_id, amount, currency, paid_at, method, payer_name, payer_email, payer_phone, fee, detail, raw, match, match_note, outcome, error, receipt_id, voucher_id, existing_receipt_id, match_payer_id", { count: "exact" })
    .eq("batch_id", b.id).order("paid_at", { ascending: false }).order("id").range((page - 1) * PAGE, page * PAGE - 1);
  if (show) q = q.eq("match", show);
  const count = (f: (x: ReturnType<typeof l.from>) => ReturnType<typeof l.from>) => f(l.from("gateway_import_row").select("id", { count: "exact", head: true }).eq("batch_id", b.id));
  const [{ data: found, count: total }, pending, pendingUnmatched, failed, imported, gws, accts, fs] = await Promise.all([
    q,
    count((x) => x.eq("outcome", "pending").eq("match", "new")),
    count((x) => x.eq("outcome", "pending").eq("match", "unmatched")),
    count((x) => x.eq("outcome", "error")),
    count((x) => x.eq("outcome", "imported")),
    l.rpc("fee_gw_list", { p_org: ctx.org.id }),
    ctx.books ? l.from("account").select("id, code, name").eq("org_id", ctx.org.id).in("account_type", ["bank", "cash"]).eq("active", true).order("code") : Promise.resolve({ data: [] }),
    l.from("fee_settings").select("default_bank_account").eq("org_id", ctx.org.id).maybeSingle(),
  ]);
  const raw = (found ?? []) as (Row & { match_payer_id: number | null })[];
  const payerIds = [...new Set(raw.map((r) => r.match_payer_id).filter(Boolean))];
  const receiptIds = [...new Set(raw.map((r) => r.receipt_id ?? r.existing_receipt_id).filter(Boolean))];
  const [{ data: payers }, { data: receipts }] = await Promise.all([
    payerIds.length ? l.from("payer").select("id, name, admission_no").eq("org_id", ctx.org.id).in("id", payerIds) : Promise.resolve({ data: [] }),
    receiptIds.length ? l.from("fee_receipt").select("id, number").eq("org_id", ctx.org.id).in("id", receiptIds) : Promise.resolve({ data: [] }),
  ]);
  const names = new Map(((payers ?? []) as { id: number; name: string; admission_no: string }[]).map((p) => [p.id, `${p.name} (${p.admission_no})`]));
  const numbers = new Map(((receipts ?? []) as { id: number; number: string }[]).map((r) => [r.id, r.number]));
  const rows: Row[] = raw.map((r) => ({ ...r, student: names.get(r.match_payer_id ?? 0) ?? null, receipt_no: numbers.get(r.receipt_id ?? r.existing_receipt_id ?? 0) ?? null }));
  const settle = ((gws.data ?? []) as { id: number; receipt_account: number | null }[]).find((g) => g.id === b.gateway_id)?.receipt_account
    ?? (fs.data as { default_bank_account: number | null } | null)?.default_bank_account ?? null;
  const pages = Math.max(1, Math.ceil((total ?? 0) / PAGE));
  const href = (s: string, p = 1) => `/fees/gateways/import/${b.id}?${new URLSearchParams({ ...(s ? { show: s } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;
  const left = (pending.count ?? 0) + (pendingUnmatched.count ?? 0) + (failed.count ?? 0);
  const done = imported.count ?? 0;
  // the receipts carry the days the payments were made, so the receipts list opens on those days
  let receiptsHref = "/fees/receipts";
  if (done > 0) {
    const edge = (ascending: boolean) => l.from("gateway_import_row").select("paid_at").eq("batch_id", b.id).eq("outcome", "imported").order("paid_at", { ascending }).limit(1).maybeSingle();
    const [first, last] = await Promise.all([edge(true), edge(false)]);
    const day = (v?: string) => (v ? new Date(Date.parse(v) + 5.5 * 3600e3).toISOString().slice(0, 10) : "");
    receiptsHref += `?${new URLSearchParams({ from: day(first.data?.paid_at), to: day(last.data?.paid_at) })}`;
  }

  return (
    <div>
      <PageHeader title="Past payments" />
      <div className="mb-4">{head}{b.notes.map((n) => <p key={n} className="mt-1 text-[13px] text-cx-warn">{n}</p>)}</div>
      <nav className="mb-5 flex flex-wrap gap-x-10 gap-y-3" aria-label="Show">
        {SHOW.map(([v, label, n, a]) => (
          <Link key={v} href={href(v)} aria-current={show === v ? "page" : undefined} className={`border-b-2 pb-1 ${show === v ? "border-cx-text" : "border-transparent"}`}>
            <span className="block text-[12.5px] text-cx-muted">{label}</span>
            <span className="block text-[22px] font-semibold tabular-nums leading-7 text-cx-text">{b.counts[n] ?? 0}</span>
            <span className="block text-[12.5px] tabular-nums text-cx-muted">{amt(b.counts[a] ?? 0)}</span>
          </Link>
        ))}
      </nav>
      {done > 0 && <p className="mb-4 text-[13.5px] text-cx-text">{done} imported. <Link href={receiptsHref} className={linkCls}>Fee receipts</Link> carry the date each payment was made.</p>}
      {left > 0 && !ctx.readOnly && <ConfirmImport batch={b.id} books={ctx.books} accounts={(accts.data ?? []) as { id: number; code: string; name: string }[]} defaultAccount={settle}
        fresh={pending.count ?? 0} unmatched={pendingUnmatched.count ?? 0} errors={failed.count ?? 0} started={done > 0} />}
      {left === 0 && done === 0 && (b.counts.total ?? 0) > 0 && <p className="mb-4 text-[13.5px] text-cx-text">Everything here is already in Finance. There is nothing to import.</p>}
      <Section flush>
        {rows.length ? <PaymentRows rows={rows} /> : <Empty>{(b.counts.total ?? 0) === 0 ? "The gateway has no successful payments in this range." : "Nothing here."}</Empty>}
      </Section>
      {pages > 1 && (
        <p className="mt-3 flex items-center gap-3 text-[13px] text-cx-muted">
          {page > 1 && <Link href={href(show, page - 1)} className={linkCls}>Previous</Link>}
          <span>Page {page} of {pages}</span>
          {page < pages && <Link href={href(show, page + 1)} className={linkCls}>Next</Link>}
        </p>
      )}
    </div>
  );
}
