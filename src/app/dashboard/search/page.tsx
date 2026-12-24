import { getDashT } from "@/i18n/server";
import { PageHead } from "@/ui/parts";
import { SearchResults } from "@/components/search-results";
import { searchEverything } from "@/lib/data/search";
import { strParam } from "@/lib/utils";
import { guardTab } from "@/lib/access";

type SP = Promise<Record<string, string | string[] | undefined>>;

// Full results for a top-bar search: every group, more hits per group.
export default async function SearchPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/search");
  if (denied) return denied;
  const sp = await searchParams;
  const { t } = await getDashT();
  const q = (strParam(sp.q) ?? "").trim();
  const groups = q.length >= 2 ? await searchEverything(q, 40) : [];

  return (
    <div>
      <PageHead title={t("x.searchTitle")} />
      {groups.length === 0
        ? <p>{q ? t("x.searchNothing", { q }) : t("transport.noResults")}</p>
        : <><p className="mb-4">Found for “{q}”</p><SearchResults key={q} groups={groups} /></>}
    </div>
  );
}
