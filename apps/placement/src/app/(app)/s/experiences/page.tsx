import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, inputBase, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ExperienceCard } from "@/components/experience-card";
import { DIFFICULTY, type Experience } from "@/lib/experience";
import { removeExperience, saveExperience } from "./actions";

export const metadata = { title: "Interview experiences" };
export const dynamic = "force-dynamic";

// What seniors and classmates met at each company, and the student's own write-ups.
export default async function Experiences({ searchParams }: { searchParams: Promise<{ company?: string; edit?: string }> }) {
  const c = await requireStudent();
  const sp = await searchParams;
  const L = loose(c.db);
  const [{ data }, { data: cos }] = await Promise.all([
    L.rpc("experiences", { p_org: c.org.id }),
    L.rpc("experience_companies", { p_org: c.org.id }),
  ]);
  const all = (data ?? []) as Experience[];
  const companies = (cos ?? []) as { id: number; name: string }[];
  const mine = all.filter((e) => e.mine);
  const published = all.filter((e) => e.status === "approved" && !e.mine);
  const names = [...new Map(published.map((e) => [e.company_id, e.company])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const pick = Number(sp.company) || 0;
  const list = pick ? published.filter((e) => e.company_id === pick) : published;
  const edit = mine.find((e) => String(e.id) === sp.edit);

  return (
    <div className="max-w-[960px] space-y-4">
      <PageHeader title="Interview experiences">
        {names.length > 1 && (
          <form className="flex items-center gap-2">
            <label htmlFor="company" className="sr-only">Company</label>
            <select id="company" name="company" defaultValue={pick || ""} className={inputBase}>
              <option value="">All companies</option>
              {names.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            <button className={btnGhost}>Show</button>
          </form>
        )}
      </PageHeader>

      {mine.map((e) => (
        <ExperienceCard key={e.id} e={e} status>
          <div className="flex items-center gap-4">
            <a href={`?edit=${e.id}#write`} className={btnGhost}>Change</a>
            <ActionForm action={removeExperience}><input type="hidden" name="id" value={e.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>
          </div>
        </ExperienceCard>
      ))}

      {list.length ? list.map((e) => <ExperienceCard key={e.id} e={e} />) : <Section><Empty>No experiences published yet.</Empty></Section>}

      {companies.length > 0 && (
        <div id="write">
          <Section title={edit ? "Change your experience" : "Write your experience"}>
            <ActionForm key={edit?.id ?? 0} action={saveExperience} reset={!edit} className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="co" className={labelCls}>Company *</label>
                <select id="co" name="company" required defaultValue={edit?.company_id ?? ""} className={inputCls}>
                  <option value="" disabled>Choose</option>
                  {companies.filter((x) => edit ? x.id === edit.company_id : !mine.some((m) => m.company_id === x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select></div>
              <div><label htmlFor="role" className={labelCls}>Role *</label><input id="role" name="role" required maxLength={120} defaultValue={edit?.role} className={inputCls} /></div>
              <div className="sm:col-span-2"><label htmlFor="rounds" className={labelCls}>What happened in each round *</label><textarea id="rounds" name="rounds" required maxLength={3000} rows={4} defaultValue={edit?.rounds} className={inputCls} /></div>
              <div className="sm:col-span-2"><label htmlFor="questions" className={labelCls}>Questions asked</label><textarea id="questions" name="questions" maxLength={4000} rows={3} defaultValue={edit?.questions ?? ""} className={inputCls} /></div>
              <div className="sm:col-span-2"><label htmlFor="tips" className={labelCls}>Advice for the next person</label><textarea id="tips" name="tips" maxLength={2000} rows={2} defaultValue={edit?.tips ?? ""} className={inputCls} /></div>
              <div><label htmlFor="difficulty" className={labelCls}>How hard *</label>
                <select id="difficulty" name="difficulty" required defaultValue={edit?.difficulty ?? 2} className={inputCls}>
                  {Object.entries(DIFFICULTY).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </select></div>
              <div><label htmlFor="selected" className={labelCls}>Result</label>
                <select id="selected" name="selected" defaultValue={edit?.selected == null ? "" : edit.selected ? "yes" : "no"} className={inputCls}>
                  <option value="">Do not say</option><option value="yes">Selected</option><option value="no">Not selected</option>
                </select></div>
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2 sm:col-span-2"><input type="checkbox" name="show_name" defaultChecked={edit?.show_name} className="h-4 w-4 accent-cx-text" /> Show my name to other students</label>
              <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Sending">Send for checking</Submit></div>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
