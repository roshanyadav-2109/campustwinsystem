import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, Empty, td, inputCls, labelCls, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveAccounting, postToZoho, testZoho, disconnectZoho } from "./actions";

export const metadata = { title: "Accounting" };
export const dynamic = "force-dynamic";

type Key = { key: string; side: string; ledger: string; mapped: boolean };
type MapRow = { key: string; ledger: string; code: string | null };
type Post = { kind: string; target: string; status: string; external_id: string | null; error: string | null; at: string };
type Run = { id: number; month: string; status: string; net: number; posts: Post[] };
type Settings = { target: string; voucher_type: string; company_name: string | null; cost_centre_by: string; create_masters: boolean; post_payment: boolean; keys: Key[]; maps: MapRow[]; can_connect: boolean;
  zoho: { connected: boolean; dc: string; org_name: string | null; hint: string | null; tested_ok: boolean | null; tested_at: string | null } };

const TARGETS: [string, string][] = [["tally", "Tally (TallyPrime or ERP 9) XML file"], ["zoho", "Zoho Books (posted directly)"], ["busy", "Busy (CSV for Import Voucher from Excel)"], ["marg", "Marg ERP (CSV for ERP Bridger)"], ["csv", "Any other software (CSV or Excel)"]];
const mon = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
const label = (k: string) => {
  const p = k.split(":"); const rest = p.slice(2).join(":");
  if (p[0] === "expense") return p[1] === "comp" ? `Expense for ${rest}` : p[1] === "dept" ? `Expense for department ${rest}` : "Salary expense, everyone not listed";
  if (p[0] === "employer_expense") return `Employer cost ${p[1]}`;
  if (p[0] === "payable") return /^(PT|TDS|.*_(EE|ER)|PF_ADMIN)$/.test(p[1]) ? `${p[1]} payable` : `${p[1]} (deduction)`;
  return k;
};
const MSG: Record<string, string> = { connected: "Zoho Books is connected.", off: "Zoho Books is not switched on for this installation yet.", denied: "Only the account owner or the HR Head can connect Zoho Books.",
  state: "The Zoho sign-in expired. Please try again.", refused: "Zoho Books was not approved.", token: "Zoho Books did not give access. Please try again.", noorg: "No Zoho Books organisation was found for that sign-in.", save: "Could not save the connection.", failed: "Could not reach Zoho Books." };
const FIXED: [string, string, string, string][] = [["expensedefault", "expense:default", "Salary expense (everyone not listed below)", "Salaries and Wages"], ["netpayable", "net_payable", "Net salary payable", "Salary Payable"], ["bank", "bank", "Bank (for the payment entry)", "Bank Account"]];

export default async function Accounting({ searchParams }: { searchParams: Promise<{ zoho?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  if (!ctx.roles.some((r) => ["payroll", "hr_head", "accounts"].includes(r))) redirect("/home");
  const db = loose(ctx.db);
  const [{ data: st }, { data: runs }] = await Promise.all([db.rpc("acct_get", { p_org: ctx.org.id }), db.rpc("acct_runs", { p_org: ctx.org.id })]);
  const s = st as Settings;
  const list = (runs ?? []) as Run[];
  const map = new Map(s.maps.map((m) => [m.key, m]));
  const shown = s.keys.filter((k) => k.key !== "net_payable" && k.key !== "bank");
  const shownKeys = new Set(shown.map((k) => k.key));
  const extra = s.maps.filter((m) => !shownKeys.has(m.key) && !FIXED.some((f) => f[1] === m.key));
  const z = s.zoho;
  const row = (i: number, key: string, ledger: string | undefined, code: string | null | undefined, ph: string) => (
    <tr key={key}>
      <td className="py-1 pr-3 text-cx-text"><input type="hidden" name={`k${i}`} value={key} />{label(key)}</td>
      <td className="py-1 pr-3"><input name={`l${i}`} defaultValue={ledger ?? ""} placeholder={ph} maxLength={150} className={inputCls} aria-label={label(key)} /></td>
      <td className="py-1"><input name={`c${i}`} defaultValue={code ?? ""} maxLength={50} className={inputCls} aria-label={`${label(key)} code`} /></td>
    </tr>
  );
  return (
    <div className="space-y-4">
      <PageHeader title="Accounting" sub="Send each approved payroll run to your books as one balanced journal entry" />
      {sp.zoho && <p role="status" className="rounded-[10px] border border-cx-line bg-cx-card px-5 py-3 text-[13.5px] text-cx-text-2">{MSG[sp.zoho] ?? "Done."}</p>}

      <Section title="Your accounting software and ledger names" desc="Type the ledger (account) names exactly as they are in your books. A blank line uses the standard name shown in grey.">
        <ActionForm action={saveAccounting} className="space-y-4 px-5 pb-5">
          <div className="grid gap-3 md:grid-cols-3">
            <div><label className={labelCls} htmlFor="target">Where the entries go</label>
              <select id="target" name="target" defaultValue={s.target} className={inputCls}>{TARGETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="company">Company name in Tally</label>
              <input id="company" name="company" defaultValue={s.company_name ?? ""} maxLength={150} className={inputCls} placeholder="As shown in Tally" /></div>
            <div><label className={labelCls} htmlFor="voucher_type">Tally voucher type</label>
              <select id="voucher_type" name="voucher_type" defaultValue={s.voucher_type} className={inputCls}><option>Journal</option><option>Payroll</option></select></div>
            <div><label className={labelCls} htmlFor="cost_centre_by">Cost centre</label>
              <select id="cost_centre_by" name="cost_centre_by" defaultValue={s.cost_centre_by} className={inputCls}><option value="none">None</option><option value="department">By department</option><option value="location">By location</option></select></div>
            <label className="flex items-center gap-2 pt-6 text-[13.5px] text-cx-text-2"><input type="checkbox" name="create_masters" defaultChecked={s.create_masters} /> Tally: also create missing ledgers and cost centres</label>
            <label className="flex items-center gap-2 pt-6 text-[13.5px] text-cx-text-2"><input type="checkbox" name="post_payment" defaultChecked={s.post_payment} /> Also make the payment entry (net salary payable to bank) once a run is paid</label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13.5px]">
              <thead><tr className="text-left text-[12.5px] text-cx-muted"><th className="py-1 pr-3 font-medium">Line</th><th className="py-1 pr-3 font-medium">Ledger name</th><th className="py-1 font-medium">Your account code (optional)</th></tr></thead>
              <tbody>
                {FIXED.map(([n, key, title, def]) => (
                  <tr key={key}>
                    <td className="py-1 pr-3 text-cx-text">{title}</td>
                    <td className="py-1 pr-3"><input name={`fixed_${n}`} defaultValue={map.get(key)?.ledger ?? ""} placeholder={def} maxLength={150} className={inputCls} aria-label={title} /></td>
                    <td className="py-1"><input name={`fixedcode_${n}`} defaultValue={map.get(key)?.code ?? ""} maxLength={50} className={inputCls} aria-label={`${title} code`} /></td>
                  </tr>
                ))}
                {shown.map((k, i) => row(i, k.key, map.get(k.key)?.ledger, map.get(k.key)?.code, k.ledger))}
                {extra.map((m, i) => row(shown.length + i, m.key, m.ledger, m.code, ""))}
                {[0, 1, 2].map((i) => (
                  <tr key={`e${i}`}>
                    <td className="py-1 pr-3"><div className="flex gap-2">
                      <select name={`ek${i}`} defaultValue="" className={inputCls} aria-label="Kind of line"><option value="">Add a line…</option><option value="dept">Department expense</option><option value="comp">Pay component expense</option><option value="payable">Payable or recoverable (code)</option><option value="employer">Employer contribution expense (code)</option></select>
                      <input name={`en${i}`} placeholder="Department name or code" maxLength={80} className={inputCls} aria-label="Department name or code" /></div></td>
                    <td className="py-1 pr-3"><input name={`el${i}`} maxLength={150} className={inputCls} aria-label="Ledger name" /></td>
                    <td className="py-1"><input name={`ec${i}`} maxLength={50} className={inputCls} aria-label="Account code" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Submit className={btnPrimary}>Save</Submit>
        </ActionForm>
      </Section>

      <Section title="Zoho Books" desc="Connect your own Zoho Books organisation; entries are created there as journals. Nothing else in Zoho is read or changed.">
        <div className="space-y-3 px-5 pb-5 text-[13.5px] text-cx-text-2">
          {z.connected ? (
            <>
              <p>Connected to <b className="text-cx-text">{z.org_name ?? "your organisation"}</b> (data centre .{z.dc}), key ending {z.hint}. {z.tested_ok === true ? <Status tone="ok">Tested {z.tested_at ? fmtDate(z.tested_at) : ""}</Status> : z.tested_ok === false ? <Status tone="bad">Last test failed</Status> : null}</p>
              <div className="flex gap-2">
                <ActionForm action={testZoho}><Submit className={btnGhost} pending="Testing">Test connection</Submit></ActionForm>
                {s.can_connect && <ActionForm action={disconnectZoho}><Submit className={btnGhost}>Disconnect</Submit></ActionForm>}
              </div>
            </>
          ) : s.can_connect ? (
            <p className="flex flex-wrap items-center gap-2">Choose your Zoho data centre and sign in:
              {[["in", "India"], ["com", "US"], ["eu", "Europe"], ["com.au", "Australia"], ["jp", "Japan"]].map(([v, l]) => <a key={v} href={`/auth/zoho/start?dc=${v}`} className={v === "in" ? btnPrimary : btnGhost}>{l}</a>)}</p>
          ) : <p>The account owner or the HR Head connects Zoho Books.</p>}
        </div>
      </Section>

      <Section title="Runs" desc="Approved and paid runs. A file can be downloaded any number of times; a Zoho journal is posted once per run.">
        {list.length === 0 ? <Empty>No approved run yet.</Empty> : (
          <Table head={[{ label: "Month" }, { label: "Status" }, { label: "Salary entry" }, { label: "Payment entry" }]}>
            {list.map((r) => (
              <tr key={r.id} className="border-t border-cx-line">
                <td className={td}>{mon(r.month)} <span className="text-cx-muted">run {r.id}</span></td>
                <td className={td}>{r.status === "paid" ? "Paid" : "Approved"}</td>
                {(["salary", "payment"] as const).map((kind) => {
                  const available = kind === "salary" || (r.status === "paid" && s.post_payment);
                  const p = r.posts.find((x) => x.kind === kind && x.target === "zoho");
                  const fmt = s.target === "zoho" ? "csv" : s.target;
                  return (
                    <td key={kind} className={td}>
                      {!available ? <span className="text-cx-muted">{kind === "payment" && r.status !== "paid" ? "After the run is paid" : "Off"}</span> : (
                        <div className="flex flex-wrap items-center gap-2">
                          {s.target === "zoho" ? (p?.status === "posted" ? <Status tone="ok">In Zoho, journal {p.external_id}</Status> : (
                            <ActionForm action={postToZoho}><input type="hidden" name="run" value={r.id} /><input type="hidden" name="kind" value={kind} />
                              <Submit className={btnGhost} pending="Posting">{p?.status === "failed" ? "Try again" : "Post to Zoho Books"}</Submit></ActionForm>))
                            : <a className={linkCls} href={`/api/accounting/file?run=${r.id}&kind=${kind}&format=${fmt}`}>Download {s.target === "tally" ? "XML" : "CSV"}</a>}
                          {s.target === "tally" && <a className={linkCls} href={`/api/accounting/file?run=${r.id}&kind=${kind}&format=tally-masters`}>Ledgers only</a>}
                          {s.target === "zoho" && <a className={linkCls} href={`/api/accounting/file?run=${r.id}&kind=${kind}&format=csv`}>CSV</a>}
                          {p?.status === "failed" && p.error && <span className="text-cx-bad">{p.error}</span>}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </Table>
        )}
      </Section>

      <Section title="How to bring it in">
        <div className="space-y-2 px-5 pb-5 text-[13.5px] text-cx-text-2">
          <p><b className="text-cx-text">Tally:</b> in TallyPrime choose Import Data, Vouchers, and select the XML file (ERP 9: Import of Data). If Tally says a ledger does not exist, import the &quot;Ledgers only&quot; file first, once. To send it straight from a computer on your own network, switch on the Tally HTTP server (default port 9000) and run <code>curl -X POST -H &quot;Content-Type: text/xml&quot; --data-binary @file.xml http://localhost:9000</code>. Eternity cannot reach a Tally on your private network, so it never pushes to it.</p>
          <p><b className="text-cx-text">Busy:</b> Administration, Data Export/Import, Import Voucher from Excel, voucher type Journal; map the file&apos;s columns once. <b className="text-cx-text">Marg:</b> Transactions, ERP Bridger, Import Accounts, after setting up an import method for the columns.</p>
          <p><b className="text-cx-text">QuickBooks Online:</b> Intuit no longer sells it in India, so there is no direct link; use the CSV for any other software.</p>
        </div>
      </Section>
    </div>
  );
}
