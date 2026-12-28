import { SchoolEmblem } from "@/components/brand";

// The institution at the top of its sign-in screens: its logo as it is, no box or border around it (owner, 28 Dec 2026), and its
// name. Never a campus: a parent's children may be at different campuses. No logo yet: just the name.
export function BrandTop({ brand }: { brand: { logo: string; monogram: string; name: string } }) {
  return (
    <div className="absolute inset-x-0 top-10 flex flex-col items-center gap-2.5 px-6 text-center">
      {brand.logo && <SchoolEmblem size={76} logo={brand.logo} monogram={brand.monogram} name={brand.name} />}
      <b className="text-[20px] font-[680] leading-[26px] tracking-[-0.015em]">{brand.name}</b>
    </div>
  );
}
