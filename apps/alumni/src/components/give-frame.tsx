import { PRODUCT } from "@/lib/auth/product";

// Public pages of the giving package (campaign page, payment steps): black bar, one centred column. No sign-in needed.
export function GiveFrame({ org, children, wide }: { org?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">{org ?? "Eternity"}</span>
        <span className="ml-2 shrink-0 text-[15px] text-white/70">{org ? "Giving" : PRODUCT.name}</span>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-10 pt-8 sm:pt-[6vh]">
        <div className={`w-full ${wide ? "max-w-[680px]" : "max-w-[440px]"}`}>{children}</div>
      </main>
      <footer className="px-4 pb-6 text-center text-[12px] text-cx-faint">Powered by Eternity. Payments go straight to the institution; Eternity never holds your money.</footer>
    </div>
  );
}
