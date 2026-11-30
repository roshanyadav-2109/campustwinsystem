import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST, KIND_LABEL } from "@/lib/format";
import { PageHeader, Section, Empty, Status, btnPrimary, btnQuiet, inputBase, labelCls, td, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { makeRecurring, runRecurring, toggleRecurring } from "./actions";

export const metadata = { title: "Recurring invoices and bills" };
type Rec = { id: number; title: string; kind: string; frequency: string; next_date: string; end_date: string | null; active: boolean; runs: number; last_run: string | null; doc: { items?: { qty: number; rate: number; tax_rate: number }[] }; party_id: number | null };
const FREQ: Record<string, string> = { weekly: "Every week", monthly: "Every month", quarterly: "Every quarter", yearly: "Every year" };

// A schedule copies an invoice or bill. When it falls due, a draft is made (never posted): a person checks and posts it, so approval rules still apply.
export default async function Recurring({ searchParams }: { searchParams: Promise<{ doc?: string }> }) {
  const { db, org, canWrite } = await requireBooks();
  const sp = await searchParams, l = loose(db), today = todayIST();
  const { data } = await l.from("recurring").select("id, title, kind, frequency, next_date, end_date, active, runs, last_run, doc, party_id").eq("org_id", org.id).order("id", { ascending: false }).limit(200);
  const list = (data ?? []) as Rec[];
  const { data: ps } = await l.from("party").select("id, name").eq("org_id", org.id).in("id", [...new Set(list.map((r) => r.party_id).filter((x) => x != null))]);
  const pname = new Map(((ps ?? []) as { id: number; name: string }[]).map((x) => [x.id, x.name]));
  const due = list.filter((r) => r.active && r.next_date <= today).length;
  const doc = sp.doc && /^\d{1,15}$/.test(sp.doc) ? sp.doc : "";
  const { data: src } = doc ? await l.from("voucher").select("number, kind, narration").eq("org_id", org.id).eq("id", Number(doc)).maybeSingle() : { data: null };
  const total = (r: Rec) => (r.doc.items ?? []).reduce((s, i) => s + Number(i.qty) * Number(i.rate) * (1 + Number(i.tax_rate) / 100), 0);
  return (
    <div>
      <PageHeader title="Recurring invoices and bills" sub="Rent, licence fees, subscriptions and anything else that repeats. Drafts are also made automatically every night; a person always posts them.">
        {canWrite && due > 0 && <ActionForm action={runRecurring}><Submit className={btnPrimary} pending="Making drafts">Make {due} due draft{due === 1 ? "" : "s"} now</Submit></ActionForm>}
      </PageHeader>
      {canWrite && (doc || list.length === 0) && (
        <Section title="Repeat a document" desc="Open a posted or draft invoice or bill and choose Repeat; its lines, party and tax details are copied.">
          <ActionForm action={makeRecurring} className="grid max-w-[640px] gap-3 sm:grid-cols-2">
            <div><label className={labelCls} htmlFor="doc">Document id</label><input id="doc" name="doc" defaultValue={doc} required inputMode="numeric" className={`${inputBase} w-full`} />
              {src && <p className="mt-1 text-[12px] text-cx-muted">{KIND_LABEL[src.kind] ?? src.kind} {src.number}</p>}</div>
            <div><label className={labelCls} htmlFor="title">Name</label><input id="title" name="title" required maxLength={120} defaultValue={src?.narration ?? ""} className={`${inputBase} w-full`} /></div>
            <div><label className={labelCls} htmlFor="freq">How often</label><select id="freq" name="freq" className={`${inputBase} w-full`}>{Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="next">First date</label><input id="next" name="next" type="date" defaultValue={today} required className={`${inputBase} w-full`} /></div>
            <div><label className={labelCls} htmlFor="end">Last date (optional)</label><input id="end" name="end" type="date" className={`${inputBase} w-full`} /></div>
            <div className="flex items-end"><Submit className={btnPrimary} pending="Saving">Save schedule</Submit></div>
          </ActionForm>
        </Section>
      )}
      <Section flush>
        {list.length === 0 ? <Empty>No schedules yet.</Empty> : (
          <table className="w-full text-[13.5px]">
            <thead><tr className="border-b border-cx-line text-left text-[12.5px] text-cx-muted">
              <th className="px-3 py-2.5 pl-5 font-medium">Name</th><th className="px-3 py-2.5 font-medium">Repeats</th><th className="px-3 py-2.5 font-medium">Next</th>
              <th className="px-3 py-2.5 text-right font-medium">About</th><th className="px-3 py-2.5 font-medium">Made</th><th className="px-3 py-2.5 pr-5" />
            </tr></thead>
            <tbody className="divide-y divide-cx-line">
              {list.map((r) => (
                <tr key={r.id}>
                  <td className={td}>{r.title}<span className="block text-[12px] text-cx-muted">{KIND_LABEL[r.kind]}{r.party_id && pname.get(r.party_id) ? `, ${pname.get(r.party_id)}` : ""}</span></td>
                  <td className={td}>{FREQ[r.frequency]}{r.end_date ? `, until ${fmtDate(r.end_date)}` : ""}</td>
                  <td className={td}>{r.active ? <>{fmtDate(r.next_date)} {r.next_date <= today && <Status tone="warn">Due</Status>}</> : <Status tone="off">Stopped</Status>}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(total(r))}</td>
                  <td className={td}>{r.runs}{r.last_run ? <span className="block text-[12px] text-cx-muted">last {fmtDate(r.last_run)}</span> : null}</td>
                  <td className={`${td} pr-5 text-right`}>
                    {canWrite && <ActionForm action={toggleRecurring}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="active" value={r.active ? "0" : "1"} /><Submit className={btnQuiet} pending="Saving">{r.active ? "Stop" : "Resume"}</Submit></ActionForm>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
      <p className="mt-2 text-[12px] text-cx-faint">Drafts are made when someone opens this screen and chooses to make them, not by themselves; nothing is posted or sent. <Link href="/invoices" className={linkCls}>Invoices</Link> and <Link href="/bills" className={linkCls}>Bills</Link> show the drafts.</p>
    </div>
  );
}
