import { requireRecruiter } from "@/lib/context";
import { loose } from "@/lib/loose";
import { RECRUITER_ROLE } from "@/lib/recruiter";
import { PageHeader, Section, Empty, Status, Table, td, inputBase, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { deactivateColleague } from "../actions";

export const metadata = { title: "Our team" };
export const dynamic = "force-dynamic";

type Person = { id: number; name: string | null; email: string | null; role: string; active: boolean; me: boolean };

export default async function RecruiterTeam() {
  const c = await requireRecruiter();
  const { data } = await loose(c.db).rpc("r_team", { p_org: c.org.id });
  const rows = (data ?? []) as Person[];
  const admin = rows.some((p) => p.me && p.role === "company_admin");
  return (
    <div className="max-w-[900px] space-y-4">
      <PageHeader title="Our team" sub="Colleagues from your company with access here. The placement office sends new invitations." />
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Name" }, { label: "Email" }, { label: "Role" }, { label: "" }]}>
            {rows.map((p) => (
              <tr key={p.id}><td className={td}>{p.name ?? ""}{p.me ? " (you)" : ""}</td><td className={td}>{p.email ?? ""}</td><td className={td}>{RECRUITER_ROLE[p.role] ?? p.role}</td>
                <td className={td}>{!p.active ? <Status tone="off">No access</Status> : admin && !p.me ? (
                  <ActionForm action={deactivateColleague} className="flex gap-2"><input type="hidden" name="id" value={p.id} />
                    <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required placeholder="Reason" aria-label="Reason" className={inputBase + " w-40"} /></label><Submit className={btnQuiet}>Remove access</Submit></ActionForm>) : null}</td></tr>
            ))}
          </Table>
        ) : <Empty>No one yet.</Empty>}
      </Section>
    </div>
  );
}
