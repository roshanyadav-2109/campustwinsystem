import Link from "next/link";
import { STAGE_NAME } from "@/lib/leads";
import { Icon } from "@/components/icons";
import { btnPrimary } from "@/components/ui";
import { ActionMark, Dial, Face, Letter, SourceMark, StageChip } from "@/components/dash/marks";
import { BarChart, LineChart, type Series } from "@/components/dash/charts";
import type { Option } from "@/components/picker";
import { FilterBox } from "@/components/dash/filter-box";

export type DashSource = { id: number; kind: string; name: string; leads: number; applied: number; admitted: number };
export type DashLead = { id: number; name: string; programme: string | null; stage: string; source: { kind: string; name: string } | null; owner: string | null; ownerPhoto?: string | null; ago: string };
export type DashCall = { id: number; name: string; programme: string | null; score: number; why: string; act: string };
export type DashFollow = { id: number; name: string; kind: string; text: string; when: string; late: boolean };
export type DashPerson = { id: string; name: string; photo?: string | null; leads: number; applied: number; late: number };
export type Dash = {
  today: number; late: number; unassigned: number;
  /** One more number for this person: leads from other sites to check (head) or own tasks due today. */
  extra?: { n: number; t: string; href: string };
  reached: Record<string, number>;
  sources: DashSource[];
  buckets: string[]; series: { id: number; values: number[] }[];
  latest: DashLead[]; callFirst: DashCall[]; follow: DashFollow[]; people: DashPerson[];
  filters: { name: string; label: string; icon: "attendance" | "classes" | "announcements" | "team"; options: Option[]; value: string }[];
};

const HUES = ["#3b63ea", "#fb4766", "#14b8a6"];
const num = (n: number) => n.toLocaleString("en-IN");
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const more = "inline-flex items-center gap-1 text-[13px] font-medium text-cx-link hover:underline";

function Card({ title, right, className = "", children }: { title: string; right?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section className={`edge flex min-w-0 flex-col rounded-xl bg-white p-5 ${className}`}>
      <div className="mb-3 flex min-h-6 items-center justify-between gap-3"><h2 className="text-[16px] font-semibold tracking-[-0.01em] text-cx-text">{title}</h2>{right}</div>
      {children}
    </section>
  );
}
const All = ({ href }: { href: string }) => <Link href={href} className={more}>View all <Icon name="chevron-right" size={13} /></Link>;
const Nothing = ({ children }: { children: React.ReactNode }) => <p className="flex flex-1 items-center justify-center py-10 text-center text-[13.5px] text-cx-muted">{children}</p>;

const STEPS = ["new", "contacted", "interested", "visited", "applied", "admitted"];
/** The way from enquiry to admission as a funnel: the band is as tall as the share of enquiries that came this far, and the drop between two steps is written on it. */
function Journey({ reached }: { reached: Record<string, number> }) {
  const at = STEPS.map((s) => reached[s] ?? 0), first = Math.max(1, at[0]), H = 132, W = 100, half = (n: number) => Math.max(1.5, (n / first) * (H / 2 - 2));
  const band = (i: number) => { const a = half(at[i]), z = half(at[i + 1] ?? at[i]), x = i * W, m = H / 2, flat = i < STEPS.length - 1 ? 46 : W; return `M${x} ${m - a}H${x + flat}${i < STEPS.length - 1 ? `C${x + 74} ${m - a} ${x + 72} ${m - z} ${x + W} ${m - z}V${m + z}C${x + 72} ${m + z} ${x + 74} ${m + a} ${x + flat} ${m + a}` : `V${m + a}`}H${x}Z`; };
  return (
    <div className="-mx-1 flex flex-1 flex-col justify-center overflow-x-auto px-1"><div className="min-w-[560px]">
      <ol className="grid grid-cols-6">{STEPS.map((s, i) => (
        <li key={s} className={`px-3 ${i ? "border-l border-cx-line" : ""}`}><Link href={`/leads?stage=${s}`} className="block hover:text-cx-link"><span className="block text-[12.5px] text-cx-text-2">{s === "new" ? "Enquiries" : STAGE_NAME[s]}</span><span className="block text-[21px] font-semibold leading-7 tracking-[-0.02em] tabular-nums">{num(at[i])}</span></Link></li>
      ))}</ol>
      <svg viewBox={`0 0 ${W * 6} ${H}`} preserveAspectRatio="none" className="mt-2 block h-[132px] w-full" role="img" aria-label={STEPS.map((s, i) => `${s === "new" ? "Enquiries" : STAGE_NAME[s]} ${at[i]}`).join(", ")}>
        <defs><linearGradient id="fun" gradientUnits="userSpaceOnUse" x1="0" x2={W * 6} y1="0" y2="0"><stop offset="0" stopColor="#1a36a8" /><stop offset="0.5" stopColor="#3f66ec" /><stop offset="1" stopColor="#a9bdfb" /></linearGradient></defs>
        {STEPS.map((s, i) => <path key={s} d={band(i)} fill="url(#fun)" />)}
        {STEPS.slice(1).map((s, i) => <line key={s} x1={(i + 1) * W} x2={(i + 1) * W} y1="0" y2={H} stroke="#e9ebf1" vectorEffect="non-scaling-stroke" />)}
      </svg>
      <ol className="mt-2 grid grid-cols-6 text-[12.5px] tabular-nums">{STEPS.map((s, i) => {
        const lost = i ? at[i - 1] - at[i] : 0;
        return <li key={s} className={`px-3 ${i ? "border-l border-cx-line" : ""}`}><span className="font-semibold">{pct(at[i], first)}%</span>{i > 0 && <span className="flex items-center gap-1 text-cx-text-2">{lost > 0 ? <><Icon name="arrow-down" size={13} className="text-cx-bad" />{num(lost)} dropped</> : "None dropped"}</span>}</li>;
      })}</ol>
    </div></div>
  );
}
/** What is waiting now, as bars on one scale. */
function Waiting({ rows }: { rows: { n: number; t: string; c: string; href: string }[] }) {
  const most = Math.max(1, ...rows.map((r) => r.n));
  return (
    <ul className="flex flex-1 flex-col justify-around gap-4">{rows.map((r) => (
      <li key={r.t}><Link href={r.href} className="group block">
        <span className="flex items-baseline justify-between gap-3"><span className="text-[13px] text-cx-text-2 group-hover:text-cx-link">{r.t}</span><span className="text-[21px] font-semibold leading-7 tracking-[-0.02em] tabular-nums">{num(r.n)}</span></span>
        <span className="mt-1.5 block h-3 rounded-[4px] bg-[#eef1f7]">{r.n > 0 && <span className="block h-full rounded-[4px]" style={{ width: `${Math.max(3, (r.n / most) * 100)}%`, background: r.c }} />}</span>
      </Link></li>
    ))}</ul>
  );
}

export function Dashboard({ d, canAdd, head, year }: { d: Dash; canAdd: boolean; head: boolean; year?: React.ReactNode }) {
  const top = d.sources.slice(0, 3);
  const lines: Series[] = top.map((s, i) => ({ name: s.name, colour: HUES[i], values: d.series.find((m) => m.id === s.id)?.values ?? d.buckets.map(() => 0) }));
  const five = d.sources.slice(0, 5);
  const bars: Series[] = [
    { name: "Enquiries", colour: HUES[0], values: five.map((s) => s.leads) },
    { name: "Applications", colour: HUES[1], values: five.map((s) => s.applied) },
    { name: "Admissions", colour: HUES[2], values: five.map((s) => s.admitted) },
  ];
  const most = Math.max(1, ...d.people.map((p) => p.leads));
  const now = [
    { n: d.today, t: "New today", c: HUES[0], href: "/leads" },
    { n: d.late, t: "Late calls", c: HUES[1], href: "/queue" },
    ...(head ? [{ n: d.unassigned, t: "No counsellor", c: "#f5a524", href: "/leads?owner=none" }] : []),
    ...(d.extra ? [{ ...d.extra, c: "#6d3be8" }] : []),
  ];
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 truncate text-[20px] sm:text-[24px] font-semibold leading-8 tracking-[-0.02em] text-cx-text">Admission dashboard</h1>
        <div className="flex items-center gap-2.5">{year}{canAdd && <Link href="/leads/new" className={`${btnPrimary} `}><Icon name="plus" size={14} />Add enquiry</Link>}</div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap">{d.filters.map((f) => <FilterBox key={f.name} {...f} />)}</div>

      <div className="mt-4 grid gap-4 xl:grid-cols-12">
        <Card title="Lead journey" className="xl:col-span-8"><Journey reached={d.reached} /></Card>
        <Card title="Right now" className="xl:col-span-4">
          <Waiting rows={now} />
        </Card>

        <Card title="Where enquiries come from" className="xl:col-span-7" right={<All href="/reports" />}>
          {d.sources.length === 0 ? <Nothing>No enquiries yet</Nothing> : (
            <div className="-mb-2">
              <table data-plain className="w-full text-[13px]">
                <thead><tr className="bg-[#f4f5fb] text-left text-[12.5px] text-cx-text">
                  <th className="h-10 rounded-l-lg pl-3 font-semibold sm:pl-4">Source</th><th className="px-1.5 text-right font-semibold sm:px-3">Enquiries</th><th className="px-1.5 text-right font-semibold sm:px-3">Applications</th><th className="hidden px-3 text-right font-semibold sm:table-cell">Admissions</th><th className="rounded-r-lg pr-2 text-right font-semibold sm:pr-4">Admitted</th>
                </tr></thead>
                <tbody>{d.sources.slice(0, 6).map((s) => {
                  const p = pct(s.admitted, s.leads);
                  return (
                    <tr key={s.id} className="border-b border-cx-line last:border-0">
                      <td className="h-[46px] pl-3 sm:pl-4"><span className="flex items-center gap-2 sm:gap-3"><SourceMark kind={s.kind} name={s.name} /><span className="truncate">{s.name}</span></span></td>
                      <td className="px-1.5 text-right tabular-nums sm:px-3">{num(s.leads)}</td><td className="px-1.5 text-right tabular-nums sm:px-3">{num(s.applied)}</td><td className="hidden px-3 text-right tabular-nums sm:table-cell">{num(s.admitted)}</td>
                      <td className="pr-2 text-right sm:pr-4"><span className={`inline-flex h-[27px] min-w-[58px] items-center justify-center rounded-md text-[12.5px] font-medium tabular-nums ${p > 0 ? "bg-[#d9f8e8] text-cx-text" : "bg-cx-raised text-cx-muted"}`}>{p}%</span></td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Enquiries over time" className="xl:col-span-5">{lines.length ? <LineChart labels={d.buckets} series={lines} /> : <Nothing>No enquiries yet</Nothing>}</Card>

        <Card title="Latest enquiries" className="xl:col-span-8" right={<All href="/leads" />}>
          {d.latest.length === 0 ? <Nothing>No enquiries yet</Nothing> : (
            <><ul className="-mb-2 divide-y divide-cx-line md:hidden">{d.latest.map((l) => (
              <li key={l.id}><Link href={`/leads/${l.id}`} className="flex items-center gap-3 py-2.5">
                <Letter name={l.name} size={36} />
                <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold">{l.name}</span><span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-cx-text-2">{l.source && <SourceMark kind={l.source.kind} name={l.source.name} size={14} />}<span className="truncate">{l.programme ?? "Programme not chosen"}</span></span></span>
                <StageChip stage={l.stage}>{STAGE_NAME[l.stage]}</StageChip>
              </Link></li>
            ))}</ul>
            <div className="-mx-5 -mb-2 hidden overflow-x-auto px-5 md:block">
              <table data-plain className="w-full min-w-[720px] text-[13px]">
                <thead><tr className="bg-[#f4f5fb] text-left text-[12.5px] text-cx-text">
                  <th className="h-10 rounded-l-lg pl-4 font-semibold">Name</th><th className="px-3 font-semibold">Source</th><th className="px-3 font-semibold">Programme</th><th className="px-3 font-semibold">Stage</th><th className="px-3 font-semibold">Counsellor</th><th className="rounded-r-lg pr-4 text-right font-semibold">Last activity</th>
                </tr></thead>
                <tbody>{d.latest.map((l) => (
                  <tr key={l.id} className="border-b border-cx-line last:border-0 hover:bg-[#fafbff]">
                    <td className="h-[50px] pl-4"><Link href={`/leads/${l.id}`} className="flex items-center gap-3 font-medium hover:text-cx-link"><Letter name={l.name} />{l.name}</Link></td>
                    <td className="px-3">{l.source ? <span className="flex items-center gap-2.5"><SourceMark kind={l.source.kind} name={l.source.name} />{l.source.name}</span> : <span className="text-cx-muted">Not set</span>}</td>
                    <td className="px-3">{l.programme ?? <span className="text-cx-muted">Not chosen</span>}</td>
                    <td className="px-3"><StageChip stage={l.stage}>{STAGE_NAME[l.stage]}</StageChip></td>
                    <td className="px-3">{l.owner ? <span className="flex items-center gap-2.5"><Face name={l.owner} photo={l.ownerPhoto} />{l.owner}</span> : <span className="text-cx-muted">Nobody yet</span>}</td>
                    <td className="whitespace-nowrap pr-4 text-right text-cx-muted">{l.ago}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div></>
          )}
        </Card>
        <Card title="Call first" className="xl:col-span-4">
          {d.callFirst.length === 0 ? <Nothing>Nobody is waiting for a call</Nothing> : (
            <ul className="-mb-2 flex-1 divide-y divide-cx-line">
              {d.callFirst.map((c) => (
                <li key={c.id} className="py-3 first:pt-0">
                  <Link href={`/leads/${c.id}`} className="group flex items-center gap-3">
                    <Letter name={c.name} size={38} />
                    <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold group-hover:text-cx-link">{c.name}</span><span className="block truncate text-[12.5px] text-cx-text-2">{c.why}</span></span>
                    <Dial value={c.score} />
                  </Link>
                  <p className="mt-2 flex items-center gap-2 rounded-lg bg-[#eaeffe] px-3 py-2 text-[12.5px] font-medium text-cx-text"><SourceMark kind="phone" size={14} />{c.act}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Enquiry to admission" className="xl:col-span-5">{five.length ? <BarChart labels={five.map((s) => s.name)} series={bars} /> : <Nothing>No enquiries yet</Nothing>}</Card>
        <Card title="Follow-ups" className="xl:col-span-4" right={<All href="/queue" />}>
          {d.follow.length === 0 ? <Nothing>Nothing due</Nothing> : (
            <ul className="-mb-2 flex-1 divide-y divide-cx-line">
              {d.follow.map((f) => (
                <li key={f.id}><Link href={`/leads/${f.id}`} className="group flex items-center gap-3 py-2.5">
                  <ActionMark kind={f.kind} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold group-hover:text-cx-link">{f.name}</span><span className="block truncate text-[12.5px] text-cx-text-2">{f.text}</span></span>
                  <span className={`shrink-0 text-[12.5px] ${f.late ? "font-medium text-cx-bad" : "text-cx-muted"}`}>{f.when}</span>
                </Link></li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Counsellors" className="xl:col-span-3">
          {d.people.length === 0 ? <Nothing>No counsellors yet</Nothing> : (
            <ul className="flex flex-1 flex-col gap-5">
              {d.people.slice(0, 5).map((p) => (
                <li key={p.id} className="flex items-center gap-3">
                  <Face name={p.name} photo={p.photo} size={34} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2 text-[13px]"><span className="truncate font-medium">{p.name}</span><span className="shrink-0 tabular-nums"><b className="font-semibold">{num(p.applied)}</b><span className="text-cx-muted"> of {num(p.leads)} applied</span></span></span>
                    <span aria-hidden="true" className="mt-1.5 block h-[7px] rounded-full bg-[#dfe9f7]" style={{ width: `${Math.max(30, (p.leads / most) * 100)}%` }}><span className="block h-full rounded-full bg-cx-blue" style={{ width: `${pct(p.applied, p.leads)}%` }} /></span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
