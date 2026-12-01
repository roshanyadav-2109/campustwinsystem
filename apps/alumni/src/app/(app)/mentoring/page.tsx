import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PAIR_LABEL, TOPIC_IDEAS } from "@/lib/mentor-match";
import { PageHeader, Section, Empty, Status, btnPrimary, btnGhost, btnQuiet, inputCls, labelCls, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveMentorProfile, askForMentor, closeRequest, pickMentor, respondPair } from "./actions";

export const metadata = { title: "Mentoring" };
type Pair = { pair_id: number; status: string; i_am: string; other_name: string; other_batch: number | null; sessions: number; next_session: string | null };
type Inbox = { pair_id: number; mentee_name: string; mentee_batch: number | null; mentee_programme: string | null; topic: string | null; message: string | null; goals: string | null };
type Sug = { mentor_id: number; full_name: string; batch_year: number | null; programme: string | null; city: string | null; company: string | null; job_title: string | null; topics: string[]; about: string | null; availability: string | null; room: number; score: number };
type Req = { id: number; topic: string; message: string | null; status: string };

export default async function MentoringPage() {
  const { db, org, memberId, isOffice, isOfficeAdmin, isOwner } = await requireSetUp();
  if (!memberId) return (
    <div><PageHeader title="Mentoring" sub="Alumni mentors and the people they guide.">{(isOfficeAdmin || isOwner) && <Link href="/office/mentoring" className={btnPrimary}>Manage mentoring</Link>}</PageHeader>
      <Section><p className="text-[14px] text-cx-text-2">{isOffice ? "Mentoring is for alumni and students with a verified record. Open Manage mentoring for the coordinator view." : "Mentoring opens once your alumni record is verified."}</p></Section></div>
  );
  const L = loose(db);
  const [pairs, inbox, prof, reqs, set] = await Promise.all([
    L.rpc("mentor_my_pairs", { p_org: org.id }), L.rpc("mentor_inbox", { p_org: org.id }),
    L.from("mentor_profile").select("topics, about, availability, capacity, active").eq("member_id", memberId).maybeSingle(),
    L.from("mentee_request").select("id, topic, message, status").eq("member_id", memberId).eq("status", "open").order("id", { ascending: false }),
    L.from("community_setting").select("mentoring_on").eq("org_id", org.id).maybeSingle(),
  ]);
  const on = set.data?.mentoring_on !== false;
  const myPairs = (pairs.data ?? []) as Pair[]; const waiting = (inbox.data ?? []) as Inbox[]; const open = (reqs.data ?? []) as Req[];
  const sugs = await Promise.all(open.map(async (r) => ({ r, list: ((await L.rpc("mentor_suggest", { p_request: r.id, p_limit: 10 })).data ?? []) as Sug[] })));
  const p = prof.data as { topics: string[]; about: string | null; availability: string | null; capacity: number; active: boolean } | null;
  return (
    <div className="space-y-4">
      <PageHeader title="Mentoring" sub="Ask a senior alumnus for guidance, or offer yours.">{(isOfficeAdmin || isOwner) && <Link href="/office/mentoring" className={btnGhost}>Manage mentoring</Link>}</PageHeader>
      {!on && <p className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">Mentoring is switched off for now. Your existing pairs stay visible.</p>}
      {waiting.length > 0 && (
        <Section title="Asking you to be their mentor" flush>
          <ul className="divide-y divide-cx-line">{waiting.map((w) => (
            <li key={w.pair_id} className="px-5 py-4">
              <p className="text-[14.5px] text-cx-text"><span className="font-medium">{w.mentee_name}</span>{w.mentee_batch ? ` (${w.mentee_batch})` : ""}{w.mentee_programme ? `, ${w.mentee_programme}` : ""}</p>
              {w.topic && <p className="text-[13.5px] text-cx-text-2">Wants help with: {w.topic}</p>}
              {(w.message || w.goals) && <p className="mt-1 whitespace-pre-line text-[14px] text-cx-text-2">{w.message}{w.message && w.goals ? "\n" : ""}{w.goals ? `Goals: ${w.goals}` : ""}</p>}
              <div className="mt-3 flex gap-2">
                <ActionForm action={respondPair}><input type="hidden" name="id" value={w.pair_id} /><input type="hidden" name="accept" value="1" /><Submit className={btnPrimary} pending="…">Accept</Submit></ActionForm>
                <ActionForm action={respondPair}><input type="hidden" name="id" value={w.pair_id} /><input type="hidden" name="accept" value="0" /><Submit className={btnGhost} pending="…">Decline</Submit></ActionForm>
              </div>
            </li>))}</ul>
        </Section>
      )}
      <Section title="Your pairs" flush>
        {myPairs.length ? <ul className="divide-y divide-cx-line">{myPairs.map((x) => (
          <li key={x.pair_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div><Link href={`/mentoring/${x.pair_id}`} className={`${linkCls} text-[15px]`}>{x.other_name}{x.other_batch ? ` (${x.other_batch})` : ""}</Link>
              <p className="text-[13px] text-cx-muted">You are the {x.i_am} · {x.sessions} session{x.sessions === 1 ? "" : "s"}{x.next_session ? ` · next ${fmtWhen(x.next_session)}` : ""}</p></div>
            <Status tone={x.status === "active" ? "ok" : x.status === "requested" ? "warn" : "off"}>{PAIR_LABEL[x.status] ?? x.status}</Status>
          </li>))}</ul> : <Empty>No pairs yet.</Empty>}
      </Section>
      {on && (
        <Section title="Find a mentor">
          <ActionForm action={askForMentor} reset className="grid gap-3 sm:grid-cols-2">
            <div><label className={labelCls} htmlFor="topic">What do you want help with?</label><input id="topic" name="topic" list="topics" required maxLength={120} className={inputCls} /><datalist id="topics">{TOPIC_IDEAS.map((t) => <option key={t} value={t} />)}</datalist></div>
            <div><label className={labelCls} htmlFor="message">A few words about you (optional)</label><input id="message" name="message" maxLength={800} className={inputCls} /></div>
            <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Saving">Ask for suggestions</Submit></div>
          </ActionForm>
          {sugs.map(({ r, list }) => (
            <div key={r.id} className="mt-5 border-t border-cx-line pt-4">
              <div className="flex items-center justify-between gap-3"><h3 className="text-[15px] font-semibold text-cx-text">Suggestions for: {r.topic}</h3>
                <ActionForm action={closeRequest}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="…">Close this request</Submit></ActionForm></div>
              {list.length ? <ul className="mt-2 divide-y divide-cx-line">{list.map((m) => (
                <li key={m.mentor_id} className="py-3">
                  <p className="text-[14.5px] text-cx-text"><span className="font-medium">{m.full_name}</span>{m.batch_year ? ` (${m.batch_year})` : ""}{m.programme ? `, ${m.programme}` : ""}{m.city ? ` · ${m.city}` : ""}</p>
                  {(m.company || m.job_title) && <p className="text-[13px] text-cx-text-2">{[m.job_title, m.company].filter(Boolean).join(" at ")}</p>}
                  <p className="text-[13px] text-cx-muted">Helps with {m.topics.join(", ")}{m.availability ? ` · ${m.availability}` : ""}</p>
                  {m.about && <p className="mt-0.5 text-[13.5px] text-cx-text-2">{m.about}</p>}
                  <ActionForm action={pickMentor} className="mt-2 flex flex-wrap items-center gap-2"><input type="hidden" name="request_id" value={r.id} /><input type="hidden" name="mentor_id" value={m.mentor_id} />
                    <input name="goals" maxLength={1000} placeholder="What would you like from this? (optional)" className={`${inputCls} w-72`} /><Submit className={btnGhost} pending="Sending">Ask {m.full_name.split(" ")[0]}</Submit></ActionForm>
                </li>))}</ul> : <p className="mt-2 text-[13.5px] text-cx-muted">No mentor with room matches this topic yet. Try wider wording, or ask the alumni office.</p>}
            </div>
          ))}
        </Section>
      )}
      {on && (
        <Section title="Be a mentor" desc="Opt in with the topics you can help with. You choose how many people you take on.">
          <ActionForm action={saveMentorProfile} className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><label className={labelCls} htmlFor="mt">Topics (separate with commas)</label><input id="mt" name="topics" defaultValue={(p?.topics ?? []).join(", ")} placeholder="career choices, interview preparation" className={inputCls} /></div>
            <div className="sm:col-span-2"><label className={labelCls} htmlFor="ma">About you as a mentor</label><textarea id="ma" name="about" rows={2} maxLength={600} defaultValue={p?.about ?? ""} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="mv">When you are free</label><input id="mv" name="availability" maxLength={200} defaultValue={p?.availability ?? ""} placeholder="Weekend mornings" className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="mc">People at a time</label><input id="mc" name="capacity" type="number" min={1} max={10} defaultValue={p?.capacity ?? 2} className={inputCls} /></div>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="active" defaultChecked={p?.active ?? true} /> Show me to people looking for a mentor</label>
            <div><Submit className={btnPrimary} pending="Saving">{p ? "Save profile" : "Become a mentor"}</Submit></div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
