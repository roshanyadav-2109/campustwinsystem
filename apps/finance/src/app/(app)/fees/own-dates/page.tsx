import { Who } from "@/components/who";
import Link from "next/link";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { fmtDate, inr } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, tdHide, btnGhost, inputCls, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { PartsForm } from "./parts-form";
import { endOwnDates } from "./actions";

export const metadata = { title: "Changed due dates" };

type Due = { source: string; ref: number; name: string; admission_no: string; title: string; due_date: string; open: number; scheduled: boolean };
type Plan = { id: number; name: string; admission_no: string; title: string; owed: number; left: number; reason: string; approved_by: string; parts: { date: string; amount: number; paid: number }[] };

export default async function OwnDates({ searchParams }: { searchParams: Promise<{ q?: string; pick?: string }> }) {
  const ctx = await feeCtx("read");
  const may = (ctx.caps.setup || ctx.caps.approve) && !ctx.readOnly;
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 80);
  const [{ data: found }, { data: list }] = await Promise.all([
    may && q.length >= 2 ? loose(ctx.db).rpc("own_inst_search", { p_org: ctx.org.id, p_q: q }) : Promise.resolve({ data: null }),
    loose(ctx.db).rpc("own_inst_list", { p_org: ctx.org.id }),
  ]);
  const dues = (found ?? []) as Due[];
  const plans = (list ?? []) as Plan[];
  const picked = dues.find((d) => `${d.source}:${d.ref}` === sp.pick);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  return (
    <>
      <PageHeader title="Changed due dates" />
      <div className="space-y-4">
        {may && (
          <form className="flex flex-wrap items-center gap-2" action="/fees/own-dates">
            <input type="search" name="q" defaultValue={q} aria-label="Student name or admission number" placeholder="Student name or admission number" className={`${inputCls} sm:w-80!`} />
            <button type="submit" className={btnGhost}>Find</button>
          </form>
        )}
        {picked ? (
          <Section title={<Who id={picked.admission_no} name={picked.name} small={picked.title} size={40} />}>
            <b className="mb-3 block text-[23px] font-bold leading-8 tracking-[-0.02em] tabular-nums">{inr(picked.open)}<span className="ml-1.5 text-[13px] font-normal tracking-normal text-cx-text-2">owed</span></b>
            <PartsForm key={`${picked.source}:${picked.ref}`} source={picked.source} refId={picked.ref} owed={picked.open} today={today} />
          </Section>
        ) : q.length >= 2 && may && (
          <Section flush>
            {dues.length ? (
              <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Due" }, { label: "Due by" }, { label: "Owed" }, { label: "" }]}>
                {dues.map((d) => (
                  <tr key={`${d.source}:${d.ref}`}>
                    <td className={td}><Who id={d.admission_no} name={d.name} /></td><td className={tdHide}>{d.admission_no}</td>
                    <td className={td}>{d.title}</td>
                    <td className={td}>{fmtDate(d.due_date)}</td>
                    <td className={`${td} tabular-nums`}>{inr(d.open)}</td>
                    <td className={td}><Link href={`/fees/own-dates?q=${encodeURIComponent(q)}&pick=${d.source}:${d.ref}`} className={linkCls}>{d.scheduled ? "Change dates" : "Set dates"}</Link></td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>No open due found.</Empty>}
          </Section>
        )}
        {plans.length ? (
          <Section title="In use" flush>
            <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Due" }, { label: "Dates" }, { label: "Reason" }, { label: "Approved by" }, { label: "" }]}>
              {plans.map((p) => (
                <tr key={p.id}>
                  <td className={td}><Who id={p.admission_no} name={p.name} /></td><td className={tdHide}>{p.admission_no}</td>
                  <td className={td}>{p.title}<span className="block text-[12.5px] text-cx-muted">{inr(p.left)} left of {inr(p.owed)}</span></td>
                  <td className={td}>{p.parts.map((x) => <span key={x.date} className="block tabular-nums">{fmtDate(x.date)} {inr(x.amount)}{x.paid >= x.amount ? " paid" : x.paid > 0 ? `, ${inr(x.paid)} paid` : ""}</span>)}</td>
                  <td className={td}>{p.reason}</td>
                  <td className={td}>{p.approved_by}</td>
                  <td className={td}>{may && (
                    <ActionForm action={endOwnDates} className="flex items-center gap-2">
                      <input type="hidden" name="id" value={p.id} />
                      <input name="reason" required maxLength={300} aria-label="Reason for ending" placeholder="Reason" className={`${inputCls} w-36!`} />
                      <Submit className={btnGhost} pending="Ending">End</Submit>
                    </ActionForm>
                  )}</td>
                </tr>
              ))}
            </Table>
          </Section>
        ) : <Empty>No due date has been changed.</Empty>}
      </div>
    </>
  );
}
