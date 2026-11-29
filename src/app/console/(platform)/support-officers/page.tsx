import { createAdminClient } from "@/lib/supabase/admin";
import { ZoneHeader } from "@/components/console/table";
import { Section, inputCls, btnGhost, btnPrimary } from "@/components/console/ui";
import { AddOfficerForm } from "@/components/console/support-forms";
import { assignSupportOfficer, unassignSupportOfficer, setSupportOfficerActive } from "@/app/console/support-actions";

type Officer = { id: number; email: string; full_name: string; phone: string | null; active: boolean };
type Assign = { id: number; officer_id: number; school_id: number | null; university_id: number | null };

// Owner only (the platform layout shows support officers their own home instead).
export default async function SupportOfficersPage() {
  const admin = createAdminClient();
  const [{ data: o }, { data: a }, { data: schools }, { data: unis }, { data: g }] = await Promise.all([
    admin.from("support_officer" as never).select("id, email, full_name, phone, active").order("full_name"),
    admin.from("support_assignment" as never).select("id, officer_id, school_id, university_id"),
    admin.from("school").select("id, name, university_id").order("name"),
    admin.from("university").select("id, name").order("name"),
    admin.from("support_grant" as never).select("officer_id, school_id").is("revoked_at", null).gt("expires_at", new Date().toISOString()),
  ]);
  const officers = (o ?? []) as unknown as Officer[];
  const assigns = (a ?? []) as unknown as Assign[];
  const live = new Set(((g ?? []) as unknown as { officer_id: number; school_id: number }[]).map((x) => `${x.officer_id}:${x.school_id}`));
  const sName = new Map((schools ?? []).map((s) => [s.id, s.name]));
  const uName = new Map((unis ?? []).map((u) => [u.id, u.name]));
  const targets = [
    ...(unis ?? []).map((u) => ({ v: `u:${u.id}`, l: `${u.name} (all campuses)` })),
    ...(schools ?? []).filter((s) => !s.university_id).map((s) => ({ v: `s:${s.id}`, l: s.name })),
    ...(schools ?? []).filter((s) => s.university_id).map((s) => ({ v: `s:${s.id}`, l: `${s.name} (campus)` })),
  ];

  return (
    <div>
      <ZoneHeader title="Support officers" sub="CampusTwin staff who help institutions. They see an institution only while it allows them in, and never medical, salary, identity or payment-key data." />
      <div className="space-y-4">
        <Section title="Officers" desc={String(officers.length)} flush>
          {officers.length === 0 ? <p className="px-5 py-5 text-[13px] text-cx-muted">No support officers yet.</p> : (
            <ul className="divide-y divide-cx-line">
              {officers.map((x) => {
                const mine = assigns.filter((y) => y.officer_id === x.id);
                return (
                  <li key={x.id} className="space-y-2 px-5 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[14px] font-medium text-cx-text">{x.full_name}{!x.active && <span className="ml-2 text-[12px] font-normal text-cx-muted">(removed)</span>}</p>
                        <p className="text-[12px] text-cx-muted">{x.email}{x.phone ? ` · ${x.phone}` : ""}</p>
                      </div>
                      <form action={setSupportOfficerActive}>
                        <input type="hidden" name="id" value={x.id} />
                        <input type="hidden" name="active" value={x.active ? "false" : "true"} />
                        <button className={btnGhost}>{x.active ? "Remove" : "Restore"}</button>
                      </form>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {mine.length === 0 && <span className="text-[12.5px] text-cx-muted">Not assigned to any institution.</span>}
                      {mine.map((y) => (
                        <form key={y.id} action={unassignSupportOfficer} className="inline-flex items-center gap-1 rounded-md border border-cx-line px-2 py-1 text-[12.5px]">
                          <input type="hidden" name="id" value={y.id} />
                          <span>{y.school_id ? sName.get(y.school_id) : `${uName.get(y.university_id ?? 0)} (all campuses)`}</span>
                          {y.school_id && live.has(`${x.id}:${y.school_id}`) && <span className="text-emerald-700">· access now</span>}
                          <button className="ml-1 text-cx-muted hover:text-rose-700" aria-label="Remove assignment">×</button>
                        </form>
                      ))}
                    </div>
                    {x.active && (
                      <form action={assignSupportOfficer} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="officerId" value={x.id} />
                        <label className="sr-only" htmlFor={`as-${x.id}`}>Assign to</label>
                        <select id={`as-${x.id}`} name="target" className={`${inputCls} max-w-xs`} defaultValue="">
                          <option value="" disabled>Assign to an institution…</option>
                          {targets.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
                        </select>
                        <button className={btnPrimary}>Assign</button>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
        <Section title="Add a support officer"><AddOfficerForm /></Section>
      </div>
    </div>
  );
}
