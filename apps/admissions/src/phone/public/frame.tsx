// The public pages on a phone, for someone signed in: the institution's name in a slim bar that stays at the top, then the page.
export function PhoneFrame({ name, title, signOut, children }: { name: string; title?: string; signOut?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-white">
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-cx-line bg-white/95 px-4 py-3">
        <div className="min-w-0"><p className="text-[17px] font-semibold leading-6 tracking-[-0.02em]">{name}</p>{title && <p className="text-[12.5px] text-cx-muted">{title}</p>}</div>
        {signOut}
      </header>
      <main className="space-y-4 px-4 py-4">{children}</main>
      <p className="pb-5 text-center text-[12px] text-cx-faint">Eternity Admissions</p>
    </div>
  );
}
