// Public event pages: black bar with the institution's name, one centred column. No sign-in needed.
export function EventFrame({ org, children }: { org?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">{org ?? "Eternity"}</span>
        <span className="ml-2 shrink-0 text-[15px] text-white/70">Alumni events</span>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-10 pt-8 sm:pt-[5vh]"><div className="w-full max-w-[640px]">{children}</div></main>
      <footer className="px-4 pb-6 text-center text-[12px] text-cx-faint">Powered by Eternity. Payments go straight to the institution; Eternity never holds your money.</footer>
    </div>
  );
}
