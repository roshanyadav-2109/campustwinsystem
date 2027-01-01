// What waits for this person (owner, 1 Jan 2027). The most pressing thing is the one premium banner of the page: a deep colour in folds of light,
// a large title and a white button, never a picture in it and never a second one. The others are plain white cards that slide sideways.
import Link from "@/components/ui/hover-link";
import { btnClass } from "@/ui/parts";
import type { Due } from "../due";

export type Job = { key: string; /** the round sign of a white card */ lead: React.ReactNode; title: string; line?: string | null; when?: Due | null; act: string; /** the whole sentence, for the wide button of the banner */ say?: string; href: string };
// a list further down this page: a plain link, so the browser opens the fold that holds it
const Go = ({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) => (href.startsWith("#") ? <a className={className} href={href}>{children}</a> : <Link prefetch={false} className={className} href={href}>{children}</Link>);

/** Our picture of a thing on a light ground, for what is not about one subject. */
// eslint-disable-next-line @next/next/no-img-element -- small fixed pictures, already sized
export const Sign = ({ pic }: { pic: string }) => <i aria-hidden className="ph-sign"><img src={`/art/home/${pic}.webp`} alt="" width={30} height={30} /></i>;

export function Waiting({ title, href, jobs }: { title: string; href?: string; jobs: Job[] }) {
  const [first, ...rest] = jobs;
  if (!first) return null;
  return (
    <section className="ph-sec"><header><h2>{title}</h2>{href && <Link prefetch={false} href={href}>See all</Link>}</header>
      <Go href={first.href} className="ph-hero">
        <span><b>{first.title}</b>{first.line && <small>{first.line}</small>}{first.when && <small className="is-when">{first.when.text}</small>}</span>
        <span className={btnClass(28, "secondary", "ph-btn")}>{first.say ?? first.act}</span>
      </Go>
      {rest.length > 0 && <ul className="ph-jobs" data-one={rest.length === 1 ? "" : undefined}>{rest.map((j) => (
        <li key={j.key}><Go href={j.href}>
          <span className="ph-job-top">{j.lead}<span><b>{j.title}</b>{j.line && <small>{j.line}</small>}</span></span>
          <span className="ph-job-end">{j.when && <em data-tone={j.when.tone}>{j.when.text}</em>}<span className={btnClass(28, "secondary", "ph-btn")}>{j.act}</span></span>
        </Go></li>
      ))}</ul>}
    </section>
  );
}
