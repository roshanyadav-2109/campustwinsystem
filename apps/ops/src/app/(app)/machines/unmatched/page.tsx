import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtTime } from "@/lib/format";
import { SectionTabs } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { MACHINE_TABS } from "@/lib/machines";
import { mapCode, importCodes, unmapCode } from "../actions";

export const metadata = { title: "Unmatched punches" };
export const dynamic = "force-dynamic";

type Unmatched = { code: string; device_id: number | null; device: string; punches: number; first_at: string; last_at: string };
type Code = { code: string; student_id: number; student: string; admission_no: string | null; created_at: string };

// Machine codes no student could be found for (never guessed), and the office's list of codes linked to students.
export default async function Unmatched({ searchParams }: { searchParams: Promise<{ dev?: string; q?: string }> }) {
  const ctx = await getOpsCtx();
  if (!ctx.admin) redirect("/home");
  const sp = await searchParams;
  const dev = /^\d+$/.test(sp.dev ?? "") ? Number(sp.dev) : null;
  const ldb = loose(ctx.db);
  const [{ data: un }, { data: cd }] = await Promise.all([
    ldb.rpc("ops_machine_unmatched"),
    ldb.rpc("ops_machine_codes", { p_search: sp.q ?? null }),
  ]);
  const rows = ((un ?? []) as Unmatched[]).filter((u) => !dev || u.device_id === dev);
  const codes = ((cd ?? []) as Code[]);
  const id = ctx.school.higherEd ? "admission or registration number" : "admission number";
  return (
    <div className="max-w-[1080px]">
      <PageHeader title="Unmatched punches" sub={`A machine sent a user ID that is not a student's ${id} here and not in the code list. Link it and its punches of the last 7 days count.`} />
      <SectionTabs items={MACHINE_TABS} at="/machines/unmatched" qs="" />

      <Section flush title={`${rows.length} code${rows.length === 1 ? "" : "s"} waiting`}>
        {rows.length ? (
          <Table head={[{ label: "Machine code" }, { label: "Machine" }, { label: "Punches", right: true }, { label: "Last punch" }, { label: "Link to student" }]}>
            {rows.map((u) => (
              <tr key={`${u.code}-${u.device_id}`}>
                <td className={td}><code>{u.code}</code></td>
                <td className={td}>{u.device}</td>
                <td className={`${td} text-right`}>{u.punches}</td>
                <td className={td}>{fmtTime(u.last_at)}</td>
                <td className={td}>
                  <ActionForm action={mapCode} className="flex items-center gap-2">
                    <input type="hidden" name="code" value={u.code} />
                    <input name="admission" required maxLength={40} aria-label={`Student's ${id}`} placeholder={ctx.school.higherEd ? "Admission or reg. no." : "Admission no."} className={`${inputBase} w-40`} />
                    <Submit className={btnGhost} pending="Linking">Link</Submit>
                  </ActionForm>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing waiting. Every punch found its student.</Empty>}
      </Section>

      <Section title="Link many codes at once" desc={`A CSV file or pasted lines: machine code, ${id}. For example: 1001, ADM2026-014. A header line is skipped.`}>
        <ActionForm action={importCodes} reset className="grid gap-3 px-5 pb-4">
          <div><label className={labelCls} htmlFor="c-file">CSV file</label><input id="c-file" type="file" name="file" accept=".csv,.txt,text/csv,text/plain" className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="c-text">Or paste lines</label><textarea id="c-text" name="text" rows={4} className={inputCls} placeholder={"1001, ADM2026-014\n1002, ADM2026-015"} /></div>
          <div><Submit className={btnPrimary} pending="Linking">Link codes</Submit></div>
        </ActionForm>
      </Section>

      <Section flush title="Linked codes" desc="Codes the office linked by hand. Students enrolled on the machine with their own number need no line here.">
        <form action="/machines/unmatched" className="flex flex-wrap items-center gap-2 px-5 pb-3">
          <input name="q" defaultValue={sp.q ?? ""} aria-label="Find a code or student" placeholder="Code, name or admission no." className={`${inputBase} w-64`} />
          <button className={btnGhost}>Find</button>
        </form>
        {codes.length ? (
          <Table head={[{ label: "Machine code" }, { label: "Student" }, { label: "Linked" }, { label: "" }]}>
            {codes.map((c) => (
              <tr key={c.code}>
                <td className={td}><code>{c.code}</code></td>
                <td className={td}>{c.student}{c.admission_no ? <span className="ml-1 text-[12.5px] text-cx-muted">{c.admission_no}</span> : null}</td>
                <td className={td}>{fmtTime(c.created_at)}</td>
                <td className={`${td} text-right`}><ActionForm action={unmapCode}><input type="hidden" name="code" value={c.code} /><Submit className={btnQuiet} pending="Unlinking">Unlink</Submit></ActionForm></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No codes linked by hand.</Empty>}
      </Section>
    </div>
  );
}
