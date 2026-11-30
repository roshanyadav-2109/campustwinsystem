import { PRODUCT } from "@/lib/auth/product";

// The page frame of the sign-in family: black bar, centred card.
export function AuthFrame({ title, sub, children, wide }: { title: string; sub?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <span className="text-[15px] font-semibold tracking-[-0.01em]">Eternity</span>
        <span className="ml-2 text-[15px] text-white/70">{PRODUCT.name}</span>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-10 pt-[10vh]">
        <div className={`w-full ${wide ? "max-w-[460px]" : "max-w-[380px]"}`}>
          <h1 className="text-[24px] font-semibold leading-8 text-cx-text">{title}</h1>
          {sub && <p className="mb-6 mt-1 text-[14px] leading-6 text-cx-muted">{sub}</p>}
          <div className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">{children}</div>
        </div>
      </main>
    </div>
  );
}
