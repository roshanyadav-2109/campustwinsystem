/* eslint-disable @next/next/no-img-element -- static brand wordmark from /public */
// The frame of the PIN, device, 2-step and set-PIN screens: the same bold look as the sign-in page (owner, 25 Dec 2026).
export function AuthShell({ title, children, email, wide = false }: { title: string; children: React.ReactNode; email?: string; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col bg-white text-[#17181b] [&_.text-cx-muted]:text-[#17181b] [&_.text-cx-text-2]:text-[#17181b]">
      <header className="px-6 py-6 sm:px-10">
        <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="h-6 w-auto" />
      </header>
      <main className="flex flex-1 justify-center px-6 pb-16 pt-[8vh]">
        <div className={`w-full ${wide ? "max-w-[680px]" : "max-w-[360px]"}`}>
          <h1 className="text-[26px] font-[680] leading-8 tracking-[-0.02em]">{title}</h1>
          {email && <p className="mt-1.5 text-[15px] font-medium">{email}</p>}
          {children}
          {email && <p className="mt-8 text-[14px]"><a href="/auth/signout" className="font-semibold underline underline-offset-[3px]">Sign out</a></p>}
        </div>
      </main>
    </div>
  );
}
export const inputCls = "h-10 w-full rounded-[8px] bg-[#f1f1f1] px-3.5 text-[14px] text-[#17181b] placeholder:text-[#5c5e63] outline-none transition-colors hover:bg-[#e9e9e9] focus:bg-white focus:outline-2 focus:outline-[#17181b]";
export const primaryCls = "flex h-10 w-full items-center justify-center rounded-[8px] bg-[linear-gradient(180deg,#da1b2d,#c60a1c_52%,#b20014)] text-[14px] font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/.42)] transition-[filter] hover:brightness-95 disabled:cursor-wait";
export const plainCls = "flex h-10 w-full items-center justify-center rounded-[8px] border border-[#17181b] bg-white text-[14px] font-semibold text-[#17181b] transition-colors hover:bg-[#f4f4f4] disabled:cursor-wait";
