"use client";
// Insights (design views "insights", "myinsights" and "me"). Each screen is one read (0815); the browser draws the charts.
// Staff see a space they teach (moderators: all spaces); students see only their own numbers and their own rank.
import { useEffect, useState } from "react";
import { Ic } from "@/components/talk/icons";
import { Av, Chg, Empty, MsgBox, ago, day, delta, spaceColor, useToast } from "@/components/talk/ui";
import { DotMatrix, HBars, LineChart, PxBars, PxCompare, PxHBars, RankRow, Tile, Waffle } from "@/components/talk/charts";
import { L, useTalk } from "@/components/talk/app";
import { insights, myInsights, nudge, type Json, type Range } from "@/lib/talk-live";

const RANGES: [Range, string][] = [["week", "7 days"], ["month", "30 days"], ["semester", "This semester"]];
const since = (r: Range) => (r === "week" ? "vs last 7 days" : r === "month" ? "vs last 30 days" : "vs the period before");
const wk = (iso: string) => day(iso);
const h1 = (v: number | null | undefined) => (v == null ? "—" : `${Number(v).toFixed(v % 1 ? 1 : 0)} h`);
function RangeSeg({ range, setRange }: { range: Range; setRange: (r: Range) => void }) {
  return (
    <div className="tkseg" role="group" aria-label="Range" style={{ gridTemplateColumns: "repeat(3,max-content)" }}>
      <i style={{ display: "none" }} />
      {RANGES.map(([k, l]) => <button key={k} className={range === k ? "sel" : ""} style={range === k ? { background: "#f1f1f1", color: "#0f0f0f" } : undefined} onClick={() => setRange(k)}>{l}</button>)}
    </div>
  );
}
const D = (now: number | null | undefined, before: number | null | undefined, r: Range, unit = "", digits = 0, downIsGood = false) =>
  <><Chg t={delta(now, before, unit, digits)} downIsGood={downIsGood} /> {since(r)}</>;

/* ---------- staff ---------- */
export function InsightsScreen() {
  const { spaces, home } = useTalk();
  const mod = home.me.moderator || home.me.admin;
  const mine = spaces.filter((s) => (s.state === "current" || s.state === "mod") && s.kind !== "campus");
  // the first course taught (or class) once the spaces have loaded; a choice in the menu wins
  const [picked, setRoom] = useState<number | null | undefined>(undefined);
  const room = picked !== undefined ? picked : mine.find((s) => s.kind === "course")?.id ?? mine[0]?.id ?? null;
  const [range, setRange] = useState<Range>("month");
  const scope = room ?? (mod ? null : undefined);
  const key = `${scope}-${range}`;
  const [res, setRes] = useState<{ key: string; d?: Json; err?: string } | null>(null);
  useEffect(() => {
    if (scope === undefined) return;
    insights(scope, range).then((r) => setRes(r.ok ? { key: `${scope}-${range}`, d: r.data } : { key: `${scope}-${range}`, err: r.error }));
  }, [scope, range]);
  const d = res?.key === key ? res.d ?? null : null, err = res?.key === key ? res.err ?? null : null;
  return (
    <div className="in ins">
      <div className="ins-top" style={{ justifyContent: "flex-end" }}>
        <h1 className="sr-only">Insights</h1>
        {(mine.length > 0 || mod) && (
          <select className="field" style={{ width: "auto" }} aria-label="Space" value={room ?? ""} onChange={(e) => setRoom(e.target.value ? Number(e.target.value) : null)}>
            {mine.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            {mod && <option value="">All spaces (moderator)</option>}
          </select>
        )}
        <RangeSeg range={range} setRange={setRange} />
      </div>
      {scope === undefined ? <Empty t="Insights appear for the classes and courses you teach." />
        : err ? <MsgBox type="err" lead="Couldn’t load." detail={err} />
        : !d ? <div className="tiles">{[0, 1, 2, 3].map((i) => <div key={i} className="tile"><div className="skel" style={{ height: 52 }} /></div>)}</div>
        : room != null ? <SpaceInsights d={d} range={range} room={room} /> : <AllInsights d={d} range={range} />}
    </div>
  );
}
function SpaceInsights({ d, range, room }: { d: Json; range: Range; room: number }) {
  const t = d.tiles;
  const waiting: { id: number; title: string; hours: number }[] = d.waiting;
  const weeks: { week: string; v: number | null }[] = d.first_weekly;
  const per: { week: string; n: number }[] = d.per_week;
  const helpers: { rank: number; name: string; hidden: boolean; detail: string | null; points: number; move: number | null; me: boolean }[] = d.helpers ?? [];
  const oldest = waiting[0]?.hours;
  return (
    <>
      <div className="tiles">
        <Tile k="Waiting for an answer" v={t.waiting} change={D(t.waiting, t.waiting_prev, range, "", 0, true)} pct={Math.min(100, (t.waiting / Math.max(1, t.asked)) * 100)} />
        <Tile k="Typical first answer" v={h1(t.median)} change={D(t.median, t.median_prev, range, " h", 1, true)} pct={Math.min(100, ((t.median ?? 0) / 24) * 100)} />
        <Tile k="Solved" v={t.solved == null ? "—" : `${t.solved}%`} change={D(t.solved, t.solved_prev, range, " pts")} pct={t.solved ?? 0} />
        <Tile k="Questions asked" v={t.asked} change={D(t.asked, t.asked_prev, range)} pct={Math.min(100, (t.asked / Math.max(1, t.asked, t.asked_prev)) * 100)} />
      </div>
      <div className="charts">
        <section className="chart"><h3>Questions waiting for an answer</h3>
          <p className="find">{waiting.length ? <><b>{t.waiting} waiting.</b> The oldest has waited {oldest} hours.</> : "Nothing is waiting."}</p>
          <HBars rows={waiting.map((w) => ({ name: w.title, n: w.hours }))} accent={(r) => r.n >= 24} unit=" h" />
          {waiting.length > 0 && <L to="/w" className="btn sm more"><Ic k="reply" s={16} />Answer them</L>}
        </section>
        <section className="chart"><h3>Time to first answer</h3><p className="find"><b>Typical wait, week by week.</b> Hours from a question to its first answer.</p>
          <LineChart vals={weeks.map((w) => w.v)} labels={weeks.map((w) => wk(w.week))} unit=" h" fmt={(v) => (+v).toFixed(v % 1 ? 1 : 0)} />
        </section>
        <section className="chart wide"><h3>Questions solved</h3><p className="find">In this period. <b>{d.within_day ?? 0}% got an answer within a day.</b></p>
          <div className="waffle-row">
            <Waffle pct={t.solved ?? 0} /><div><div className="big">{t.solved ?? 0}%</div><div className="lbl">solved</div></div>
            <Waffle pct={d.within_day ?? 0} /><div><div className="big">{d.within_day ?? 0}%</div><div className="lbl">answered within a day</div></div>
          </div>
        </section>
        <section className="chart wide"><h3>Questions per week</h3><p className="find">Questions asked each week this semester.</p>
          <PxBars vals={per.map((w) => w.n)} labels={per.map((w) => wk(w.week))} />
        </section>
        <section className="chart"><h3>Top student helpers</h3><p className="find">This month, by helpful answers.</p>
          {helpers.length ? helpers.slice(0, 5).map((r, i) => <RankRow key={i} {...r} mine={r.me} mx={helpers[0].points} />) : <p className="sec" style={{ margin: 0 }}>No helpers yet.</p>}
          <L to={`/s/${room}#rankings`} className="btn sm more"><Ic k="open" s={16} />Full ranking</L>
        </section>
        <section className="chart"><h3>When students ask</h3><p className="find">Questions by day and hour this semester.</p><DotMatrix grid={d.when} /></section>
      </div>
    </>
  );
}
function AllInsights({ d, range }: { d: Json; range: Range }) {
  const t = d.tiles;
  const days: { day: string; n: number }[] = d.per_day, per: { week: string; n: number }[] = d.per_week;
  const reports: { id: number; title: string; category: string; at: string }[] = d.reports_list;
  const helpers: { name: string; n: number }[] = d.helpers;
  return (
    <>
      <div className="tiles">
        <Tile k="Topics" v={t.topics} change={D(t.topics, t.topics_prev, range)} />
        <Tile k="Answered within 48 h" v={t.answered48 == null ? "—" : `${t.answered48}%`} change={D(t.answered48, t.answered48_prev, range, " pts")} />
        <Tile k="Unanswered over 48 h" v={t.unanswered48} change={D(t.unanswered48, t.unanswered48_prev, range, "", 0, true)} />
        <Tile k="Reports waiting" v={t.reports} change={<><Chg t={t.reports_day ? `+${t.reports_day}` : "0"} downIsGood /> since yesterday</>} />
      </div>
      <div className="charts">
        <section className="chart wide"><h3>Posts and replies per day</h3><p className="find">The last 30 days.</p>
          <LineChart vals={days.map((x) => x.n)} labels={days.map((x) => wk(x.day))} h={160} /></section>
        <section className="chart wide"><h3>Posts per week across all spaces</h3><p className="find">This semester.</p>
          <PxBars vals={per.map((w) => w.n)} labels={per.map((w) => wk(w.week))} /></section>
        <section className="chart"><h3>Busiest categories</h3><p className="find">Topics in the last 30 days.</p>
          {d.busiest.length ? <PxHBars rows={d.busiest} hiFirst /> : <p className="sec" style={{ margin: 0 }}>No topics yet.</p>}</section>
        <section className="chart"><h3>Unanswered over 48 hours, by category</h3><p className="find"><b>{t.unanswered48} topics</b> have had no reply for two days.</p>
          <HBars rows={d.unanswered_by} accent={() => true} /><L to="/" className="btn sm more"><Ic k="open" s={16} />Open the list</L></section>
        <section className="chart"><h3>Reports waiting</h3><p className="find"><b>{t.reports} report{t.reports === 1 ? "" : "s"}</b>{reports[0] ? `, the oldest from ${ago(reports[0].at)} ago.` : "."}</p>
          {reports.map((r) => (
            <L key={r.id} to={{ v: "topic", id: r.id }} className="witem" style={{ gridTemplateColumns: "20px minmax(0,1fr) auto", padding: "12px 0", gap: 12 }}>
              <Ic k="flag" s={18} /><span><span className="nm" style={{ font: "500 var(--fs14)" }}>{r.title}</span><span className="ln" style={{ display: "block" }}>{r.category}</span></span><span className="ln">{ago(r.at)}</span>
            </L>))}</section>
        <section className="chart"><h3>Top helpers</h3><p className="find">Accepted answers in the last 30 days.</p>
          {helpers.map((h, i) => (
            <div key={i} className="rank" data-tip={`${h.n} accepted answers|${h.name}`}>
              <span className="pos">{i + 1}</span>{h.name === "Hidden" ? <span className="av rk-hidden" style={{ width: 32, height: 32, fontSize: 13 }}>?</span> : <Av n={h.name} s={32} />}
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.name}</span>
              <span><span className="bar" style={{ display: "block", width: `${((h.n / Math.max(1, helpers[0].n)) * 100).toFixed(0)}%` }} /></span><span className="num">{h.n}</span>
            </div>))}</section>
      </div>
    </>
  );
}

/* ---------- a student's own ---------- */
export function MyInsightsScreen() {
  const toast = useToast();
  const [range, setRange] = useState<Range>("month");
  const [res, setRes] = useState<{ range: Range; d: Json } | null>(null);
  const [nudged, setNudged] = useState<Record<number, boolean>>({});
  useEffect(() => { myInsights(range).then((r) => r.ok && setRes({ range, d: r.data })); }, [range]);
  const d = res?.range === range ? res.d : null;
  if (!d) return <div className="in ins"><div className="ins-top" style={{ justifyContent: "flex-end" }}><h1 className="sr-only">Insights</h1><RangeSeg range={range} setRange={setRange} /></div></div>;
  const t = d.tiles;
  const weeks: { week: string; v: number | null }[] = d.first_weekly, per: { week: string; n: number }[] = d.per_week;
  const ranks: { id: number; name: string; kind: string; rank: number; of: number; points: number }[] = d.ranks;
  const unanswered: { id: number; title: string; space: string; hours: number; nudged: boolean }[] = d.unanswered;
  const best = [...ranks].sort((a, b) => a.rank - b.rank)[0];
  const mx = Math.max(t.asked, t.answers, t.solutions, t.likes, 1);
  return (
    <div className="in ins">
      <div className="ins-top" style={{ justifyContent: "flex-end" }}><h1 className="sr-only">Insights</h1><RangeSeg range={range} setRange={setRange} /></div>
      <div className="tiles">
        <Tile k="Questions asked" v={t.asked} change={D(t.asked, t.asked_prev, range)} pct={(t.asked / mx) * 100} />
        <Tile k="Answers given" v={t.answers} change={D(t.answers, t.answers_prev, range)} pct={(t.answers / mx) * 100} />
        <Tile k="Solutions accepted" v={t.solutions} change={D(t.solutions, t.solutions_prev, range)} pct={(t.solutions / mx) * 100} />
        <Tile k="Likes received" v={t.likes} change={D(t.likes, t.likes_prev, range)} pct={(t.likes / mx) * 100} />
      </div>
      <div className="charts">
        <section className="chart"><h3>How fast my questions get answered</h3><p className="find"><b>Typical wait, week by week.</b> Hours to a first answer.</p>
          <LineChart vals={weeks.map((w) => w.v)} labels={weeks.map((w) => wk(w.week))} unit=" h" fmt={(v) => (+v).toFixed(v % 1 ? 1 : 0)} /></section>
        <section className="chart"><h3>My questions by space</h3><p className="find">This semester.</p>
          {d.by_space.length ? <PxHBars rows={d.by_space.map((s: { name: string; n: number; kind: string }) => ({ name: s.name, n: s.n, c: s.kind === "category" ? undefined : spaceColor(s.kind) }))} cols={30} hiFirst />
            : <p className="sec" style={{ margin: 0 }}>No questions yet this semester.</p>}</section>
        <section className="chart"><h3>This week and last week</h3><p className="find"><b>{d.this_week} post{d.this_week === 1 ? "" : "s"} this week,</b> {Math.abs(d.this_week - d.last_week)} {d.this_week >= d.last_week ? "more" : "fewer"} than last week.</p>
          <PxCompare a={d.this_week} b={d.last_week} /></section>
        <section className="chart wide"><h3>My rank in each space</h3><p className="find">From helpful answers this month.{best && <b> Your best: #{best.rank} in {best.name}.</b>}</p>
          {ranks.length === 0 ? <p className="sec" style={{ margin: 0 }}>Answer a question in one of your spaces to get a rank.</p> : ranks.map((r) => (
            <L key={r.id} to={`/s/${r.id}#rankings`} className="srow" style={{ padding: "12px 0", borderTop: "1px solid var(--line)" }}>
              <div className="sl"><b style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="sq" style={{ background: spaceColor(r.kind) }} />{r.name}</b><span>{r.points} points</span></div>
              <div className="sc" style={{ alignItems: "baseline", gap: 6 }}><span style={{ font: "700 var(--fs20)" }}>#{r.rank}</span><span className="sec" style={{ font: "var(--fs13)" }}>of {Number(r.of).toLocaleString("en-IN")}</span></div>
            </L>))}</section>
        <section className="chart wide"><h3>My questions without an answer</h3><p className="find"><b>{unanswered.length} waiting.</b> A nudge brings a question back to the top, once.</p>
          {unanswered.map((q) => (
            <div key={q.id} className="srow" style={{ padding: "12px 0", borderTop: "1px solid var(--line)" }}>
              <div className="sl"><b><L to={{ v: "topic", id: q.id }}>{q.title}</L></b><span>{q.space} · waiting {q.hours} h</span></div>
              <div className="sc">{q.nudged || nudged[q.id] ? <span className="sec" style={{ font: "var(--fs13)" }}>Nudged</span>
                : <button className="btn sm" onClick={async () => { const r = await nudge(q.id); if (!r.ok) { toast(r.error, { type: "err" }); return; } setNudged({ ...nudged, [q.id]: true }); toast(`Nudged. It is back at the top of ${q.space}.`, { type: "info" }); }}>
                  <Ic k="bell" s={16} />Nudge</button>}</div>
            </div>))}</section>
        <section className="chart wide" id="mygrid"><h3>My activity this semester</h3><p className="find">Posts per week.</p>
          <PxBars vals={per.map((w) => w.n)} labels={per.map((w) => wk(w.week))} /></section>
      </div>
    </div>
  );
}

/* ---------- profile and stats ---------- */
export function MeScreen() {
  const { person, staff, campusName } = useTalk();
  const [d, setD] = useState<Json | null>(null);
  useEffect(() => { myInsights("month").then((r) => r.ok && setD(r.data)); }, []);
  const t = d?.tiles;
  const w12: { week: string; n: number }[] = d?.weekly12 ?? [], per: { week: string; n: number }[] = d?.per_week ?? [];
  const mxw = Math.max(1, ...w12.map((x) => x.n));
  return (
    <div className="in ins" style={{ maxWidth: 840 }}>
      <div style={{ display: "flex", gap: 16, alignItems: "center", marginBottom: 24 }}>
        <Av n={person} s={64} /><div><h1 className="page">{person}</h1><div className="sec">{staff ? "Staff" : "Student"} · {campusName}</div></div>
      </div>
      {!t ? null : (
        <>
          <div className="tiles">
            <Tile k="Topics" v={t.topics_all} change={<><Chg t={t.asked ? `+${t.asked}` : "0"} /> this month</>} />
            <Tile k="Replies" v={t.replies_all} change={<><Chg t={t.answers ? `+${t.answers}` : "0"} /> this month</>} />
            <Tile k="Solutions" v={t.solutions_all} change={<><Chg t={t.solutions ? `+${t.solutions}` : "0"} /> this month</>} />
            <Tile k="Likes received" v={t.likes_all} change={<><Chg t={t.likes ? `+${t.likes}` : "0"} /> this month</>} />
          </div>
          <div className="charts">
            <section className="chart wide"><h3>Your posts, last 12 weeks</h3><p className="find">Topics and replies each week.</p>
              <svg className="c" viewBox="0 0 600 96" role="img" aria-label="Posts per week">
                {w12.map((x, i) => { const hgt = Math.max(2, (x.n / mxw) * 63);
                  return <g key={i}><rect x={8 + i * 49} y={76 - hgt} width="37" height={hgt} rx="1" fill={i === 11 ? "#3ea6ff" : "var(--ch-grey)"} data-tip={`${x.n} posts|week of ${wk(x.week)}`} />
                    {(i % 3 === 0 || i === 11) && <text x={26 + i * 49} y="92" textAnchor="middle" fill="var(--ch-axis)" fontSize="13">{wk(x.week)}</text>}</g>; })}
                {w12.length > 0 && <text x="590" y={76 - (w12[11].n / mxw) * 63 - 6} textAnchor="end" fill="var(--ink)" fontSize="14" fontWeight="600">{w12[11].n} this week</text>}
              </svg></section>
            <section className="chart wide"><h3>Your activity this semester</h3><p className="find">Posts per week.</p><PxBars vals={per.map((x) => x.n)} labels={per.map((x) => wk(x.week))} /></section>
            <section className="chart"><h3>This week and last week</h3><p className="find"><b>{d!.this_week} posts this week.</b></p><PxCompare a={d!.this_week} b={d!.last_week} /></section>
            <section className="chart"><h3>Where you post</h3><p className="find">Questions by space this semester.</p>
              <HBars rows={d!.by_space.map((s: { name: string; n: number; kind: string }) => ({ name: s.name, n: s.n, c: s.kind === "category" ? undefined : spaceColor(s.kind) }))} /></section>
          </div>
        </>
      )}
    </div>
  );
}
