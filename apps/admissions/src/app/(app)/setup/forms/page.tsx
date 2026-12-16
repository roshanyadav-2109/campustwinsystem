import Link from "next/link";
import { headers } from "next/headers";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, linkCls } from "@/components/ui";
import { FormEditor, type FormRow } from "./form-editor";

export const metadata = { title: "Application forms" };
export const dynamic = "force-dynamic";

// Application forms of the current cycle and the applicant portal's address.
export default async function Forms() {
  const ctx = await requireHead();
  const db = loose(ctx.db);
  const [{ data }, programmes, h] = await Promise.all([
    db.from("form").select("id, name, programme_ids, instructions, fields, documents, fee, opens_on, closes_on, is_open").eq("org_id", ctx.org.id).order("id", { ascending: false }),
    programmesOf(ctx), headers(),
  ]);
  const forms = (data ?? []) as FormRow[];
  const portal = ctx.publicCode ? `https://${h.get("host") ?? ""}/apply/${ctx.publicCode}` : null;
  return (
    <div className="max-w-[1040px] space-y-4">
      <PageHeader title="Application forms" sub="Applicants sign in on the portal with a one-time code sent to their email, save as they go, and submit." />
      {portal && (
        <Section title="Applicant portal">
          <input readOnly aria-label="Applicant portal address" value={portal} className={inputCls} />
          <p className="mt-2 text-[12.5px] leading-5 text-cx-muted">Put this on your website. Until your institution connects an email provider, sign-in codes cannot be sent on the live portal; in the demo the code is shown on screen.</p>
        </Section>
      )}
      <Section flush>
        {forms.length ? (
          <Table head={[{ label: "Form" }, { label: "Programmes" }, { label: "Dates" }, { label: "Questions", right: true }, { label: "On the portal" }]}>
            {forms.map((f) => (
              <tr key={f.id}>
                <td className={td}><Link href={`/setup/forms/${f.id}`} className={linkCls}>{f.name}</Link></td>
                <td className={td}>{f.programme_ids.length ? programmes.filter((p) => f.programme_ids.includes(p.id)).map((p) => p.code).join(", ") : "All open"}</td>
                <td className={`${td} text-[12.5px]`}>{f.opens_on || f.closes_on ? `${fmtDate(f.opens_on) || "now"} to ${fmtDate(f.closes_on) || "no end"}` : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{f.fields.length}</td>
                <td className={td}>{f.is_open ? "Open" : "Closed"}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No application form yet. Create one below.</Empty>}
      </Section>
      <Section title="New form"><FormEditor programmes={programmes} /></Section>
    </div>
  );
}
