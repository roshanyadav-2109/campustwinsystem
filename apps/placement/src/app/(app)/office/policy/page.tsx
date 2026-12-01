import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { summary, type Rules } from "@/lib/policy";
import { Section, Empty, Table, td, Status, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { RuleFields } from "./rule-fields";
import { savePolicy, copyPolicy, activatePolicy, archivePolicy } from "./actions";

export const metadata = { title: "Placement policy" };
export const dynamic = "force-dynamic";

type Pol = { id: number; academic_year: number; name: string; rules: Rules; status: string; active_from: string | null };
const ayLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;

export default async function PolicyPage({ searchParams }: { searchParams: Promise<{ id?: string; new?: string }> }) {
  const sp = await searchParams;
  const { db, org, isHead, readOnly } = await requireOffice();
  const { data } = await loose(db).from("policy").select("id, academic_year, name, rules, status, active_from")
    .eq("org_id", org.id).order("academic_year", { ascending: false }).order("id", { ascending: false }).limit(100);
  const list = (data ?? []) as Pol[];
  const today = todayIST();
  const active = list.filter((p) => p.status === "active" && (p.active_from ?? "") <= today).sort((a, b) => (b.active_from ?? "").localeCompare(a.active_from ?? ""))[0];
  const editing = sp.new ? null : list.find((p) => String(p.id) === sp.id) ?? null;
  const canEdit = isHead && !readOnly;
  const showEditor = canEdit && (!!sp.new || editing?.status === "draft");
  const thisYear = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 6 ? 1 : 0);

  return (
    <div className="space-y-4">
      <Section title={active ? `Active: ${active.name}` : "No active policy"}
        desc={active ? `Academic year ${ayLabel(active.academic_year)}, in force from ${fmtDate(active.active_from)}` : "Until a policy is active these defaults apply."}>
        <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-cx-text-2">{summary(active?.rules).map((l) => <li key={l}>{l}</li>)}</ul>
      </Section>

      {showEditor && (
        <Section title={editing ? `Edit draft: ${editing.name}` : "New policy"} desc="A draft changes nothing until you activate it. Try it on the Test and simulate tab first.">
          <ActionForm action={savePolicy} className="space-y-5">
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <div className="grid gap-3 md:grid-cols-3">
              <div className="md:col-span-2"><label className={labelCls} htmlFor="pn">Name</label><input id="pn" name="name" required maxLength={150} defaultValue={editing?.name ?? `Placement policy ${ayLabel(thisYear)}`} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="py">Academic year starting (June)</label><input id="py" name="year" inputMode="numeric" required defaultValue={editing?.academic_year ?? thisYear} className={inputCls} /></div>
            </div>
            <RuleFields rules={editing?.rules ?? active?.rules} />
            <div className="flex gap-2"><Submit className={btnPrimary}>Save draft</Submit><Link className={btnGhost} href="/office/policy">Close</Link></div>
          </ActionForm>
        </Section>
      )}

      <Section title="Versions" flush
        desc="Activating a draft archives the version it replaces for that year. Offers keep the rule that applied when they were made and accepted."
        right={canEdit && !sp.new ? <Link className={btnGhost} href="/office/policy?new=1">New policy</Link> : undefined}>
        {list.length ? (
          <Table head={[{ label: "Name" }, { label: "Year" }, { label: "State" }, { label: "In force from" }, { label: "Actions" }]}>
            {list.map((p) => (
              <tr key={p.id}>
                <td className={td}>{canEdit && p.status === "draft" ? <Link className={linkCls} href={`/office/policy?id=${p.id}`}>{p.name}</Link> : p.name}</td>
                <td className={td}>{ayLabel(p.academic_year)}</td>
                <td className={td}><Status tone={p.status === "active" ? "ok" : p.status === "draft" ? "warn" : "off"}>{p.status === "active" ? "Active" : p.status === "draft" ? "Draft" : "Archived"}</Status></td>
                <td className={td}>{fmtDate(p.active_from)}</td>
                <td className={td}>
                  {canEdit && (
                    <span className="flex flex-wrap items-center gap-3">
                      {p.status === "draft" && (
                        <ActionForm action={activatePolicy} className="flex items-center gap-1.5">
                          <input type="hidden" name="id" value={p.id} />
                          <label className="sr-only" htmlFor={`af${p.id}`}>In force from</label>
                          <input id={`af${p.id}`} name="from" type="date" defaultValue={today} className="rounded-md border border-cx-line-strong bg-cx-card px-2 py-1 text-[12.5px]" />
                          <Submit className={btnGhost}>Activate</Submit>
                        </ActionForm>
                      )}
                      <ActionForm action={copyPolicy}><input type="hidden" name="id" value={p.id} /><Submit className={btnQuiet}>Copy to a draft</Submit></ActionForm>
                      {p.status !== "archived" && <ActionForm action={archivePolicy}><input type="hidden" name="id" value={p.id} /><Submit className={btnQuiet}>{p.status === "draft" ? "Delete" : "Archive"}</Submit></ActionForm>}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>{canEdit ? "No policy yet. Start one with New policy; the defaults apply until you activate one." : "The placement office has not set a policy yet; the defaults apply."}</Empty>}
      </Section>
      <p className="text-[12.5px] text-cx-muted">The policy never looks at gender or any personal detail: only offers, CTC and the student&apos;s placement status. A TPO head can let one student through with a recorded reason (Exceptions).</p>
    </div>
  );
}
