import { Who } from "@/components/who";
import Link from "next/link";
import { scholarCtx, loadPortals, CATEGORY, type PortalWindow } from "@/lib/scholarships";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, inputCls, labelCls, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { savePortal } from "../actions";

export const metadata = { title: "Scholarship portal dates" };
const left = (w: PortalWindow) => (w.daysLeft < 0 ? "Closed" : w.daysLeft === 0 ? "Last day" : `${w.daysLeft} day${w.daysLeft === 1 ? "" : "s"} left`);
const leftTone = (w: PortalWindow) => (!w.active || w.daysLeft < 0 ? "off" : w.daysLeft <= 7 ? "bad" : "warn") as "off" | "bad" | "warn";
const verifyLeft = (w: PortalWindow) => {
  if (!w.verifyBy) return "";
  // days left to apply (worked out in IST by the database) plus the gap between the two dates
  const d = w.daysLeft + Math.round((Date.parse(w.verifyBy + "T00:00:00Z") - Date.parse(w.applyBy + "T00:00:00Z")) / 86400000);
  return d < 0 ? "past" : d === 0 ? "today" : `in ${d} day${d === 1 ? "" : "s"}`;
};

// Government portal windows (0983): NSP and state portal dates, who is eligible, who has not applied, and the applications the
// institute still has to verify. Eligible students get nudges in CampusTwin before the last date and give their application id there.
export default async function Portals({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await scholarCtx("all");
  const sp = await searchParams;
  const wid = /^\d{1,15}$/.test(sp.w ?? "") ? Number(sp.w) : null;
  const desk = await loadPortals(ctx, wid);
  const cur = desk.windows.find((w) => w.id === wid) ?? null;
  const edit = desk.windows.find((w) => String(w.id) === sp.edit);
  return (
    <div>
      <PageHeader title="Last dates" sub="NSP and state portal windows: eligible students who have not applied, and applications to verify before the institute's date" />
      <Section title="Windows" flush>
        {desk.windows.length ? (
          <Table head={[{ label: "Scheme" }, { label: "Apply by" }, { label: "Verify by" }, { label: "For" }, { label: "Eligible", right: true }, { label: "Applied", right: true }, { label: "To verify", right: true }, { label: "Not applied", right: true }, { label: "" }]}>
            {desk.windows.map((w) => (
              <tr key={w.id} className="align-top">
                <td className={td}><Link href={`/scholarships/portals?w=${w.id}`} className={linkCls}>{w.schemeName}</Link><span className="block text-[12px] text-cx-faint">{[w.portal, w.fy, w.active ? null : "Hidden"].filter(Boolean).join(", ")}</span></td>
                <td className={td}>{fmtDate(w.applyBy)}<span className="block"><Status tone={leftTone(w)}>{left(w)}</Status></span></td>
                <td className={td}>{w.verifyBy ? <>{fmtDate(w.verifyBy)}<span className="block text-[12px] text-cx-faint">{verifyLeft(w)}</span></> : ""}</td>
                <td className={td}>{w.categories.length ? w.categories.map((c) => CATEGORY[c] ?? c).join(", ") : "All students"}</td>
                <td className={`${td} text-right tabular-nums`}>{w.eligible}</td>
                <td className={`${td} text-right tabular-nums`}>{w.applied}</td>
                <td className={`${td} text-right tabular-nums`}>{w.toVerify}</td>
                <td className={`${td} text-right tabular-nums`}>{w.notApplied}</td>
                <td className={td}>{ctx.caps.setup && <Link href={`/scholarships/portals?edit=${w.id}`} className={linkCls}>Edit</Link>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No portal window yet. Add the NSP or state portal dates below.</Empty>}
      </Section>

      {cur && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Section title={`To verify: ${cur.schemeName}`} desc={cur.verifyBy ? `The institute verifies by ${fmtDate(cur.verifyBy)}. Mark each verified under Government.` : "Mark each verified under Government."} flush>
            {desk.toVerify.length ? (
              <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Application id" }, { label: "Given" }]}>
                {desk.toVerify.map((g) => (
                  <tr key={g.id}><td className={td}><Who id={g.admissionNo} name={g.name} href={`/scholarships/government?edit=${g.id}`} /></td><td className={tdHide}>{g.admissionNo}</td>
                    <td className={td}>{g.portalAppId}</td><td className={td}>{g.byFamily ? "By the student" : "By the office"}, {fmtDate(g.since.slice(0, 10))}</td></tr>
                ))}
              </Table>
            ) : <Empty>Nothing to verify.</Empty>}
          </Section>
          <Section title="Can get it, not applied" desc="They are reminded in CampusTwin 14, 7, 3 and 1 days before the last date, and on the day." flush>
            {desk.notApplied.length ? (
              <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Phone" }]}>
                {desk.notApplied.map((x) => <tr key={x.studentId}><td className={td}><Who id={x.admissionNo} name={x.name} /></td><td className={tdHide}>{x.admissionNo}</td><td className={td}>{x.phone ?? ""}</td></tr>)}
              </Table>
            ) : <Empty>Everyone eligible has applied.</Empty>}
          </Section>
        </div>
      )}

      {ctx.caps.setup && (
        <div className="mt-4">
          <Section title={edit ? `Edit ${edit.schemeName}` : "Add a portal window"} desc="Students of a linked CampusTwin campus who are eligible see it under Scholarships and give their application id there. Renewal rules (optional) warn holders early.">
            <ActionForm key={edit?.id ?? "new"} action={savePortal} reset={!edit} className="grid gap-3 sm:grid-cols-3">
              {edit && <input type="hidden" name="id" value={edit.id} />}
              <div><label className={labelCls} htmlFor="p-portal">Portal</label>
                <select required id="p-portal" name="portal" defaultValue={edit?.portal ?? "NSP"} className={inputCls}><option value="NSP">NSP (National Scholarship Portal)</option><option value="State portal">State portal</option><option value="Other">Other</option></select></div>
              <div><label className={labelCls} htmlFor="p-name">Scheme on the portal</label><input id="p-name" name="scheme_name" required defaultValue={edit?.schemeName ?? ""} placeholder="Post Matric Scholarship for SC" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="p-fy">Year</label><input id="p-fy" name="fy" defaultValue={edit?.fy ?? ""} placeholder="2026-27" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="p-open">Opens on</label><input id="p-open" type="date" name="opens_on" defaultValue={edit?.opensOn ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="p-by">Last date to apply</label><input id="p-by" type="date" name="apply_by" required defaultValue={edit?.applyBy ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="p-ver">Institute verifies by</label><input id="p-ver" type="date" name="verify_by" defaultValue={edit?.verifyBy ?? ""} className={inputCls} /></div>
              <fieldset className="sm:col-span-3">
                <legend className={labelCls}>For students of (none ticked: all students)</legend>
                <div className="flex flex-wrap gap-3 text-[13px]">{Object.entries(CATEGORY).map(([k, v]) => (
                  <label key={k} className="flex items-center gap-1"><input type="checkbox" name="categories" value={k} defaultChecked={edit?.categories.includes(k)} /> {v}</label>
                ))}</div>
              </fieldset>
              <div><label className={labelCls} htmlFor="p-a">Renewal needs attendance %</label><input id="p-a" name="min_attendance" inputMode="decimal" defaultValue={edit?.minAttendance ?? ""} placeholder="75" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="p-b">Backlogs at most</label><input id="p-b" name="max_backlogs" inputMode="numeric" defaultValue={edit?.maxBacklogs ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="p-g">CGPA at least</label><input id="p-g" name="min_cgpa" inputMode="decimal" defaultValue={edit?.minCgpa ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="p-link">Portal link</label><input id="p-link" name="link" defaultValue={edit?.link ?? ""} placeholder="https://scholarships.gov.in" className={inputCls} /></div>
              <div className="sm:col-span-2"><label className={labelCls} htmlFor="p-note">Note for students</label><input id="p-note" name="note" maxLength={500} defaultValue={edit?.note ?? ""} placeholder="Bring the printout and income certificate to the scholarship desk" className={inputCls} /></div>
              {edit && <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="active" defaultChecked={edit.active} /> Shown to students</label>}
              <div className="flex gap-2 sm:col-span-3"><Submit className={btnPrimary} pending="Saving">{edit ? "Save" : "Add window"}</Submit>{edit && <Link href="/scholarships/portals" className={btnGhost}>Cancel</Link>}</div>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
