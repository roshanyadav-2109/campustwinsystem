import { Who } from "@/components/who";
import Link from "next/link";
import { scholarCtx, loadDesk, GOVT_STATUS } from "@/lib/scholarships";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, inputCls, labelCls, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { RequireWhen } from "@/components/remember";
import { saveGovt } from "../actions";

export const metadata = { title: "Government scholarships" };
const tone = (s: string) => (s === "credited" ? "ok" : s === "rejected" ? "bad" : "warn") as "ok" | "bad" | "warn";

export default async function Government({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await scholarCtx("all");
  const [desk, sp] = await Promise.all([loadDesk(ctx), searchParams]);
  const edit = desk.govt.find((g) => String(g.id) === sp.edit);
  return (
    <div>
      <PageHeader title="Government scholarships" sub="The portal application id (NSP or a state portal) and where it stands, with the history. Students of a linked CampusTwin campus see it there." />
      <Section title="Records" flush>
        {desk.govt.length ? (
          <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Portal" }, { label: "Application id" }, { label: "Year" }, { label: "Status" }, { label: "Approved", right: true }, { label: "Credited" }, { label: "" }]}>
            {desk.govt.map((g) => (
              <tr key={g.id} className="align-top">
                <td className={td}><Who id={g.payerId ?? g.admissionNo} name={g.name} /></td><td className={tdHide}>{g.admissionNo}</td>
                <td className={td}>{g.portal}{g.schemeName && <span className="block text-[12px] text-cx-faint">{g.schemeName}</span>}</td>
                <td className={td}>{g.portalAppId}</td><td className={td}>{g.fy}</td>
                <td className={td}><Status tone={tone(g.status)}>{GOVT_STATUS[g.status]}</Status>{g.note && <span className="block max-w-[14rem] text-[12px] text-cx-faint">{g.note}</span>}
                  <span className="block text-[12px] text-cx-faint">{g.trail.map((t) => `${GOVT_STATUS[t.status] ?? t.status} ${fmtDate(t.on.slice(0, 10))}`).join(" > ")}</span></td>
                <td className={`${td} text-right tabular-nums`}>{g.sanctioned != null ? amt(g.sanctioned) : ""}</td>
                <td className={td}>{g.creditedOn ? fmtDate(g.creditedOn) : ""}</td>
                <td className={td}>{ctx.caps.setup && <Link href={`/scholarships/government?edit=${g.id}`} className={linkCls}>Update</Link>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No government scholarship recorded yet.</Empty>}
      </Section>
      {ctx.caps.setup && (
        <div className="mt-4">
          <Section title={edit ? `Update ${edit.name}` : "Add a record"}>
            <ActionForm key={edit?.id ?? "new"} action={saveGovt} reset={!edit} className="grid gap-3 sm:grid-cols-3">
              {edit ? <input type="hidden" name="id" value={edit.id} /> : <div><label className={labelCls} htmlFor="g-who">Student&apos;s admission number</label><input id="g-who" name="who" className={inputCls} required /></div>}
              <div><label className={labelCls} htmlFor="g-portal">Portal</label>
                <select required id="g-portal" name="portal" defaultValue={edit?.portal ?? "NSP"} className={inputCls}><option value="NSP">NSP (National Scholarship Portal)</option><option value="State portal">State portal</option><option value="Other">Other</option></select></div>
              <div><label className={labelCls} htmlFor="g-name">Scheme on the portal</label><input id="g-name" name="scheme_name" defaultValue={edit?.schemeName ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="g-id">Portal application id</label><input id="g-id" name="portal_app_id" defaultValue={edit?.portalAppId ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="g-fy">Year</label><input id="g-fy" name="fy" defaultValue={edit?.fy ?? ""} placeholder="2026-27" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="g-st">Status</label>
                <select required id="g-st" name="status" defaultValue={edit?.status ?? "applied"} className={inputCls}>{Object.entries(GOVT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <RequireWhen field="status" values={["sanctioned", "credited"]}><label className={labelCls} htmlFor="g-sanc">Amount sanctioned</label><input id="g-sanc" name="sanctioned" data-req inputMode="decimal" defaultValue={edit?.sanctioned ?? ""} className={inputCls} /></RequireWhen>
              <RequireWhen field="status" values={["credited"]}><label className={labelCls} htmlFor="g-cr">Credited on</label><input id="g-cr" type="date" name="credited_on" data-req defaultValue={edit?.creditedOn ?? ""} className={inputCls} /></RequireWhen>
              <RequireWhen field="status" values={["rejected"]}><label className={labelCls} htmlFor="g-note">Note (needed when rejected)</label><input id="g-note" name="note" data-req maxLength={300} defaultValue={edit?.note ?? ""} className={inputCls} /></RequireWhen>
              <div className="flex gap-2"><Submit className={btnPrimary} pending="Saving">{edit ? "Save" : "Add record"}</Submit>{edit && <Link href="/scholarships/government" className={btnGhost}>Cancel</Link>}</div>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
