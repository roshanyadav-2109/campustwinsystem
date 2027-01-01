// What waits for this person, as white cards that slide sideways (owner, 1 Jan 2027, after the cards of PhonePe Invest). Every card says the same three
// things in the same three sizes: what it is (large), which one (small, grey), the day or its state (in its colour), and the button for it.
import Link from "@/components/ui/hover-link";
import { btnClass } from "@/ui/parts";
import type { Due } from "../due";

export type Job = { key: string; /** the round sign */ lead: React.ReactNode; title: string; line?: string | null; when?: Due | null; act: string; href: string };
// a list further down this page: a plain link, so the browser opens the fold that holds it
const Go = ({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) => (href.startsWith("#") ? <a className={className} href={href}>{children}</a> : <Link prefetch={false} className={className} href={href}>{children}</Link>);

/** Our picture of a thing on a light ground, for what is not about one subject. */
// eslint-disable-next-line @next/next/no-img-element -- small fixed pictures, already sized
export const Sign = ({ pic }: { pic: string }) => <i aria-hidden className="ph-sign"><img src={`/art/home/${pic}.webp`} alt="" width={30} height={30} /></i>;

export function Waiting({ title, href, jobs }: { title: string; href?: string; jobs: Job[] }) {
  if (!jobs.length) return null;
  return (
    <section className="ph-sec"><header><h2>{title}</h2>{href && <Link prefetch={false} href={href}>See all</Link>}</header>
      <ul className="ph-jobs" data-one={jobs.length === 1 ? "" : undefined}>{jobs.map((j) => (
        <li key={j.key}><Go href={j.href}>
          <span className="ph-job-top">{j.lead}<span><b>{j.title}</b>{j.line && <small>{j.line}</small>}</span></span>
          <span className="ph-job-end">{j.when && <em data-tone={j.when.tone}>{j.when.text}</em>}<span className={btnClass(28, "secondary", "ph-btn")}>{j.act}</span></span>
        </Go></li>
      ))}</ul>
    </section>
  );
}
