/* eslint-disable @next/next/no-img-element -- static brand wordmark from /public */
import { getBrand } from "@/lib/brand-server";
import { SchoolEmblem } from "@/components/brand";
// The frame of the PIN, device, 2-step and set-PIN screens: the same bold look as the sign-in page (owner, 25 Dec 2026).
export async function AuthShell({ title, children, email, wide = false }: { title: string; children: React.ReactNode; email?: string; wide?: boolean }) {
  const brand = await getBrand();
  const body = (
    <>
      {title && <h1 className="text-[26px] font-[680] leading-8 tracking-[-0.02em]">{title}</h1>}
      {email && <p className="mt-1.5 text-[15px] font-medium">{email}</p>}
      {children}
      {email && <p className="mt-8 text-[14px]"><a href="/auth/signout" className="font-semibold underline underline-offset-[3px]">Sign out</a></p>}
    </>
  );
  // an institution's account screens (new device, set PIN...): the sign-in page's layout, its colour at the left, its name at the
  // top (never a campus: a parent's children may be at different campuses), CampusTwin at the bottom
  if (brand.schoolId && !wide) return (
    <div className="grid min-h-dvh bg-white text-[#17181b] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] [&_.text-cx-muted]:text-[#17181b] [&_.text-cx-text-2]:text-[#17181b]">
      <aside aria-hidden className="min-h-[140px] lg:min-h-dvh" style={{ background: brand.primaryColor || "#17181b" }} />
      <main className="relative flex min-h-[640px] flex-col items-center justify-center px-6 pb-20 pt-[150px] sm:px-12">
        <div className="absolute inset-x-0 top-10 flex flex-col items-center gap-2.5 px-6 text-center">
          <span className="flex h-[60px] w-[60px] items-center justify-center overflow-hidden rounded-[14px] border-[1.5px] border-[#17181b] bg-white">
            <SchoolEmblem size={50} logo={brand.logo || undefined} monogram={brand.monogram} name={brand.name} />
          </span>
          <b className="text-[20px] font-[680] leading-[26px] tracking-[-0.015em]">{brand.name}</b>
        </div>
        <div className="w-full max-w-[360px]">{body}</div>
        <p className="absolute inset-x-0 bottom-6 flex items-center justify-center gap-2 text-[12px] font-semibold">Powered by <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="h-4 w-auto" /></p>
      </main>
    </div>
  );
  return (
    <div className="flex min-h-dvh flex-col bg-white text-[#17181b] [&_.text-cx-muted]:text-[#17181b] [&_.text-cx-text-2]:text-[#17181b]">
      <header className="px-6 py-6 sm:px-10">
        <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="h-6 w-auto" />
      </header>
      <main className="flex flex-1 justify-center px-6 pb-16 pt-[8vh]">
        <div className={`w-full ${wide ? "max-w-[680px]" : "max-w-[360px]"}`}>{body}</div>
      </main>
    </div>
  );
}
export { inputCls, primaryCls, plainCls } from "./classes";
