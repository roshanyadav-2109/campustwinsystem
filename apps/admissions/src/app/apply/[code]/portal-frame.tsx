// The frame and small pieces of the public pages (applicants, families, partners): the institution's name big at the top and one
// column in the middle of a white screen. No Eternity product bar: these people are not office users.
export const field = "edge h-11 w-full rounded-md bg-white px-3 text-[16px] text-cx-text outline-none placeholder:text-cx-faint focus:ring-2 focus:ring-cx-blue/40 disabled:bg-cx-raised [textarea&]:h-auto [textarea&]:py-2.5";
export const label = "mb-1.5 block text-[13.5px] font-medium text-cx-text";
const big = "inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md px-4 text-[15px] font-medium transition-colors disabled:cursor-default disabled:opacity-50 ";
export const bigBtn = big + "bg-[#1f74dd] text-white hover:bg-[#1763c4]";
export const bigGhost = big + "edge bg-white text-cx-text hover:bg-cx-hover";
export const bigDanger = big + "edge bg-white text-cx-bad hover:bg-[#fff1f3]";
export const check = "h-5 w-5 shrink-0 accent-[#1f74dd]";
export const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

export function PortalFrame({ name, title, children, signOut, wide }: { name: string; title?: string; children: React.ReactNode; signOut?: React.ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col bg-white">
      {signOut && <div className="flex justify-end px-3 pt-3">{signOut}</div>}
      <main className={`mx-auto flex w-full flex-1 flex-col justify-center px-4 py-8 ${wide ? "max-w-[720px]" : "max-w-[560px]"}`}>
        <header className="mb-6 text-center">
          <p className="text-[26px] font-semibold leading-tight tracking-[-0.025em] sm:text-[32px]">{name}</p>
          {title && <h1 className="mt-1.5 text-[16px] text-cx-text-2">{title}</h1>}
        </header>
        {children}
      </main>
      <p className="pb-5 text-center text-[12px] text-cx-faint">Eternity Admissions</p>
    </div>
  );
}

const Mark = ({ size }: { size: number }) => <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 6.4l2.4 2.3 4.6-5" /></svg>;

/** How far the person has got: a tick for each step done, the next one in blue. */
export function Steps({ items }: { items: [string, boolean][] }) {
  const next = items.findIndex(([, done]) => !done);
  return (
    <ol className="flex">
      {items.map(([text, done], i) => (
        <li key={text} aria-current={i === next ? "step" : undefined} className="relative flex-1 text-center">
          {i > 0 && <span aria-hidden="true" className={`absolute right-1/2 top-[13px] h-[2px] w-full ${items[i - 1][1] ? "bg-[#16a765]" : "bg-cx-line"}`} />}
          <span className={`relative z-[1] mx-auto flex h-7 w-7 items-center justify-center rounded-full text-[12.5px] font-semibold ${done ? "bg-[#16a765] text-white" : i === next ? "bg-[#1f74dd] text-white" : "edge bg-white text-cx-muted"}`}>{done ? <Mark size={13} /> : i + 1}</span>
          <span className="mt-1.5 block text-[12.5px] text-cx-text-2">{text}</span>
          {done && <span className="sr-only">done</span>}
        </li>
      ))}
    </ol>
  );
}

/** Something has worked: a big green tick and a few words. */
export function Done({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-6 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#16a765] text-white"><Mark size={32} /></span>
      <h2 className="text-[20px] font-semibold tracking-[-0.01em]">{title}</h2>
      {children && <div className="space-y-2 text-[14.5px] leading-6 text-cx-text-2">{children}</div>}
    </div>
  );
}

/** A message that came back from the last step. */
export const Note = ({ children }: { children: React.ReactNode }) => <p role="status" className="rounded-lg bg-[#f1f7ff] px-4 py-3 text-[14px] leading-6 text-cx-text">{children}</p>;
