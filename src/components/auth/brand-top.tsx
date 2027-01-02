/* eslint-disable @next/next/no-img-element -- pictures already sized (the console makes them small) */
import { SchoolEmblem } from "@/components/brand";
import { BrandMotion } from "@/components/auth/brand-motion";
import { CampusArt } from "@/components/auth/campus-art";
import { brandInk } from "@/lib/brand-ink";

// An institution's sign-in screens (owner, 28 Dec 2026), its colour on the buttons (--auth). On a phone: a white page with its own
// drawing along the bottom on every step until the person is in. On a computer: like our console, a moving side in its colour (or
// its own photo) at the left and no drawing. Small corners, no shadows. What the person does is always in the exact middle: the part above
// (logo, name) and the part below (CampusTwin, then the drawing on the very bottom edge) take the same height; the drawing takes the
// room that is left.
export function AuthMain({ brand, title, photo, children }: { brand: { logo: string; monogram: string; name: string; primaryColor?: string; loginArt?: string }; title?: string; photo?: string; children: React.ReactNode }) {
  const name = title ?? brand.name;
  const ours = name === "CampusTwin";   // the app's own sign-in: our logo once, at the top
  return (
    <div className="bg-white text-[#17181b] lg:grid lg:grid-cols-2" style={{ "--auth": brandInk(brand.primaryColor) } as React.CSSProperties}>
    <aside aria-hidden className="relative hidden overflow-hidden lg:block" style={{ background: brand.primaryColor || "#17181b" }}>
      {photo ? <img src={photo} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <BrandMotion color={brand.primaryColor || "#17181b"} />}
    </aside>
    <main className="ct-light relative isolate flex min-h-dvh flex-col items-center overflow-x-clip">
      <div className="ct-auth-top flex flex-1 basis-0 flex-col items-center gap-2.5 px-6 pb-4 pt-8 text-center sm:pt-10">
        {brand.logo && <SchoolEmblem size={76} logo={brand.logo} monogram={brand.monogram} name={name} />}
        {ours ? <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="mt-2 h-7 w-auto" /> : <b className="text-[18px] font-semibold leading-6 tracking-[-0.01em]">{name}</b>}
      </div>
      <div className="flex w-full justify-center px-6">{children}</div>
      <div className="flex w-full flex-1 basis-0 flex-col justify-end pt-4">
        {!ours && <p className="flex items-center justify-center gap-2 pb-3 lg:pb-6 text-[12px] font-medium">Powered by <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="h-4 w-auto" /></p>}
        {/* its own drawing always runs from edge to edge, never squeezed with white at the sides (owner, 28 Dec 2026) */}
        {brand.loginArt ? <img src={brand.loginArt} alt="" aria-hidden className="block h-auto max-h-[38dvh] w-full object-contain object-bottom mix-blend-multiply lg:hidden" />
          : <div aria-hidden className="relative max-h-[170px] min-h-[56px] w-full flex-1 overflow-hidden lg:hidden"><CampusArt className="absolute bottom-0 left-1/2 h-full w-auto max-w-none -translate-x-1/2" /></div>}
      </div>
    </main>
    </div>
  );
}
