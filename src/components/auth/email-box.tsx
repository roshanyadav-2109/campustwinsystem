"use client";
// Whose account this is: the email under the title, with a small pencil. Pressing it goes back to type another email.
// No box around it (owner, 28 Dec 2026).
export function EmailBox({ email, onChange, href }: { email: string; onChange?: () => void; href?: string }) {
  const cls = "group mx-auto mt-1.5 flex min-h-9 w-fit max-w-full items-center gap-1.5 text-[16px] text-[#17181b]";
  const inside = (
    <>
      <span className="min-w-0 truncate">{email}</span>
      <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 opacity-55 transition-opacity group-hover:opacity-100"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z" /></svg>
    </>
  );
  const label = `${email}. Use another email`;
  return href ? <a href={href} aria-label={label} title="Use another email" className={cls}>{inside}</a>
    : <button type="button" onClick={onChange} aria-label={label} title="Use another email" className={cls}>{inside}</button>;
}
