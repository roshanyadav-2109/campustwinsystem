/* eslint-disable @next/next/no-img-element -- static brand wordmark from /public */
import { getBrand } from "@/lib/brand-server";
import { AuthMain } from "@/components/auth/brand-top";
// The frame of the PIN, device, 2-step and set-PIN screens: the same bold look as the sign-in page (owner, 25 Dec 2026).
export async function AuthShell({ title, children, email, wide = false }: { title: string; children: React.ReactNode; email?: string; wide?: boolean }) {
  const brand = await getBrand();
  const body = (
    <>
      {title && <h1 className="text-[32px] font-[650] leading-[38px] tracking-[-0.03em]">{title}</h1>}
      {email && <p className="mt-1.5 text-[15px] font-medium">{email}</p>}
      {children}
      {email && <p className="mt-8 text-[14px]"><a href="/auth/signout" className="font-semibold underline underline-offset-[3px]">Sign out</a></p>}
    </>
  );
  // an institution's account screens (new device, set PIN...): the sign-in page's layout with its drawing below, its name at the
  // top (never a campus: a parent's children may be at different campuses), CampusTwin at the bottom
  if (brand.schoolId && !wide) return (
    <div className="bg-white text-[#17181b] [&_.text-cx-muted]:text-[#17181b] [&_.text-cx-text-2]:text-[#17181b]">
      <AuthMain brand={brand}><div className="w-full max-w-[372px]">{body}</div></AuthMain>
    </div>
  );
  return (
    <div className="flex min-h-dvh flex-col bg-white text-[#17181b] [&_.text-cx-muted]:text-[#17181b] [&_.text-cx-text-2]:text-[#17181b]">
      <header className="px-6 py-6 sm:px-10">
        <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="h-6 w-auto" />
      </header>
      <main className="flex flex-1 justify-center px-6 pb-16 pt-[8vh]">
        <div className={`w-full ${wide ? "max-w-[680px]" : "max-w-[372px]"}`}>{body}</div>
      </main>
    </div>
  );
}
export { inputCls, primaryCls, plainCls } from "./classes";
