import { serviceClient } from "@/lib/service";

// The organisation's public careers pages. Everything shown comes from one database function that
// returns only the open, public posts of the organisation named in the address.
export type Opening = {
  id: number; title: string; department: string | null; location: string | null; type: string; closes_on: string | null;
  description?: string | null; requirements?: string | null;
};
export type CareersPage = {
  org_id: string; name: string; colour: string; has_logo: boolean; logo_version: number; sub: string; intro: string | null; consent: string; openings: Opening[];
};

export async function loadCareers(sub: string, opening?: number): Promise<CareersPage | null> {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(sub)) return null;
  const { data } = await serviceClient("hr").rpc("public_careers", { p_sub: sub, p_opening: opening ?? null });
  return (data as CareersPage | null) ?? null;
}

export function CareersFrame({ page, sub, children }: { page: CareersPage; sub: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-cx-bg">
      <header className="flex h-12 items-center gap-2.5 border-b-[3px] bg-cx-bar px-4 text-white" style={{ borderBottomColor: page.colour }}>
        {page.has_logo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/brand/logo/${sub}?v=${page.logo_version}`} alt="" className="h-7 w-auto max-w-[120px] rounded-[3px] bg-white object-contain p-0.5" />
        )}
        <span className="text-[15px] font-semibold tracking-[-0.01em]">{page.name}</span>
        <span className="ml-auto text-[12.5px] text-white/60">Careers</span>
      </header>
      <main className="mx-auto max-w-[760px] px-4 py-8">{children}</main>
      <footer className="mx-auto max-w-[760px] px-4 pb-8 text-[12px] text-cx-faint">Powered by Eternity</footer>
    </div>
  );
}
