import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { when } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip } from "@/components/ui";
import { Student } from "@/components/people";
import { AppChip } from "../applications/state";
import { onPhone } from "@/phone/on-phone";
import { PhoneVerify } from "@/phone/verify/verify";

export const metadata = { title: "Documents to check" };
export const dynamic = "force-dynamic";

type Row = { application_id: number; app_no: string; full_name: string | null; programme: string | null; status: string; waiting: number; returned: number; docs_ok: boolean; oldest: string | null };

// The verifier's queue: applications with files waiting, oldest first (database function verify_queue, 1044).
export default async function Verify() {
  const ctx = await getCtx();
  if (!ctx.isVerifier) redirect("/home");
  const { data } = await loose(ctx.db).rpc("verify_queue", { p_org: ctx.org.id });
  const rows = (data ?? []) as Row[];
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Documents to check" />
      {phone && rows.length > 0 ? <PhoneVerify rows={rows} /> : <Section className="pt-4" flush>
        {rows.length ? (
          <Table head={[{ label: "Applicant" }, { label: "Programme", hide: true }, { label: "Status", hide: true }, { label: "Waiting" }, { label: "Sent back", hide: true }, { label: "Waiting since", hide: true }]}>
            {rows.map((r) => (
              <tr key={r.application_id}>
                <td className={td}><Student href={`/applications/${r.application_id}`} name={r.full_name ?? "Unnamed"} small={r.app_no} /></td>
                <td className={tdHide}>{r.programme ?? ""}</td>
                <td className={tdHide}><AppChip status={r.status} /></td>
                <td className={td}>{r.waiting > 0 ? <Chip tone="warn">{r.waiting === 1 ? "1 file" : `${r.waiting} files`}</Chip> : <span className="text-cx-faint">None</span>}</td>
                <td className={tdHide}>{r.returned > 0 ? <Chip tone="bad">{r.returned}</Chip> : <span className="text-cx-faint">None</span>}</td>
                <td className={`${tdHide} whitespace-nowrap`}>{when(r.oldest)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing to check</Empty>}
      </Section>}
    </div>
  );
}
