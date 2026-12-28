"use client";
// Whose account this is: the first letter, the email and a pencil. Pressing it goes back to type another email.
export function EmailBox({ email, onChange, href }: { email: string; onChange?: () => void; href?: string }) {
  const cls = "mx-auto mt-4 flex h-12 w-full items-center gap-3 rounded-[8px] border border-[#d5d8de] bg-white px-3 text-left text-[#17181b] transition-colors hover:border-[#17181b]";
  const inside = (
    <>
      <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#17181b] text-[13px] font-semibold uppercase text-white">{email.trim()[0]}</span>
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{email}</span>
      <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>
    </>
  );
  const label = `${email}. Use another email`;
  return href ? <a href={href} aria-label={label} title="Use another email" className={cls}>{inside}</a>
    : <button type="button" onClick={onChange} aria-label={label} title="Use another email" className={cls}>{inside}</button>;
}
