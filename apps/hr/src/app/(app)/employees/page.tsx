import Link from "next/link";
import { requireApprover } from "@/lib/context";
import { isEditor } from "@/lib/editor";
import { employmentLabel, STATUS_LABEL, fmtDate } from "@/lib/format";
import { STAFF_CATEGORIES, label } from "@/lib/people";
import { PageHeader, Section, Empty, Table, td, inputBase, btnPrimary, btnGhost, btnQuiet, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Avatar } from "@/components/people/avatar";
import { Filters } from "@/components/filters";
import { Icon } from "@/components/icons";
import { onPhone } from "@/phone/on-phone";
import { PhoneGroup, PhoneRow } from "@/phone/list";
import { saveView, deleteView } from "../people-actions";

export const metadata = { title: "Staff list" };

const PAGE = 50;

type SP = { q?: string; dept?: string; loc?: string; cat?: string; status?: string; page?: string };

export default async function Employees({ searchParams }: { searchParams: Promise<SP> }) {
  const { db, org } = await requireApprover();
  const canEdit = await isEditor();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 80);
  const dept = sp.dept && /^\d+$/.test(sp.dept) ? Number(sp.dept) : null;
  const loc = sp.loc && /^\d+$/.test(sp.loc) ? Number(sp.loc) : null;
  const cat = STAFF_CATEGORIES.some(([k]) => k === sp.cat) ? sp.cat! : null;
  const status = ["active", "on_notice", "left", "all"].includes(sp.status ?? "") ? sp.status! : "current";
  const page = Math.max(1, Number(sp.page) || 1);

  let query = db.from("employee")
    .select("id, code, full_name, email, department_id, designation_id, location_id, staff_category, employment_type, date_of_joining, status, user_id, photo_key", { count: "exact" })
    .eq("org_id", org.id);
  if (q) {
    // Characters with meaning in the filter syntax are dropped, so a search can
    // never change the query itself.
    const safe = q.replace(/[%_,()\\"*:]/g, " ").trim();
    query = query.or(`full_name.ilike.%${safe}%,code.ilike.%${safe}%,email.ilike.%${safe}%`);
  }
  if (dept) query = query.eq("department_id", dept);
  if (loc) query = query.eq("location_id", loc);
  if (cat) query = query.eq("staff_category", cat);
  if (status === "current") query = query.neq("status", "left");
  else if (status !== "all") query = query.eq("status", status);

  const [{ data: rows, count }, depts, desigs, locs, views, waiting] = await Promise.all([
    query.order("full_name").range((page - 1) * PAGE, page * PAGE - 1),
    db.from("department").select("id, name").eq("org_id", org.id).order("name"),
    db.from("designation").select("id, name").eq("org_id", org.id),
    db.from("location").select("id, name").eq("org_id", org.id).order("name"),
    db.from("saved_view").select("id, name, query").eq("org_id", org.id).order("name"),
    // PAN and bank changes that employees asked for, waiting for HR
    canEdit
      ? db.from("private_change_request").select("id, employee_id, created_at, employee:employee!inner(full_name, code)").eq("org_id", org.id).eq("status", "pending").order("id").limit(20)
      : Promise.resolve({ data: null }),
  ]);
  const deptName = new Map((depts.data ?? []).map((d) => [d.id, d.name]));
  const desigName = new Map((desigs.data ?? []).map((d) => [d.id, d.name]));
  const locName = new Map((locs.data ?? []).map((d) => [d.id, d.name]));
  const total = count ?? 0;
  const filters = new URLSearchParams({
    ...(q && { q }), ...(dept && { dept: String(dept) }), ...(loc && { loc: String(loc) }), ...(cat && { cat }), ...(status !== "current" && { status }),
  });
  const link = (p: number) => `/employees?${new URLSearchParams([...filters, ["page", String(p)]])}`;
  const filtered = !!(q || dept || loc || cat);

  const tag = (st: string) => <Status tone={st === "active" ? "ok" : st === "on_notice" ? "warn" : "off"}>{STATUS_LABEL[st]}</Status>;

  return (
    <div>
      <PageHeader title="Staff list" sub={`${total} people`}>
        {canEdit && <Link href="/employees/import" className={btnGhost}>Add from Excel</Link>}
        {canEdit && <Link href="/employees/new" className={btnPrimary}>Add staff</Link>}
      </PageHeader>

      {!!waiting.data?.length && (
        <div className="mb-3 edge rounded-xl bg-cx-card px-5 py-3 text-[13.5px]">
          <p className="font-medium text-cx-text">{waiting.data.length} PAN or bank change{waiting.data.length === 1 ? "" : "s"} waiting for you</p>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {waiting.data.map((w) => (
              <li key={w.id}><Link href={`/employees/${w.employee_id}?tab=statutory`} className={linkCls}>{w.employee?.full_name}{w.employee?.code ? ` (${w.employee.code})` : ""}</Link></li>
            ))}
          </ul>
        </div>
      )}

      {!!views.data?.length && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px]">
          <span className="text-cx-muted">Saved searches</span>
          {views.data.map((v) => (
            <span key={v.id} className="inline-flex items-center gap-2 edge rounded-md bg-cx-card px-3 py-1">
              <Link href={`/employees?${v.query}`} className={linkCls}>{v.name}</Link>
              <ActionForm action={deleteView} className="inline">
                <input type="hidden" name="id" value={v.id} />
                <button className={btnQuiet} aria-label={`Remove view ${v.name}`}>Remove</button>
              </ActionForm>
            </span>
          ))}
        </div>
      )}

      <Filters action="/employees">
        <label htmlFor="q" className="sr-only">Search</label>
        <input id="q" name="q" defaultValue={q} placeholder="Name, number or email" className="filter-grey h-10 w-64 shrink-0 rounded-lg px-3.5 text-[13.5px] outline-none max-sm:w-52" />
        <label htmlFor="dept" className="sr-only">Department</label>
        <select id="dept" name="dept" defaultValue={dept ?? ""} className="filter-grey h-10 w-auto shrink-0 rounded-lg px-3 text-[13.5px] outline-none">
          <option value="">All departments</option>
          {(depts.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {!!locs.data?.length && (
          <>
            <label htmlFor="loc" className="sr-only">Location</label>
            <select id="loc" name="loc" defaultValue={loc ?? ""} className="filter-grey h-10 w-auto shrink-0 rounded-lg px-3 text-[13.5px] outline-none">
              <option value="">All locations</option>
              {locs.data.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </>
        )}
        <label htmlFor="cat" className="sr-only">Staff category</label>
        <select id="cat" name="cat" defaultValue={cat ?? ""} className="filter-grey h-10 w-auto shrink-0 rounded-lg px-3 text-[13.5px] outline-none">
          <option value="">All staff</option>
          {STAFF_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <label htmlFor="status" className="sr-only">Status</label>
        <select id="status" name="status" defaultValue={status} className="filter-grey h-10 w-auto shrink-0 rounded-lg px-3 text-[13.5px] outline-none">
          <option value="current">Current</option>
          <option value="active">Active</option>
          <option value="on_notice">On notice</option>
          <option value="left">Left</option>
          <option value="all">Everyone</option>
        </select>
        <button aria-label="Search" className="filter-grey flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"><Icon name="search" size={17} /></button>
        {(filtered || status !== "current") && <Link href="/employees" className={btnQuiet}>Clear</Link>}
      </Filters>

      {(filtered || status !== "current") && (
        <ActionForm action={saveView} reset className="mb-3 flex flex-wrap items-center gap-2">
          <input type="hidden" name="query" value={filters.toString()} />
          <label htmlFor="view-name" className="sr-only">Name for this search</label>
          <input required id="view-name" name="name" maxLength={60} placeholder="Save this search" className={`${inputBase} w-64`} />
          <Submit className={btnGhost}>Save search</Submit>
        </ActionForm>
      )}

      {!rows?.length ? (
        <section className="edge rounded-xl"><Empty pic="people" action={!filtered && canEdit && <Link href="/employees/new" className={btnPrimary}>Add staff</Link>}>{filtered ? "Nobody matches" : "No staff yet"}</Empty></section>
      ) : await onPhone() ? (
        <PhoneGroup>
          {rows.map((e) => <PhoneRow key={e.id} href={`/employees/${e.id}`} mark={<Avatar id={e.id} name={e.full_name} has={!!e.photo_key} size={42} />} name={e.full_name}
            small={<span>{(e.designation_id && desigName.get(e.designation_id)) || (e.department_id && deptName.get(e.department_id)) || e.code}</span>} end={e.status !== "active" ? tag(e.status) : undefined} />)}
        </PhoneGroup>
      ) : (
      <Section flush>
          <Table head={[{ label: "Name" }, { label: "Department" }, ...(locs.data?.length ? [{ label: "Location" }] : []), { label: "Category" }, { label: "Type" }, { label: "Joined" }, { label: "Status" }]}>
            {rows.map((e) => (
              <tr key={e.id}>
                <td className={td}>
                  <Link href={`/employees/${e.id}`} className="group/st flex min-w-0 items-center gap-3">
                    <Avatar id={e.id} name={e.full_name} has={!!e.photo_key} size={36} />
                    <span className="min-w-0"><span className="block truncate text-[13.5px] font-medium group-hover/st:text-cx-link">{e.full_name}</span>
                      <span className="block truncate text-[12.5px] text-cx-muted">{e.code}{e.designation_id ? `, ${desigName.get(e.designation_id)}` : ""}{e.email && !e.user_id ? ", no login yet" : ""}</span></span>
                  </Link>
                </td>
                <td className={td}>{e.department_id ? deptName.get(e.department_id) : ""}</td>
                {!!locs.data?.length && <td className={td}>{e.location_id ? locName.get(e.location_id) : ""}</td>}
                <td className={td}>{label(STAFF_CATEGORIES, e.staff_category)}</td>
                <td className={td}>{employmentLabel(e.employment_type)}</td>
                <td className={`${td} whitespace-nowrap`}>{fmtDate(e.date_of_joining)}</td>
                <td className={td}>{tag(e.status)}</td>
              </tr>
            ))}
          </Table>
      </Section>
      )}
        {total > PAGE && (
          <div className="flex items-center justify-between px-1 py-3 text-[13px] text-cx-muted">
            <span>{(page - 1) * PAGE + 1} to {Math.min(page * PAGE, total)} of {total}</span>
            <span className="flex gap-2">
              {page > 1 && <Link href={link(page - 1)} className={btnGhost}>Previous</Link>}
              {page * PAGE < total && <Link href={link(page + 1)} className={btnGhost}>Next</Link>}
            </span>
          </div>
        )}
    </div>
  );
}
