import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { Btn, Filter, FilterBar, PageHead, Tabs } from "@/ui/parts";
import { Icon, Sign } from "@/ui/kit";
import { Facts, None, Records, type RecordRow } from "@/components/student/record-list";
import { StudentFill } from "@/components/forms/student-fill";
import { createClient } from "@/lib/supabase/server";
import { when } from "@/lib/when";
import { FormBuilder, type FormEdit } from "@/components/forms/builder";
import { FormResults, type FormResultsData } from "@/components/forms/results";
import type { OpenForm } from "@/components/forms/types";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const back = { href: "/dashboard/forms", label: "Forms" };
const Gone = ({ title }: { title: string }) => <div><PageHead title={title} back={back} /><None art="not-found">This form is gone.</None></div>;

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
  if (fill) return <Fill id={fill} child={child} />;
  if (family) { const list = await myForms(); return <div><PageHead title="Forms and surveys" /><ToFill list={list} /></div>; }

  const staff = !!session.staffId;
  const { data: secs } = staff ? await supabase.rpc("form_sections" as never) : { data: [] };
  const sections = (secs ?? []) as unknown as { id: number; label: string }[];
  const canMake = staff && (session.isAdminScope || sections.length > 0);
  const { data: yrs } = canMake ? await supabase.from("academic_year").select("id, name, is_current").order("start_date", { ascending: false }).limit(10) : { data: [] };
  const years = (yrs ?? []) as { id: number; name: string; is_current: boolean }[];
  if (canMake && (one(sp.new) || edit)) {
    const [{ data }, { data: pos }] = await Promise.all([edit ? supabase.rpc("form_for_editing" as never, { p_id: edit } as never) : Promise.resolve({ data: null }),
      session.isAdminScope ? supabase.rpc("form_positions" as never) : Promise.resolve({ data: [] })]);
    if (edit && !data) return <Gone title="Form" />;
    return <FormBuilder key={edit || "new"} initial={(data ?? null) as unknown as FormEdit | null} sections={sections} isAdmin={session.isAdminScope}
      positions={(pos ?? []) as unknown as { id: number; name: string }[]} years={years.map((y) => ({ id: y.id, name: y.name, current: y.is_current }))} />;
  }
  if (staff && results) {
    const [{ data }, { data: f }] = await Promise.all([supabase.rpc("form_results" as never, { p_id: results } as never), supabase.rpc("form_for_editing" as never, { p_id: results } as never)]);
    const meta = f as unknown as { title: string; anonymous: boolean } | null;
    if (!data || !meta) return <Gone title="Results" />;
    return <FormResults formId={results} title={meta.title} anonymous={meta.anonymous} data={data as unknown as FormResultsData} />;
  }

  // those who make forms see the ones they run first; the forms sent to them have a tab with how many still wait
  const year = Number(one(sp.year)) || years.find((y) => y.is_current)?.id || null;
  const [mine, { data: run }] = await Promise.all([myForms(), canMake ? supabase.rpc("forms_i_run" as never, { p_year: year } as never) : Promise.resolve({ data: [] })]);
  if (!canMake) return <div><PageHead title="Forms and surveys" /><ToFill list={mine} /></div>;
  const made = (run ?? []) as unknown as { id: number; title: string; published: boolean; opens_at: string; closes_at: string | null; responses: number; anonymous: boolean; audience: string }[];
  const filling = one(sp.view) === "fill", waiting = mine.filter((f) => f.open && !f.answered).length, now = new Date().toISOString();
  const word = (f: (typeof made)[number]) => (!f.published ? "Draft" : f.closes_at && f.closes_at < now ? "Closed" : f.opens_at > now ? "Opens later" : "Open");
  return (
    <div>
      <PageHead title="Forms and surveys"><Btn kind="primary" icon="new" href="/dashboard/forms?new=1">New form</Btn></PageHead>
      <Tabs label="Forms" items={[{ href: "/dashboard/forms", label: "Forms you run", active: !filling }, { href: "/dashboard/forms?view=fill", label: "For you to fill", active: filling, needs: waiting }]} />
      {filling ? <ToFill list={mine} /> : (
        <>
          {years.length > 1 && <FilterBar><Filter label="Year" changed={year !== years.find((y) => y.is_current)?.id} items={years.map((y) => ({ href: `/dashboard/forms?year=${y.id}`, label: y.name, active: y.id === year }))} /></FilterBar>}
          <Records art="no-forms" label="Forms you run" none="No forms yet." search={made.length > 8 ? "Search forms" : undefined}
            columns={[{ label: "Form" }, { label: "Sent to", width: "24%", wide: true }, { label: "Closes", width: "17%" }, { label: "Responses", width: "11%", align: "right" }, { label: "Status", width: "12%" }]}
            rows={made.map((f): RecordRow => ({
              id: f.id, name: f.title, cells: [f.title, f.audience, f.closes_at ? when(f.closes_at) : "", f.responses, word(f)],
              body: <Facts facts={[["Status", word(f)], ["Sent to", f.audience], ["Opens", when(f.opens_at)], ["Closes", f.closes_at && when(f.closes_at)], ["Responses", f.responses], ["Names", f.anonymous ? "Not shown" : "Shown"]]} />,
              foot: <><Btn href={`/dashboard/forms?fill=${f.id}`}>Preview</Btn><Btn icon="edit" href={`/dashboard/forms?edit=${f.id}`}>Edit</Btn><Btn kind="primary" href={`/dashboard/forms?results=${f.id}`}>Results</Btn></>,
            }))} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- filling
async function Fill({ id, child }: { id: number; child: number | null }) {
  const { data, error } = await (await createClient()).rpc("open_form" as never, { p_id: id, p_student: child } as never);
  if (error || !data) return <div><PageHead title="Form" back={{ href: "/dashboard/forms", label: "Forms" }} /><None art="no-access">This form is not for you or is gone.</None></div>;
  return <StudentFill key={`${id}-${child ?? 0}`} form={data as unknown as OpenForm} />;
}

type Mine = { id: number; title: string; description: string | null; opens_at: string; closes_at: string | null; answered: boolean; editable: boolean; anonymous: boolean; open: boolean;
  children: { id: number; name: string; answered: boolean }[] | null };

// One table: what still has to be filled comes first. A parent of several children has one row for each child.
const myForms = async () => ((await (await createClient()).rpc("my_forms" as never)).data ?? []) as unknown as Mine[];
function ToFill({ list }: { list: Mine[] }) {
  const nowIso = new Date().toISOString();
  const lines = list.flatMap((f) => {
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
      <Records art="no-forms" label="Forms and surveys" none="Nothing to fill." rows={rows}
        columns={[{ label: "Form" }, ...(many ? [{ label: "Child", width: "17%" }] : []), { label: "Closes", width: "17%" }, { label: "Your name", width: "13%", wide: true }, { label: "Status", width: "24%" }]}
        filters={rows.length > 5 ? [{ key: "show", label: "Show", options: [{ value: "", label: "All" }, { value: "todo", label: "To fill" }] }] : []} />
  );
}
