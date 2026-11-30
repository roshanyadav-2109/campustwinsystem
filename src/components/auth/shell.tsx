/* eslint-disable @next/next/no-img-element -- static brand wordmark from /public */
// The plain frame of the 2-step and set-password screens.
export function AuthShell({ title, children, email, wide = false }: { title: string; children: React.ReactNode; email?: string; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col bg-cx-bg">
      <header className="px-6 py-6 sm:px-10">
        <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="h-6 w-auto" />
      </header>
      <main className="flex flex-1 justify-center px-6 pb-16 pt-[8vh]">
        <div className={`w-full ${wide ? "max-w-[680px]" : "max-w-[420px]"}`}>
          <h1 className="text-[28px] font-semibold leading-9 text-cx-text">{title}</h1>
          {email && <p className="mt-1 text-[13px] text-cx-muted">{email}</p>}
          {children}
          {email && <p className="mt-8 text-[13px]"><a href="/auth/signout" className="text-cx-muted underline">Sign out</a></p>}
        </div>
      </main>
    </div>
  );
}
export const inputCls = "h-10 w-full rounded-md border border-cx-line-strong bg-white px-3 text-[14px] text-cx-text placeholder:text-cx-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cx-line-strong";
export const primaryCls = "flex h-10 w-full items-center justify-center rounded-md bg-cx-text text-[14px] font-medium text-white transition-colors hover:bg-black disabled:opacity-60";
export const plainCls = "flex h-10 w-full items-center justify-center rounded-md border border-cx-line-strong bg-white text-[14px] font-medium text-cx-text transition-colors hover:bg-cx-raised disabled:opacity-60";
