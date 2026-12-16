// The applicant portal's page frame: the institution's name, no Eternity product bar (applicants are not office users).
export function PortalFrame({ name, children, signOut }: { name: string; children: React.ReactNode; signOut?: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-cx-side">
      <header className="border-b border-cx-line bg-cx-card">
        <div className="mx-auto flex max-w-[860px] items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0"><p className="text-[12px] text-cx-muted">Admissions</p><p className="truncate text-[16px] font-semibold text-cx-text">{name}</p></div>
          {signOut}
        </div>
      </header>
      <main className="mx-auto w-full max-w-[860px] px-4 py-8">{children}</main>
      <p className="pb-6 text-center text-[12px] text-cx-faint">Eternity Admissions</p>
    </div>
  );
}
