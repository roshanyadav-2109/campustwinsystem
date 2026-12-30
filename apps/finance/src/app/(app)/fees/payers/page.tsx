import { Who } from "@/components/who";
import Link from "next/link";
import { feeCtx, campusCatalog, classWord, sectionWord } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, inputBase, inputCls, labelCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addPayer, syncPayers } from "../actions";
import { PayerImport } from "@/components/import/payer-import";
import { ReceivedButton } from "@/components/import/received-button";

export const metadata = { title: "Students" };
const PAGE = 50;
const id = (s?: string) => (/^\d+$/.test(s ?? "") ? Number(s) : null);

type Row = { id: number; admission_no: string; name: string; class_key: string | null; section: string | null; phone: string | null; status: string; campus_school_id: number | null;
  payer_enrolment?: { class_name: string | null; section_name: string | null }[] };
type SyncCampus = { id: number; name: string; higher_ed: boolean; students: number; payers: number; last: string | null };

export default async function Payers({ searchParams }: { searchParams: Promise<{ q?: string; cls?: string; page?: string; campus?: string; year?: string; class?: string; sec?: string; status?: string }> }) {
  const { db, org, caps } = await feeCtx("read");
  const sp = await searchParams;
  const campuses = await campusCatalog(org.id);
  const q = (sp.q ?? "").trim().replace(/[%_,()\\"*:]/g, " ").trim().slice(0, 60);
  const clsText = (sp.cls ?? "").trim().slice(0, 80);
  const status = ["active", "left", "all"].includes(sp.status ?? "") ? sp.status! : "active";
  // one campus: it is chosen; several: the person chooses
  const campusId = campuses.length === 1 ? campuses[0].id : id(sp.campus);
  const campus = campuses.find((c) => c.id === campusId) ?? null;
  const year = campus?.years.find((y) => y.id === id(sp.year)) ?? null;
  const classId = campus?.classes.some((c) => c.id === id(sp.class)) ? id(sp.class) : null;
  const secId = campus?.sections.some((s) => s.id === id(sp.sec) && s.class_id === classId) ? id(sp.sec) : null;
  const page = Math.max(1, Number(sp.page) || 1);
  const he = campus ? campus.higher_ed : campuses.length > 0 && campuses.every((c) => c.higher_ed);

  // A chosen academic year reads the class of that year (enrolment); otherwise the class the payer is in now.
  const cols = "id, admission_no, name, class_key, section, phone, status, campus_school_id" + (year ? ", payer_enrolment!inner(class_name, section_name, academic_year_id, campus_class_id, campus_section_id)" : "");
  let query = loose(db).from("payer").select(cols, { count: "exact" }).eq("org_id", org.id).order("name").range((page - 1) * PAGE, page * PAGE - 1);
  if (q) query = query.or(`name.ilike.%${q}%,admission_no.ilike.%${q}%`);
  if (status !== "all") query = query.eq("status", status);
  if (campus) query = query.eq("campus_school_id", campus.id);
  if (year) {
    query = query.eq("payer_enrolment.academic_year_id", year.id);
    if (classId) query = query.eq("payer_enrolment.campus_class_id", classId);
    if (secId) query = query.eq("payer_enrolment.campus_section_id", secId);
  } else {
    if (classId) query = query.eq("campus_class_id", classId);
    if (secId) query = query.eq("campus_section_id", secId);
    if (clsText && !campus) query = query.eq("class_key", clsText);
  }
  const [{ data, count }, sync] = await Promise.all([
    query,
    caps.setup && campuses.length ? loose(db).rpc("payer_sync_overview", { p_org: org.id }) : Promise.resolve({ data: null }),
  ]);
  const rows = (data ?? []) as Row[];
  const [maps, kept] = caps.setup && !campuses.length
    ? await Promise.all([
        loose(db).from("import_map").select("heading, target").eq("org_id", org.id).eq("kind", "payers").limit(1000),
        loose(db).from("kept_file").select("id, file_name, created_at").eq("org_id", org.id).eq("kind", "payers").order("id", { ascending: false }).limit(5),
      ])
    : [{ data: null }, { data: null }];
  const remembered = Object.fromEntries(((maps.data ?? []) as { heading: string; target: string }[]).map((m) => [m.heading, m.target]));
  const files = (kept.data ?? []) as { id: number; file_name: string | null; created_at: string }[];
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  const params = { ...(q ? { q } : {}), ...(campus && campuses.length > 1 ? { campus: String(campus.id) } : {}), ...(year ? { year: String(year.id) } : {}),
    ...(classId ? { class: String(classId) } : {}), ...(secId ? { sec: String(secId) } : {}), ...(status !== "active" ? { status } : {}), ...(clsText ? { cls: clsText } : {}) };
  const link = (p: number) => `/fees/payers?${new URLSearchParams({ ...params, page: String(p) })}`;
  const campusName = (cid: number | null) => campuses.find((c) => c.id === cid)?.name ?? "";
  const ov = (sync.data ?? null) as { link_on: boolean; campuses: SyncCampus[] } | null;
  const classes = campus?.classes ?? [];
  const sections = campus?.sections.filter((s) => s.class_id === classId) ?? [];

  return (
    <div>
      <PageHeader title="Students" />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div>
          <form className="mb-3 flex flex-wrap items-center gap-2">
            <label htmlFor="pq" className="sr-only">Search</label>
            <input id="pq" name="q" defaultValue={q} placeholder="Name or admission number" className={`${inputBase} w-60`} />
            {campuses.length > 1 && (
              <select name="campus" defaultValue={campus?.id ?? ""} aria-label="Campus" className={`${inputBase} w-auto`}>
                <option value="">Every campus</option>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
            {campus && (
              <select name="year" defaultValue={year?.id ?? ""} aria-label="Academic year" className={`${inputBase} w-auto`}>
                <option value="">Class now</option>{campus.years.map((y) => <option key={y.id} value={y.id}>Year {y.name}</option>)}
              </select>
            )}
            {campus && (
              <select name="class" defaultValue={classId ?? ""} aria-label={classWord(he)} className={`${inputBase} w-auto`}>
                <option value="">Every {classWord(he).toLowerCase()}</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
            {campus && classId && sections.length > 0 && (
              <select name="sec" defaultValue={secId ?? ""} aria-label={sectionWord(he)} className={`${inputBase} w-auto`}>
                <option value="">Every {sectionWord(he).toLowerCase()}</option>{sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
            {!campuses.length && (
              <><label htmlFor="pc" className="sr-only">Class</label><input id="pc" name="cls" defaultValue={clsText} placeholder="Class or course" className={`${inputBase} w-40`} /></>
            )}
            <select name="status" defaultValue={status} aria-label="Status" className={`${inputBase} w-auto`}>
              <option value="active">Studying</option><option value="left">Left</option><option value="all">Everyone</option>
            </select>
            <button className={btnGhost}>Show</button>
          </form>
          <Section flush>
            {rows.length ? (
              <Table head={[{ label: "Name" }, { label: "Admission no", hide: true }, ...(campuses.length > 1 && !campus ? [{ label: "Campus" }] : []), { label: he ? "Batch" : "Class" }, { label: "Phone" }]}>
                {rows.map((p) => {
                  const e = p.payer_enrolment?.[0];
                  const cl = e ? e.class_name : p.class_key, se = e ? e.section_name : p.section;
                  return (
                    <tr key={p.id}><td className={td}><Who id={p.id} name={p.name} href={`/fees/payers/${p.id}`} small={p.status === "left" && "Left"} /></td><td className={tdHide}>{p.admission_no}</td>
                      {campuses.length > 1 && !campus && <td className={td}>{campusName(p.campus_school_id)}</td>}
                      <td className={td}>{cl}{se ? ` ${se}` : ""}</td><td className={td}>{p.phone}</td></tr>
                  );
                })}
              </Table>
            ) : <Empty>{q || classId || clsText || year ? "Nobody matches." : "No students yet."}</Empty>}
          </Section>
          {pages > 1 && (
            <p className="mt-3 flex items-center gap-3 text-[13px] text-cx-muted">
              {page > 1 && <Link href={link(page - 1)} className={linkCls}>Previous</Link>}
              Page {page} of {pages}
              {page < pages && <Link href={link(page + 1)} className={linkCls}>Next</Link>}
            </p>
          )}
        </div>
        {caps.setup && (
          <div className="space-y-4">
            {ov && (
              <Section title="Students from CampusTwin">
                {!ov.link_on ? (
                  <p className="text-[13.5px] text-cx-text-2">Switch on <Link href="/settings/linked" className={linkCls}>Payers from CampusTwin</Link> under Settings, Linked products, to bring in the students of your campuses and keep them up to date.</p>
                ) : (
                  <ul className="space-y-3">
                    {ov.campuses.map((c) => (
                      <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
                        <span><b className="font-medium text-cx-text">{c.name}</b><span className="ml-2 text-cx-muted">{c.payers} of {c.students} students{c.last ? `, changed ${fmtDate(c.last.slice(0, 10))}` : ""}</span></span>
                        <ActionForm action={syncPayers}><input type="hidden" name="campus" value={c.id} /><Submit className={btnGhost} pending="Syncing">Update now</Submit></ActionForm>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}
            <Section title="Add a student" desc={campuses.length ? "For someone who is not in CampusTwin." : undefined}>
              <ActionForm action={addPayer} reset className="grid gap-3">
                <div><label className={labelCls} htmlFor="a-adm">Admission number</label><input id="a-adm" name="admission_no" className={inputCls} required /></div>
                <div><label className={labelCls} htmlFor="a-name">Name</label><input id="a-name" name="name" className={inputCls} required /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelCls} htmlFor="a-cls">Class or course</label><input id="a-cls" name="class_key" className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="a-sec">Section</label><input id="a-sec" name="section" className={inputCls} /></div>
                </div>
                <div><label className={labelCls} htmlFor="a-g">Guardian</label><input id="a-g" name="guardian_name" className={inputCls} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelCls} htmlFor="a-ph">Phone</label><input id="a-ph" name="phone" className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="a-em">Email</label><input id="a-em" name="email" type="email" className={inputCls} /></div>
                </div>
                <div><label className={labelCls} htmlFor="a-cat">Category</label><input id="a-cat" name="category" className={inputCls} placeholder="General, staff ward" /></div>
                <div><Submit className={btnPrimary} pending="Adding">Add student</Submit></div>
              </ActionForm>
            </Section>
          </div>
        )}
      </div>
      {caps.setup && !campuses.length && (
        <div className="mt-4">
          <Section phoneHide title="Import students">
            <PayerImport remembered={remembered} />
            {files.length > 0 && (
              <ul className="mt-4 space-y-1">
                {files.map((f) => <li key={f.id} className="flex flex-wrap items-center gap-3 text-[13px] text-cx-muted">{f.file_name}, {fmtDate(f.created_at.slice(0, 10))} <ReceivedButton file={f.id} small /></li>)}
              </ul>
            )}
          </Section>
        </div>
      )}
    </div>
  );
}
