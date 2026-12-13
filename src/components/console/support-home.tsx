import Link from "@/components/ui/hover-link";
import { createAdminClient } from "@/lib/supabase/admin";
import { ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { RequestAccessForm } from "@/components/console/support-forms";
import { CsmTicketList } from "@/components/console/csm-views";
import { csmTickets } from "@/lib/csm";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const IST = 5.5 * 3600_000;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const when = (iso: string) => { const d = new Date(new Date(iso).getTime() + IST); const h = d.getUTCHours();
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}, ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };

type Row = { school_id: number; school_name: string; slug: string; university_name: string | null; grant_id: number | null; can_write: boolean | null; expires_at: string | null; requested_at: string | null };

// A support officer's console home: the institutions assigned to them (open any time, read-only, every view logged; owner,
// 10 Dec 2026), whether each has allowed changes right now, and their open tickets.
// canAsk: Customer success asks each institution for "can make changes"; Onboarding sets up its assigned institutions
// without asking (1001).
export async function SupportHome({ email, name, canAsk = true }: { email: string; name: string; canAsk?: boolean }) {
  const [{ data }, tickets] = await Promise.all([
    createAdminClient().rpc("support_my_institutions" as never, { p_email: email } as never),
    csmTickets(email, "active"),
  ]);
  const rows = (data ?? []) as Row[];
  return (
    <div className="space-y-4">
      <ZoneHeader title="My institutions" sub={canAsk ? `${name} · You see the institutions assigned to you; changes need the institution's permission.` : `${name} · The institutions assigned to you for set-up.`} />
      <Section flush>
        {rows.length === 0 ? <p className="px-5 py-6 text-[13px] text-cx-muted">No institutions are assigned to you yet.</p> : (
          <ul className="divide-y divide-cx-line">
            {rows.map((r) => (
              <li key={r.school_id} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-cx-text">{r.school_name}</p>
                    <p className="text-[12px] text-cx-muted">{r.university_name ? `${r.university_name} · ` : ""}{r.slug}.campustwin.org</p>
                  </div>
                  <span className="flex items-center gap-3">
                    {r.grant_id && r.expires_at && r.can_write
                      ? <span className="text-[12.5px] text-emerald-700">Changes allowed until {when(r.expires_at)}</span>
                      : <span className="text-[12.5px] text-cx-muted">{!canAsk ? "Set-up" : r.requested_at ? `Asked to make changes ${when(r.requested_at)}` : "Read-only"}</span>}
                    <Link href={`/console/school/${r.school_id}/health`} className="rounded-md bg-cx-text px-3 py-1.5 text-[13px] font-medium text-white hover:bg-black">Open</Link>
                    {/* "can make changes": setup, roles and data import on the institution's own website (0273) */}
                    {r.grant_id && r.can_write && <a href={`https://${r.slug}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/dashboard`} className="rounded-md border border-cx-line px-3 py-1.5 text-[13px] font-medium text-cx-text hover:bg-cx-hover">Open institution</a>}
                  </span>
                </div>
                {canAsk && !(r.grant_id && r.can_write) && <RequestAccessForm schoolId={r.school_id} requestedAt={r.requested_at} />}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Open tickets" flush>
        <CsmTicketList rows={tickets} hrefFor={(t) => (t.school_id ? `/console/school/${t.school_id}/tickets/${t.id}` : "/console")} />
      </Section>
      <p className="text-[12.5px] text-cx-muted">Every page you open is recorded in the institution&apos;s access log as CampusTwin Support. Grievance details are never shown here: they stay with the institution&apos;s committee. To change anything, ask the institution for &quot;can make changes&quot;; then Open institution lets you work on its own website as its IT coordinator.</p>
    </div>
  );
}
