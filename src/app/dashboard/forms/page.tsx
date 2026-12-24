import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHead } from "@/ui/parts";
import { Icon, Sign } from "@/ui/kit";
import { Facts, None, Records, type RecordRow } from "@/components/student/record-list";
import { StudentFill } from "@/components/forms/student-fill";
import { createClient } from "@/lib/supabase/server";
import { when } from "@/lib/when";
import { FormBuilder, FormFill, FormResults, type FormEdit, type OpenForm, type FormResultsData } from "@/components/forms/forms";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const back = <Link href="/dashboard/forms" className="text-[13px] text-[#2a5ee0] hover:underline">Back to forms</Link>;

// Forms and surveys: everyone fills the ones sent to them; the office, principal, examinations department, Deans,
// Heads of Department and class teachers make them for their groups.
export default async function FormsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/forms");
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  const supabase = await createClient();
  const fill = Number(one(sp.fill)) || 0, edit = Number(one(sp.edit)) || 0, results = Number(one(sp.results)) || 0, child = Number(one(sp.child)) || null;

  const family = session.role === "student" || session.role === "guardian";
  if (family) return fill ? <FamilyFill id={fill} child={child} /> : <FamilyForms />;

  const staff = !!session.staffId;
  const { data: secs } = staff ? await supabase.rpc("form_sections" as never) : { data: [] };
  const sections = (secs ?? []) as unknown as { id: number; label: string }[];
  const canMake = staff && (session.isAdminScope || sections.length > 0);
  // staff who only fill forms (no class or department of their own) see the same table as everyone who fills
  if (!canMake && !results) return fill ? <FamilyFill id={fill} child={child} /> : <FamilyForms />;

  if (fill) {
    const { data, error } = await supabase.rpc("open_form" as never, { p_id: fill, p_student: child } as never);
    if (error || !data) return <div className="space-y-3"><PageHeader title="Form" />{back}<p className="text-[13px] text-ink-700">This form is not for you or is gone.</p></div>;
    return <div className="mx-auto max-w-3xl space-y-3"><PageHeader title="Form" />{back}<FormFill key={child ?? 0} form={data as unknown as OpenForm} /></div>;
  }
  const { data: yrs } = canMake ? await supabase.from("academic_year").select("id, name, is_current").order("start_date", { ascending: false }).limit(10) : { data: [] };
  const years = (yrs ?? []) as { id: number; name: string; is_current: boolean }[];
  if (canMake && (one(sp.new) || edit)) {
    const [{ data }, { data: pos }] = await Promise.all([edit ? supabase.rpc("form_for_editing" as never, { p_id: edit } as never) : Promise.resolve({ data: null }),
      session.isAdminScope ? supabase.rpc("form_positions" as never) : Promise.resolve({ data: [] })]);
    if (edit && !data) return <div className="space-y-3"><PageHeader title="Form" />{back}<p className="text-[13px] text-ink-700">Unknown form.</p></div>;
    return <div className="space-y-3"><PageHeader title={edit ? "Edit form" : "New form or survey"} />{back}<FormBuilder key={edit || "new"} initial={(data ?? null) as unknown as FormEdit | null} sections={sections} isAdmin={session.isAdminScope}
      positions={(pos ?? []) as unknown as { id: number; name: string }[]} years={years.map((y) => ({ id: y.id, name: y.name, current: y.is_current }))} /></div>;
  }
  if (staff && results) {
    const [{ data }, { data: f }] = await Promise.all([supabase.rpc("form_results" as never, { p_id: results } as never), supabase.rpc("form_for_editing" as never, { p_id: results } as never)]);
    const meta = f as unknown as { title: string; anonymous: boolean } | null;
    if (!data || !meta) return <div className="space-y-3"><PageHeader title="Results" />{back}<p className="text-[13px] text-ink-700">Unknown form.</p></div>;
    return <div className="space-y-3"><PageHeader title={meta.title} />{back}<FormResults formId={results} title={meta.title} anonymous={meta.anonymous} data={data as unknown as FormResultsData} /></div>;
  }

  const year = Number(one(sp.year)) || years.find((y) => y.is_current)?.id || null;
  const [{ data: mine }, { data: run }] = await Promise.all([
    supabase.rpc("my_forms" as never),
    canMake ? supabase.rpc("forms_i_run" as never, { p_year: year } as never) : Promise.resolve({ data: [] }),
  ]);
  const toFill = (mine ?? []) as unknown as { id: number; title: string; description: string | null; opens_at: string; closes_at: string | null; answered: boolean; editable: boolean; anonymous: boolean; open: boolean;
    children: { id: number; name: string; answered: boolean }[] | null }[];
  const nowIso = new Date().toISOString();
  const made = (run ?? []) as unknown as { id: number; title: string; published: boolean; opens_at: string; closes_at: string | null; responses: number; anonymous: boolean; audience: string }[];
  return (
    <div className="space-y-4">
      <PageHeader title="Forms and surveys" description="Forms sent to you, and the ones you send." />
      <Card><CardHeader title="For you to fill" /><CardBody className="p-0">{toFill.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">Nothing to fill.</p> : (
        <table className="w-full text-[13px]"><tbody>{toFill.map((f) => (
          <tr key={f.id} className="border-t border-hair first:border-t-0">
            <td className="px-4 py-2"><b>{f.title}</b>{f.anonymous && <span className="ml-1.5 text-[12px] text-ink-500">anonymous</span>}<span className="block text-[12px] text-ink-500">{f.closes_at ? `closes ${when(f.closes_at)}` : "open"}{f.description ? ` ${f.description.slice(0, 90)}` : ""}</span></td>
            <td className="px-4 py-2 text-right">{f.open && f.children && f.children.length > 1 ? (
              <span className="flex flex-col items-end gap-0.5">{f.children.map((c) => (c.answered
                ? (f.editable ? <Link key={c.id} href={`?fill=${f.id}&child=${c.id}`} className="text-[#2a5ee0] hover:underline">{c.name}: answered change</Link> : <span key={c.id} className="text-up">{c.name}: answered</span>)
                : <Link key={c.id} href={`?fill=${f.id}&child=${c.id}`} className="font-medium text-[#2a5ee0] hover:underline">Fill it for {c.name}</Link>))}</span>
            ) : !f.open ? <span className="text-ink-500">{f.answered ? "answered" : f.closes_at && f.closes_at < nowIso ? "closed" : `opens ${when(f.opens_at)}`}</span> : f.answered
              ? (f.editable ? <Link href={`?fill=${f.id}`} className="text-[#2a5ee0] hover:underline">Answered change</Link> : <span className="text-up">answered</span>)
              : <Link href={`?fill=${f.id}`} className="font-medium text-[#2a5ee0] hover:underline">Fill it</Link>}</td>
          </tr>))}</tbody></table>)}</CardBody></Card>
      {canMake && <>
        <Link href="?new=1" className="inline-block rounded-sm bg-ink-900 px-3 py-1.5 text-[13px] font-medium text-white">New form or survey</Link>
        <Card><CardHeader title="Forms you run" action={years.length > 1 ? <span className="flex flex-wrap gap-1.5">{years.map((y) => (
          <Link key={y.id} href={`?year=${y.id}`} className={`rounded-sm border px-2 py-0.5 text-[12px] ${y.id === year ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>{y.name}</Link>))}</span> : undefined} /><CardBody className="p-0">{made.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">None yet.</p> : (
          <table className="w-full text-[13px]"><tbody>{made.map((f) => (
            <tr key={f.id} className="border-t border-hair first:border-t-0">
              <td className="px-4 py-2"><b>{f.title}</b><span className="block text-[12px] text-ink-500">to {f.audience}{f.closes_at ? ` closes ${when(f.closes_at)}` : ""}{f.anonymous ? " anonymous" : ""}</span></td>
              <td className="px-2 py-2">{f.published ? <span className="text-up">published</span> : <span className="text-ink-500">draft</span>}</td>
              <td className="px-2 py-2 tabular">{f.responses} response{f.responses === 1 ? "" : "s"}</td>
              <td className="px-4 py-2 text-right"><Link href={`?edit=${f.id}`} className="text-[#2a5ee0] hover:underline">Edit</Link> <Link href={`?results=${f.id}`} className="text-[#2a5ee0] hover:underline">Results</Link></td>
            </tr>))}</tbody></table>)}</CardBody></Card>
      </>}
    </div>
  );
}

// ---------------------------------------------------------------- students and parents
async function FamilyFill({ id, child }: { id: number; child: number | null }) {
  const { data, error } = await (await createClient()).rpc("open_form" as never, { p_id: id, p_student: child } as never);
  if (error || !data) return <div><PageHead title="Form" back={{ href: "/dashboard/forms", label: "Forms" }} /><None>This form is not for you or is gone.</None></div>;
  return <StudentFill key={`${id}-${child ?? 0}`} form={data as unknown as OpenForm} />;
}

type Mine = { id: number; title: string; description: string | null; opens_at: string; closes_at: string | null; answered: boolean; editable: boolean; anonymous: boolean; open: boolean;
  children: { id: number; name: string; answered: boolean }[] | null };

// One table: what still has to be filled comes first. A parent of several children has one row for each child.
async function FamilyForms() {
  const { data } = await (await createClient()).rpc("my_forms" as never);
  const nowIso = new Date().toISOString();
  const lines = ((data ?? []) as unknown as Mine[]).flatMap((f) => {
    const kids = f.open && f.children && f.children.length > 1 ? f.children : null;
    return kids ? kids.map((c) => ({ f, child: c as { id: number; name: string } | null, answered: c.answered })) : [{ f, child: null as { id: number; name: string } | null, answered: f.answered }];
  });
  const todo = (l: (typeof lines)[number]) => l.f.open && !l.answered;
  lines.sort((a, b) => Number(todo(b)) - Number(todo(a)));
  const many = lines.some((l) => l.child);
  const rows = lines.map((l): RecordRow => {
    const { f } = l, can = f.open && (!l.answered || f.editable);
    const word = todo(l) ? <span key="s" className="kc-word"><Icon name="warning-circle" size={18} />To fill</span>
      : l.answered ? <span key="s" className="kc-word"><Sign kind="ok" size={18} />{can ? "Answered, can be changed" : "Answered"}</span>
      : f.closes_at && f.closes_at < nowIso ? "Closed" : `Opens ${when(f.opens_at)}`;
    return {
      id: `${f.id}-${l.child?.id ?? 0}`, name: l.child ? `${f.title}, ${l.child.name}` : f.title, tags: { show: todo(l) ? "todo" : "rest" },
      href: can ? `/dashboard/forms?fill=${f.id}${l.child ? `&child=${l.child.id}` : ""}` : undefined,
      cells: [f.title, ...(many ? [l.child?.name ?? ""] : []), f.closes_at ? when(f.closes_at) : "", f.anonymous ? "Not shown" : "Shown", word],
      body: <><Facts facts={[["Status", word], ["Closes", f.closes_at && when(f.closes_at)], ["Your name", f.anonymous ? "Not shown" : "Shown"]]} />{f.description && <p className="whitespace-pre-line text-[14px] text-ink-900">{f.description}</p>}</>,
    };
  });
  return (
    <div>
      <PageHead title="Forms and surveys" />
      <Records label="Forms and surveys" none="Nothing to fill." rows={rows}
        columns={[{ label: "Form" }, ...(many ? [{ label: "Child", width: "17%" }] : []), { label: "Closes", width: "17%" }, { label: "Your name", width: "13%", wide: true }, { label: "Status", width: "24%" }]}
        filters={rows.length > 5 ? [{ key: "show", label: "Show", options: [{ value: "", label: "All" }, { value: "todo", label: "To fill" }] }] : []} />
    </div>
  );
}
