import { sessionOf } from "@/lib/session";
import { YearPicker } from "@/components/year-picker";
import { PhoneForms } from "@/phone/setup/forms";
import { onPhone } from "@/phone/on-phone";
import Link from "next/link";
import { headers } from "next/headers";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, inputCls, linkCls, btnPrimary } from "@/components/ui";
import { Panel } from "@/components/panel";
import { FormEditor, type FormRow } from "./form-editor";

export const metadata = { title: "Application forms" };
export const dynamic = "force-dynamic";

// Application forms of the current cycle and the applicant portal's address.
export default async function Forms() {
  const ctx = await requireHead();
  const db = loose(ctx.db);
  const [{ data }, programmes, h] = await Promise.all([
    db.from("form").select("id, name, programme_ids, instructions, fields, documents, fee, opens_on, closes_on, is_open").eq("org_id", ctx.org.id).eq("cycle_id", (await sessionOf(ctx))?.id ?? -1).order("id", { ascending: false }),
    programmesOf(ctx), headers(),
  ]);
  const forms = (data ?? []) as FormRow[];
  const portal = ctx.publicCode ? `https://${h.get("host") ?? ""}/apply/${ctx.publicCode}` : null;
  const phone = await onPhone();
  const codes = (f: FormRow) => (f.programme_ids.length ? programmes.filter((p) => f.programme_ids.includes(p.id)).map((p) => p.code).join(", ") : "All open programmes");
  return (
    <div>
      <PageHeader title="Application forms"><YearPicker />
        <Panel button="New form" title="New form" wide className={btnPrimary}><FormEditor programmes={programmes} /></Panel>
      </PageHeader>
      {phone && forms.length ? <div className="mb-4"><PhoneForms rows={forms.map((f) => ({ id: f.id, name: f.name, programmes: codes(f), open: f.is_open }))} /></div> : (
      <Section className="mb-4 pt-4" flush>
        {forms.length ? (
          <Table head={[{ label: "Form" }, { label: "Dates", hide: true }, { label: "Questions", right: true, hide: true }, { label: "Portal", right: true }]}>
            {forms.map((f) => (
              <tr key={f.id}>
                <td className={td}><Link href={`/setup/forms/${f.id}`} className={linkCls}>{f.name}</Link><span className="block text-[12.5px] text-cx-muted">{codes(f)}</span></td>
                <td className={tdHide}>{f.opens_on || f.closes_on ? `${fmtDate(f.opens_on) || "now"} to ${fmtDate(f.closes_on) || "no end"}` : ""}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{f.fields.length}</td>
                <td className={`${td} text-right`}><Chip tone={f.is_open ? "ok" : "off"}>{f.is_open ? "Open" : "Closed"}</Chip></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No application form yet</Empty>}
      </Section>
      )}
      {portal && (
        <Section title="Applicant portal" right={<a href={portal} target="_blank" rel="noreferrer" className={linkCls}>Open</a>}>
          <input readOnly aria-label="Applicant portal address" value={portal} className={`${inputCls}`} />
          <p className="mt-2 text-[12.5px] text-cx-muted">Sign-in codes go by email, so connect your email first.</p>
        </Section>
      )}
    </div>
  );
}
