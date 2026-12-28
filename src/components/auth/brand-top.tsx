/* eslint-disable @next/next/no-img-element -- static brand wordmark from /public */
import { SchoolEmblem } from "@/components/brand";

// The white side of an institution's sign-in screens. What the person does is always in the exact middle (owner, 28 Dec 2026):
// the top part (logo and name) and the bottom part (CampusTwin) take the same height, whatever is between them.
// The logo is shown as it is, no box or border; no logo yet: just the name.
export function AuthMain({ brand, title, children }: { brand: { logo: string; monogram: string; name: string }; title?: string; children: React.ReactNode }) {
  const name = title ?? brand.name;
  return (
    <main className="flex flex-col items-center px-6 sm:px-12">
      <div className="flex flex-1 basis-0 flex-col items-center gap-2.5 pb-8 pt-10 text-center">
        {brand.logo && <SchoolEmblem size={76} logo={brand.logo} monogram={brand.monogram} name={name} />}
        <b className="text-[20px] font-[680] leading-[26px] tracking-[-0.015em]">{name}</b>
      </div>
      {children}
      <div className="flex flex-1 basis-0 flex-col justify-end pb-6 pt-8">
        <p className="flex items-center justify-center gap-2 text-[12px] font-semibold">Powered by <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="h-4 w-auto" /></p>
      </div>
    </main>
  );
}
