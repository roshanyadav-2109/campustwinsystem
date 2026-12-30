import { Who } from "@/components/who";
import { scholarCtx, loadDesk, APP_STATUS, type Application, type CheckItem, type Scheme } from "@/lib/scholarships";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { checkAgain, decideApplication, saveRules, startRenewals } from "../actions";

export const metadata = { title: "Scholarship renewals" };
const RENEW: Record<string, string> = { none: "Not renewed", year: "Every year", semester: "Every semester" };
const rulesText = (s: Scheme) => [s.minAttendance != null ? `attendance ${s.minAttendance}%` : null, s.maxBacklogs != null ? (s.maxBacklogs === 0 ? "no backlog" : `at most ${s.maxBacklogs} backlogs`) : null,
  s.minCgpa != null ? `CGPA ${s.minCgpa}` : null].filter(Boolean).join(", ") || "No rules";
const tone = (s: string) => (s === "approved" ? "ok" : s === "rejected" ? "bad" : s === "withdrawn" ? "off" : "warn") as "ok" | "bad" | "off" | "warn";
const itemTone = (c: CheckItem) => (c.ok === true ? "ok" : c.ok === false ? "bad" : "off") as "ok" | "bad" | "off";

function Checklist({ list }: { list: CheckItem[] | null }) {
  if (!list || !list.length) return <span className="text-[12px] text-cx-faint">No rules set</span>;
  return (
    <ul className="flex flex-col gap-1">
      {list.map((c) => <li key={c.key}><Status tone={itemTone(c)}>{c.label}: {c.value}</Status></li>)}
    </ul>
  );
}

function Decide({ a, last }: { a: Application; last: number | null }) {
  return (
    <div className="flex flex-col gap-2">
      <ActionForm action={decideApplication} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="id" value={a.id} /><input type="hidden" name="status" value="approved" />
        <input name="amount" inputMode="decimal" defaultValue={last ?? (a.schemeAmountKind === "percent" ? undefined : a.schemeAmount)} aria-label={`Amount renewed for ${a.name}`} required placeholder="Amount" className={`${inputCls} w-28`} />
        <label className="flex items-center gap-1 text-[12.5px] text-cx-text-2"><input type="checkbox" name="docs_ok" defaultChecked={a.docsVerified} /> Documents seen</label>
        <Submit className={btnPrimary} pending="Saving">Renew</Submit>
      </ActionForm>
      <ActionForm action={decideApplication} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="id" value={a.id} /><input type="hidden" name="status" value="rejected" />
        <input name="reason" aria-label={`Why ${a.name} is not renewed`} required minLength={3} placeholder="Reason, for example attendance 68%" className={`${inputCls} w-60`} />
        <Submit className={btnGhost} pending="Saving">Not renewed</Submit>
      </ActionForm>
    </div>
  );
}

// Renewals (0983): rules per scheme, carrying last period's awards into the next as renewal applications with a checklist worked
// out from CampusTwin (attendance, backlogs, CGPA) and the documents, and the decision.
export default async function Renewals() {
  const ctx = await scholarCtx("all");
  const desk = await loadDesk(ctx);
  const isHead = ctx.isHeadOrOwner && ctx.caps.approve;
  const byId = new Map(desk.applications.map((a) => [a.id, a]));
  const renewals = desk.applications.filter((a) => a.renewalOf != null);
  const waiting = renewals.filter((a) => a.status === "submitted" || a.status === "shortlisted");
  const done = renewals.filter((a) => !(a.status === "submitted" || a.status === "shortlisted"));
  const withAwards = desk.schemes.filter((s) => s.approved > 0);
  const targets = desk.schemes.filter((s) => s.status !== "closed");
  const waitingSchemes = [...new Set(waiting.map((a) => a.schemeId))];
  return (
    <div>
      <PageHeader title="Renew for next year" sub="Last year's awards carried into the next, checked against each scheme's rules" />
      <Section title="Rules" flush>
        {desk.schemes.length ? (
          <Table head={[{ label: "Scheme" }, { label: "Renewed" }, { label: "Rules" }, { label: "" }]}>
            {desk.schemes.map((s) => (
              <tr key={s.id} className="align-top">
                <td className={td}><span className="font-medium text-cx-text">{s.name}</span>{s.fy && <span className="block text-[12px] text-cx-faint">{s.fy}</span>}</td>
                <td className={td}>{RENEW[s.renewal]}</td>
                <td className={td}>{rulesText(s)}</td>
                <td className={td}>
                  {isHead && (
                    <ActionForm action={saveRules} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={s.id} />
                      <div><label className={labelCls} htmlFor={`r-a-${s.id}`}>Attendance %</label><input id={`r-a-${s.id}`} name="min_attendance" inputMode="decimal" defaultValue={s.minAttendance ?? ""} placeholder="75" className={`${inputCls} w-20`} /></div>
                      <div><label className={labelCls} htmlFor={`r-b-${s.id}`}>Backlogs at most</label><input id={`r-b-${s.id}`} name="max_backlogs" inputMode="numeric" defaultValue={s.maxBacklogs ?? ""} placeholder="0" className={`${inputCls} w-20`} /></div>
                      <div><label className={labelCls} htmlFor={`r-g-${s.id}`}>CGPA at least</label><input id={`r-g-${s.id}`} name="min_cgpa" inputMode="decimal" defaultValue={s.minCgpa ?? ""} placeholder="7" className={`${inputCls} w-20`} /></div>
                      <div><label className={labelCls} htmlFor={`r-r-${s.id}`}>Renewed</label>
                        <select id={`r-r-${s.id}`} name="renewal" required defaultValue={s.renewal} className={`${inputCls} w-36`}>{Object.entries(RENEW).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                      <Submit className={btnGhost} pending="Saving">Save</Submit>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No scholarship scheme yet.</Empty>}
      </Section>

      {ctx.caps.setup || isHead ? (
        <div className="mt-4">
          <Section title="Start renewals" desc="Each student approved in the scheme gets a renewal application, with the checklist worked out now. Students who left, or who already have one there, are skipped. Blank year and a scheme chosen: into that scheme. Only the Finance Head makes next year's copy.">
            {withAwards.length ? (
              <ActionForm action={startRenewals} className="grid gap-3 sm:grid-cols-4">
                <div><label className={labelCls} htmlFor="rn-from">Renew the awards of</label><select id="rn-from" name="from" required className={inputCls}><option value="">Choose</option>{withAwards.map((s) => <option key={s.id} value={s.id}>{s.name}{s.fy ? ` ${s.fy}` : ""} ({s.approved})</option>)}</select></div>
                <div><label className={labelCls} htmlFor="rn-fy">Into a copy for the year</label><input id="rn-fy" name="fy" placeholder="2027-28" className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="rn-to">Or into the scheme</label><select id="rn-to" name="to" className={inputCls}><option value="">None (make the copy)</option>{targets.map((s) => <option key={s.id} value={s.id}>{s.name}{s.fy ? ` ${s.fy}` : ""}</option>)}</select></div>
                <div className="flex items-end"><Submit className={btnPrimary} pending="Starting">Start renewals</Submit></div>
              </ActionForm>
            ) : <Empty>No approved award to renew yet.</Empty>}
          </Section>
        </div>
      ) : null}

      <div className="mt-4">
        <Section title="Waiting for a decision" flush right={waitingSchemes.length > 0 && (ctx.caps.setup || ctx.caps.approve) ? (
          <div className="flex gap-3">{waitingSchemes.map((id) => (
            <ActionForm key={id} action={checkAgain}><input type="hidden" name="scheme_id" value={id} /><Submit className={btnQuiet} pending="Checking">Check {desk.schemes.find((s) => s.id === id)?.name} again</Submit></ActionForm>
          ))}</div>) : undefined}>
          {waiting.length ? (
            <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Scheme" }, { label: "Last award", right: true }, { label: "Checklist" }, { label: "" }]}>
              {waiting.map((a) => {
                const last = a.renewalOf != null ? byId.get(a.renewalOf)?.awarded ?? null : null;
                return (
                  <tr key={a.id} className="align-top">
                    <td className={td}><Who id={a.payerId ?? a.admissionNo} name={a.name} small={a.classKey} /></td><td className={tdHide}>{a.admissionNo}</td>
                    <td className={td}>{a.schemeName}</td>
                    <td className={`${td} text-right tabular-nums`}>{last != null ? amt(last) : ""}</td>
                    <td className={td}><Checklist list={a.checklist} />{a.checkedAt && <span className="mt-1 block text-[12px] text-cx-faint">Checked {fmtDate(a.checkedAt.slice(0, 10))}</span>}</td>
                    <td className={td}>{ctx.caps.approve ? <Decide a={a} last={last} /> : null}</td>
                  </tr>
                );
              })}
            </Table>
          ) : <Empty>No renewal waiting.</Empty>}
        </Section>
      </div>

      {done.length > 0 && (
        <div className="mt-4">
          <Section title="Decided" flush>
            <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Scheme" }, { label: "Status" }, { label: "Awarded", right: true }]}>
              {done.map((a) => (
                <tr key={a.id}>
                  <td className={td}><Who id={a.payerId ?? a.admissionNo} name={a.name} /></td><td className={tdHide}>{a.admissionNo}</td>
                  <td className={td}>{a.schemeName}</td>
                  <td className={td}><Status tone={tone(a.status)}>{APP_STATUS[a.status]}</Status>{a.reason && <span className="block max-w-[16rem] text-[12px] text-cx-faint">{a.reason}</span>}</td>
                  <td className={`${td} text-right tabular-nums`}>{a.awarded != null ? amt(a.awarded) : ""}</td>
                </tr>
              ))}
            </Table>
          </Section>
        </div>
      )}
    </div>
  );
}
