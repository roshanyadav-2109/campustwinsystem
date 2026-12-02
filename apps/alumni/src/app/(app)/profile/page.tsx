import { redirect } from "next/navigation";
import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, inr } from "@/lib/format";
import { LEVELS, PRIVACY_FIELDS, levelOf } from "@/lib/directory";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls, stickySave } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ProfileFields, ProfileExtra } from "@/components/profile-fields";
import { UploadBox } from "@/components/upload-box";
import { addCareer, addStudy, confirmProfile, removeCareer, removePhoto, removeStudy, saveProfile, savePhoto, savePrivacy } from "./actions";

export const metadata = { title: "My profile" };

type Career = { id: number; company: string; title: string | null; industry: string | null; city: string | null; from_date: string | null; to_date: string | null; is_current: boolean };
type Study = { id: number; institution: string; course: string | null; year: number | null };

export default async function Profile() {
  const ctx = await requireSetUp();
  const { db, memberId, memberStatus } = ctx;
  if (!memberId) redirect(memberStatus ? "/profile/status" : "/home");
  const ldb = loose(db);
  const [{ data: m }, { data: gifts }, { data: career }, { data: study }, { data: priv }] = await Promise.all([
    ldb.from("member").select("*").eq("id", memberId).single(),
    db.from("donation").select("id, amount, donated_on, receipt_number, status").eq("member_id", memberId).order("donated_on", { ascending: false }).limit(20),
    ldb.from("career").select("*").eq("member_id", memberId).order("is_current", { ascending: false }).order("from_date", { ascending: false, nullsFirst: false }),
    ldb.from("study").select("*").eq("member_id", memberId).order("year", { ascending: false, nullsFirst: false }),
    ldb.from("privacy").select("field, visible_to").eq("member_id", memberId),
  ]);
  if (!m) redirect("/home");
  const chosen = Object.fromEntries(((priv ?? []) as { field: string; visible_to: string }[]).map((p) => [p.field, p.visible_to]));
  const stale = !m.last_confirmed_at || m.last_confirmed_at < new Date(new Date().getTime() - 365 * 864e5).toISOString();

  return (
    <div>
      <PageHeader title={m.full_name} sub={[m.batch_year && `Batch of ${m.batch_year}`, m.email].filter(Boolean).join(", ")}>
        <Link href="/card" className={btnGhost}>My ID card</Link>
      </PageHeader>

      {stale && (
        <div className="mb-4 rounded-[10px] border border-cx-line bg-cx-card px-5 py-3.5">
          <p className="text-[14px] text-cx-text">{m.company ? <>Are you still at <b className="font-semibold">{m.company}</b>{m.city ? ` in ${m.city}` : ""}?</> : "Is the rest of your profile still right?"}</p>
          <p className="mt-0.5 text-[12.5px] text-cx-muted">A yearly check keeps the alumni directory useful. Update below, or confirm nothing has changed.</p>
          <ActionForm action={confirmProfile} className="mt-2"><Submit className={btnGhost} pending="Saving">Yes, it is current</Submit></ActionForm>
        </div>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <Section sticky title="About you" desc="Your batch, roll number and email are kept by the alumni office; ask them to correct these.">
            <ActionForm action={saveProfile} className="space-y-4">
              <ProfileFields v={m} />
              <ProfileExtra v={m} />
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="show_in_directory" defaultChecked={m.show_in_directory} className="h-4 w-4 accent-cx-text" /> Show me in the alumni directory</label>
                <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="map_pin" defaultChecked={m.map_pin} className="h-4 w-4 accent-cx-text" /> Show me as a pin on the alumni map (city centre only, needs a listed city)</label>
              </div>
              <div className={stickySave}><Submit className={`${btnPrimary} w-full sm:w-auto`}>Save</Submit></div>
            </ActionForm>
          </Section>

          <Section title="Career" desc="Where you have worked. The current one is kept on your profile.">
            {(career as Career[] | null)?.length ? (
              <ul className="mb-4 divide-y divide-cx-line">
                {(career as Career[]).map((c) => (
                  <li key={c.id} className="flex items-start justify-between gap-3 py-2.5 text-[14px]">
                    <span><span className="font-medium text-cx-text">{c.title ? `${c.title}, ` : ""}{c.company}</span>
                      <span className="block text-[12.5px] text-cx-muted">{[c.industry, c.city, `${c.from_date ? fmtDate(c.from_date) : ""}${c.is_current ? " to now" : c.to_date ? ` to ${fmtDate(c.to_date)}` : ""}`.trim()].filter(Boolean).join(", ")}</span></span>
                    <ActionForm action={removeCareer}><input type="hidden" name="id" value={c.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>
                  </li>
                ))}
              </ul>
            ) : null}
            <ActionForm action={addCareer} reset className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="c_company" className={labelCls}>Company</label><input id="c_company" name="company" required maxLength={120} className={inputCls} /></div>
              <div><label htmlFor="c_title" className={labelCls}>Role</label><input id="c_title" name="title" maxLength={120} className={inputCls} /></div>
              <div><label htmlFor="c_from" className={labelCls}>From</label><input id="c_from" name="from_date" type="date" className={inputCls} /></div>
              <div><label htmlFor="c_to" className={labelCls}>To</label><input id="c_to" name="to_date" type="date" className={inputCls} /></div>
              <div><label htmlFor="c_city" className={labelCls}>City</label><input id="c_city" name="city" maxLength={80} className={inputCls} /></div>
              <div><label htmlFor="c_ind" className={labelCls}>Industry</label><input id="c_ind" name="industry" maxLength={80} className={inputCls} /></div>
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2 sm:col-span-2"><input type="checkbox" name="is_current" className="h-4 w-4 accent-cx-text" /> I work here now</label>
              <div className="sm:col-span-2"><Submit className={btnGhost} pending="Adding">Add to career</Submit></div>
            </ActionForm>
          </Section>

          <Section title="Studies after your course">
            {(study as Study[] | null)?.length ? (
              <ul className="mb-4 divide-y divide-cx-line">
                {(study as Study[]).map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-2.5 text-[14px]">
                    <span className="text-cx-text">{[s.course, s.institution, s.year].filter(Boolean).join(", ")}</span>
                    <ActionForm action={removeStudy}><input type="hidden" name="id" value={s.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>
                  </li>
                ))}
              </ul>
            ) : null}
            <ActionForm action={addStudy} reset className="grid gap-3 sm:grid-cols-3">
              <div><label htmlFor="s_inst" className={labelCls}>Institution</label><input id="s_inst" name="institution" required maxLength={160} className={inputCls} /></div>
              <div><label htmlFor="s_course" className={labelCls}>Course</label><input id="s_course" name="course" maxLength={120} className={inputCls} /></div>
              <div><label htmlFor="s_year" className={labelCls}>Year</label><input id="s_year" name="year" type="number" min={1900} max={2100} className={inputCls} /></div>
              <div className="sm:col-span-3"><Submit className={btnGhost} pending="Adding">Add</Submit></div>
            </ActionForm>
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Photo">
            <div className="flex items-center gap-4">
              {m.photo_key
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={`/api/files?kind=photo&member=${m.id}`} alt="" width={72} height={72} className="h-[72px] w-[72px] rounded-full border border-cx-line object-cover" />
                : <span className="flex h-[72px] w-[72px] items-center justify-center rounded-full border border-cx-line bg-cx-raised text-[22px] font-semibold text-cx-muted">{m.full_name.slice(0, 1)}</span>}
              <div className="space-y-2">
                <UploadBox kind="photo" save={savePhoto} label={m.photo_key ? "Change photo" : "Add a photo"} accept="image/jpeg,image/png,image/webp" />
                {m.photo_key && <ActionForm action={removePhoto}><Submit className={btnQuiet} pending="Removing">Remove photo</Submit></ActionForm>}
              </div>
            </div>
            <p className="mt-2 text-[12px] text-cx-faint">JPEG, PNG or WebP, up to 5 MB. Kept private; shown only to people your privacy choice allows.</p>
          </Section>

          <Section title="Who sees what" desc="Your name, batch and course are always shown to verified alumni if you are listed. Choose the rest.">
            <ActionForm action={savePrivacy} className="space-y-2.5">
              {PRIVACY_FIELDS.map((p) => (
                <div key={p.field} className="grid grid-cols-[1fr_minmax(0,150px)] items-center gap-2">
                  <label htmlFor={`p_${p.field}`} className="text-[13px] text-cx-text-2">{p.label}</label>
                  <select id={`p_${p.field}`} name={`p_${p.field}`} defaultValue={levelOf(p.field, chosen)} className={`${inputCls} !py-1 text-[12.5px]`}>
                    {LEVELS.map((l) => <option key={l.v} value={l.v}>{l.label}</option>)}
                  </select>
                </div>
              ))}
              <Submit className={btnPrimary}>Save choices</Submit>
            </ActionForm>
          </Section>

          <Section title="Your giving" flush>
            {gifts?.length ? (
              <ul className="divide-y divide-cx-line">
                {gifts.map((g) => (
                  <li key={g.id} className="flex items-center justify-between px-5 py-2.5 text-[14px]">
                    <span><span className="tabular-nums text-cx-text">{inr(g.amount)}</span><span className="block text-[12.5px] text-cx-muted">{fmtDate(g.donated_on)}{g.status === "cancelled" ? ", cancelled" : ""}</span></span>
                    {g.receipt_number && <Link href={`/giving/receipt/${g.id}`} className={linkCls}>80G receipt</Link>}
                  </li>
                ))}
              </ul>
            ) : <Empty>No gifts recorded yet. <Link href="/giving" className={linkCls}>See campaigns</Link></Empty>}
          </Section>
        </div>
      </div>
    </div>
  );
}
