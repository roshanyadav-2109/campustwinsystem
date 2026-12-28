/* eslint-disable @next/next/no-img-element -- pictures already sized (the console makes them small) */
import { SchoolEmblem } from "@/components/brand";
import { CampusArt } from "@/components/auth/campus-art";
import { brandInk } from "@/lib/brand-ink";

// An institution's sign-in screens (owner, 28 Dec 2026): a white page, its colour on the buttons (--auth), and its own drawing
// along the bottom on every step until the person is in. What the person does is always in the exact middle: the part above
// (logo, name) and the part below (drawing, CampusTwin) take the same height; the drawing takes the room that is left.
export function AuthMain({ brand, title, children }: { brand: { logo: string; monogram: string; name: string; primaryColor?: string; loginArt?: string }; title?: string; children: React.ReactNode }) {
  const name = title ?? brand.name;
  const art = "absolute bottom-0 left-1/2 h-full w-auto max-w-none -translate-x-1/2";
  return (
    <main className="ct-light relative isolate flex min-h-dvh flex-col items-center overflow-x-clip" style={{ "--auth": brandInk(brand.primaryColor) } as React.CSSProperties}>
      <div className="ct-auth-top flex flex-1 basis-0 flex-col items-center gap-2.5 px-6 pb-4 pt-8 text-center sm:pt-10">
        {brand.logo && <SchoolEmblem size={76} logo={brand.logo} monogram={brand.monogram} name={name} />}
        <b className="text-[18px] font-semibold leading-6 tracking-[-0.01em]">{name}</b>
      </div>
      <div className="flex w-full justify-center px-6">{children}</div>
      <div className="flex w-full flex-1 basis-0 flex-col justify-end pt-7 lg:pt-12">
        <div aria-hidden className="relative max-h-[150px] min-h-[56px] w-full flex-1 overflow-hidden lg:max-h-[210px]">
          {brand.loginArt ? <img src={brand.loginArt} alt="" className={`${art} mix-blend-multiply`} /> : <CampusArt className={art} />}
        </div>
        <p className="flex items-center justify-center gap-2 border-t border-[color-mix(in_srgb,var(--auth)_45%,white)] py-3 text-[12px] font-medium">Powered by <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="h-4 w-auto" /></p>
      </div>
    </main>
  );
}
