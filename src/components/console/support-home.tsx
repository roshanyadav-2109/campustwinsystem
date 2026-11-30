import Link from "@/components/ui/hover-link";
import { createAdminClient } from "@/lib/supabase/admin";
import { ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { RequestAccessForm } from "@/components/console/support-forms";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const IST = 5.5 * 3600_000;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const when = (iso: string) => { const d = new Date(new Date(iso).getTime() + IST); const h = d.getUTCHours();
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}, ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };

type Row = { school_id: number; school_name: string; slug: string; university_name: string | null; grant_id: number | null; can_write: boolean | null; expires_at: string | null; requested_at: string | null };

// A support officer's console home: only the institutions assigned to them, and
// whether each one has allowed access right now.
export async function SupportHome({ email, name }: { email: string; name: string }) {
  const { data } = await createAdminClient().rpc("support_my_institutions" as never, { p_email: email } as never);
  const rows = (data ?? []) as Row[];
  return (
    <div>
      <ZoneHeader title="My institutions" sub={`${name} · CampusTwin support. You can open an institution only while it allows you in.`} />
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
                  {r.grant_id && r.expires_at ? (
                    <span className="flex items-center gap-3">
                      <span className="text-[12.5px] text-emerald-700">Allowed until {when(r.expires_at)} · {r.can_write ? "can make changes" : "read-only"}</span>
                      <Link href={`/console/school/${r.school_id}`} className="rounded-md bg-cx-text px-3 py-1.5 text-[13px] font-medium text-white hover:bg-black">Open</Link>
                      {/* "can make changes": setup, roles and data import on the institution's own website (0273) */}
                      {r.can_write && <a href={`https://${r.slug}.${BASE}/dashboard`} className="rounded-md border border-cx-line px-3 py-1.5 text-[13px] font-medium text-cx-text hover:bg-cx-hover">Open institution</a>}
                    </span>
                  ) : <span className="text-[12.5px] text-cx-muted">{r.requested_at ? `Asked ${when(r.requested_at)}, waiting` : "No access"}</span>}
                </div>
                {!r.grant_id && <RequestAccessForm schoolId={r.school_id} requestedAt={r.requested_at} />}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <p className="mt-3 text-[12.5px] text-cx-muted">With &quot;can make changes&quot;, Open institution lets you work on the institution&apos;s own website as its ERP coordinator: setup, roles and positions (not Head or Founder), allotments, and adding or importing students, parents and staff. Medical records, salaries, identity documents, marks, fees and payment keys are never shown to support, even with access. Every page you open and every change you make is recorded in the institution&apos;s access log.</p>
    </div>
  );
}
