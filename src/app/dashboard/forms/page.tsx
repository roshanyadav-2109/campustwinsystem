import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { when } from "@/lib/when";
import { FormBuilder, FormFill, FormResults, type FormEdit, type OpenForm, type FormResultsData } from "@/components/forms/forms";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const back = <Link href="/dashboard/forms" className="text-[13px] text-[#0F6CBD] hover:underline">Back to forms</Link>;

// Forms and surveys: everyone fills the ones sent to them; the office, principal, examinations department, Deans,
// Heads of Department and class teachers make them for their groups.
export default async function FormsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/forms");
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  const supabase = await createClient();
  const fill = Number(one(sp.fill)) || 0, edit = Number(one(sp.edit)) || 0, results = Number(one(sp.results)) || 0;

  if (fill) {
    const { data, error } = await supabase.rpc("open_form" as never, { p_id: fill } as never);
    if (error || !data) return <div className="space-y-3"><PageHeader title="Form" />{back}<p className="text-[13px] text-ink-700">This form is not for you, or it no longer exists.</p></div>;
    return <div className="mx-auto max-w-3xl space-y-3"><PageHeader title="Form" />{back}<FormFill form={data as unknown as OpenForm} /></div>;
  }
  const staff = !!session.staffId;
  const { data: secs } = staff ? await supabase.rpc("form_sections" as never) : { data: [] };
  const sections = (secs ?? []) as unknown as { id: number; label: string }[];
  const canMake = staff && (session.isAdminScope || sections.length > 0);
  if (canMake && (one(sp.new) || edit)) {
    const { data } = edit ? await supabase.rpc("form_for_editing" as never, { p_id: edit } as never) : { data: null };
    if (edit && !data) return <div className="space-y-3"><PageHeader title="Form" />{back}<p className="text-[13px] text-ink-700">Unknown form.</p></div>;
    return <div className="space-y-3"><PageHeader title={edit ? "Edit form" : "New form or survey"} />{back}<FormBuilder key={edit || "new"} initial={(data ?? null) as unknown as FormEdit | null} sections={sections} isAdmin={session.isAdminScope} /></div>;
  }
  if (staff && results) {
    const [{ data }, { data: f }] = await Promise.all([supabase.rpc("form_results" as never, { p_id: results } as never), supabase.rpc("form_for_editing" as never, { p_id: results } as never)]);
    const meta = f as unknown as { title: string; anonymous: boolean } | null;
    if (!data || !meta) return <div className="space-y-3"><PageHeader title="Results" />{back}<p className="text-[13px] text-ink-700">Unknown form.</p></div>;
    return <div className="space-y-3"><PageHeader title={meta.title} />{back}<FormResults formId={results} title={meta.title} anonymous={meta.anonymous} data={data as unknown as FormResultsData} /></div>;
  }

  const [{ data: mine }, { data: run }] = await Promise.all([
    supabase.rpc("my_forms" as never),
    canMake ? supabase.rpc("forms_i_run" as never) : Promise.resolve({ data: [] }),
  ]);
  const toFill = (mine ?? []) as unknown as { id: number; title: string; description: string | null; opens_at: string; closes_at: string | null; answered: boolean; editable: boolean; anonymous: boolean; open: boolean }[];
  const nowIso = new Date().toISOString();
  const made = (run ?? []) as unknown as { id: number; title: string; published: boolean; opens_at: string; closes_at: string | null; responses: number; anonymous: boolean; audience: string }[];
  return (
    <div className="space-y-4">
      <PageHeader title="Forms and surveys" description="Surveys and forms sent to you, and (for staff who run them) the ones you send: feedback, cleanliness, canteen or hostel surveys, sign-ups, meeting slots." />
      <Card><CardHeader title="For you to fill" /><CardBody className="p-0">{toFill.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">Nothing to fill.</p> : (
        <table className="w-full text-[13px]"><tbody>{toFill.map((f) => (
          <tr key={f.id} className="border-t border-hair first:border-t-0">
            <td className="px-4 py-2"><b>{f.title}</b>{f.anonymous && <span className="ml-1.5 text-[12px] text-ink-500">anonymous</span>}<span className="block text-[12px] text-ink-500">{f.closes_at ? `closes ${when(f.closes_at)}` : "open"}{f.description ? ` · ${f.description.slice(0, 90)}` : ""}</span></td>
            <td className="px-4 py-2 text-right">{!f.open ? <span className="text-ink-500">{f.answered ? "answered" : f.closes_at && f.closes_at < nowIso ? "closed" : `opens ${when(f.opens_at)}`}</span> : f.answered
              ? (f.editable ? <Link href={`?fill=${f.id}`} className="text-[#0F6CBD] hover:underline">Answered · change</Link> : <span className="text-up">answered</span>)
              : <Link href={`?fill=${f.id}`} className="font-medium text-[#0F6CBD] hover:underline">Fill it</Link>}</td>
          </tr>))}</tbody></table>)}</CardBody></Card>
      {canMake && <>
        <Link href="?new=1" className="inline-block rounded-sm bg-ink-900 px-3 py-1.5 text-[13px] font-medium text-white">New form or survey</Link>
        <Card><CardHeader title="Forms you run" /><CardBody className="p-0">{made.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">None yet.</p> : (
          <table className="w-full text-[13px]"><tbody>{made.map((f) => (
            <tr key={f.id} className="border-t border-hair first:border-t-0">
              <td className="px-4 py-2"><b>{f.title}</b><span className="block text-[12px] text-ink-500">to {f.audience}{f.closes_at ? ` · closes ${when(f.closes_at)}` : ""}{f.anonymous ? " · anonymous" : ""}</span></td>
              <td className="px-2 py-2">{f.published ? <span className="text-up">published</span> : <span className="text-ink-500">draft</span>}</td>
              <td className="px-2 py-2 tabular">{f.responses} response{f.responses === 1 ? "" : "s"}</td>
              <td className="px-4 py-2 text-right"><Link href={`?edit=${f.id}`} className="text-[#0F6CBD] hover:underline">Edit</Link> · <Link href={`?results=${f.id}`} className="text-[#0F6CBD] hover:underline">Results</Link></td>
            </tr>))}</tbody></table>)}</CardBody></Card>
      </>}
    </div>
  );
}
