import { MarkBar } from "@/components/desk-mark";

// The page frame of the sign-in family: white bar, centred card.
export function AuthFrame({ title, sub, children, wide }: { title: string; sub?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <MarkBar />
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
