import { requireOperator } from "@/lib/context";
import { loose } from "@/lib/loose";
import { storageReady } from "@/lib/r2";
import { razorpayOn } from "@/lib/razorpay";
import { INDEXABLE_EXACT, INDEXABLE_PREFIXES } from "@/lib/indexing";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Status } from "@/components/ui";
import { nowMs } from "@/lib/clock";

export const metadata = { title: "System status" };
export const dynamic = "force-dynamic";

type Job = { name: string; schedule: string; active: boolean; last_status: string | null; last_start: string | null; last_end: string | null; last_message: string | null };
type Health = {
  now: string; database: boolean; cron_readable: boolean; jobs: Job[]; organisations: number; employees: number;
  files_waiting_to_be_removed: number; open_invoices: number;
};

// A nightly job should have run in the last day and a half.
const STALE_MS = 36 * 3600 * 1000;
const when = (iso: string | null) => (iso ? `${fmtDate(iso.slice(0, 10))} ${new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}` : "never");

// For Eternity staff only. Booleans about configuration are shown, never the values.
export default async function SystemStatus() {
  const ctx = await requireOperator();
  const { data, error } = await loose(ctx.db).rpc("console_status");
  const h = (data ?? null) as Health | null;
  const now = h ? new Date(h.now).getTime() : nowMs();
  const env: [string, boolean, string][] = [
    ["Private file storage", storageReady(), "Needed for documents, resumes and receipts"],
    ["Service key for the server", !!process.env.SUPABASE_SERVICE_ROLE_KEY, "Needed for sign-up, careers pages and the product page"],
    ["Online payments", razorpayOn(), "Off is normal until a payment account is opened; invoices are then marked paid by hand"],
    ["Google sign-in", process.env.HR_GOOGLE_SIGNIN === "1", "Optional"],
    ["Microsoft sign-in", process.env.HR_MICROSOFT_SIGNIN === "1" && !!process.env.MS_CLIENT_ID, "Optional"],
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="System status" sub="Checked just now" />
      <Section title="Checks" flush>
        <Table head={[{ label: "Check" }, { label: "State" }, { label: "Notes" }]}>
          <tr><td className={td}>Database</td><td className={td}><Status tone={h?.database ? "ok" : "bad"}>{h?.database ? "Reachable" : `Not reachable${error ? `: ${error.message}` : ""}`}</Status></td>
            <td className={td}>{h ? `${h.organisations} organisations, ${h.employees} employee records` : ""}</td></tr>
          {env.map(([name, on, note]) => (
            <tr key={name}><td className={td}>{name}</td><td className={td}><Status tone={on ? "ok" : name === "Google sign-in" || name === "Microsoft sign-in" || name === "Online payments" ? "off" : "bad"}>{on ? "Configured" : "Not set"}</Status></td><td className={td}>{note}</td></tr>
          ))}
          <tr><td className={td}>Files waiting to be removed</td><td className={td}><Status tone={(h?.files_waiting_to_be_removed ?? 0) > 200 ? "warn" : "ok"}>{h?.files_waiting_to_be_removed ?? 0}</Status></td>
            <td className={td}>Removed from storage by the clean-up; a large number that keeps growing means the clean-up is stuck</td></tr>
          <tr><td className={td}>Open invoices</td><td className={td}>{h?.open_invoices ?? 0}</td><td className={td}>Across all customers</td></tr>
          <tr><td className={td}>Search engines</td><td className={td}><Status tone="ok">Closed except</Status></td>
            <td className={td}>{[...INDEXABLE_EXACT, ...INDEXABLE_PREFIXES].join(", ")}. Every other page says noindex.</td></tr>
        </Table>
      </Section>

      <Section title="Nightly jobs" desc="Times are India time. A job that has not run in a day and a half is marked." flush>
        {h && h.cron_readable ? (
          <Table head={[{ label: "Job" }, { label: "Schedule (UTC)" }, { label: "Last run" }, { label: "Result" }]}>
            {h.jobs.map((j) => {
              const late = !j.last_start || now - new Date(j.last_start).getTime() > STALE_MS;
              const failed = j.last_status === "failed";
              return (
                <tr key={j.name}>
                  <td className={td}>{j.name}{!j.active && <span className="ml-2 text-[12px] text-cx-warn">switched off</span>}</td>
                  <td className={`${td} tabular-nums`}>{j.schedule}</td>
                  <td className={td}><Status tone={failed ? "bad" : late || !j.active ? "warn" : "ok"}>{when(j.last_start)}</Status></td>
                  <td className={td}>{j.last_status ?? "no run recorded"}{failed && j.last_message ? `: ${j.last_message}` : ""}</td>
                </tr>
              );
            })}
          </Table>
        ) : <p className="px-5 py-6 text-[13.5px] text-cx-muted">The job log cannot be read from here.</p>}
      </Section>
    </div>
  );
}
