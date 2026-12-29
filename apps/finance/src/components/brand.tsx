/** The Eternity wordmark with the product's name beside it; no other mark is used as a logo (owner, 28 Dec 2026). */
export function Brand({ white }: { white?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 text-[18px] leading-none tracking-[-0.02em]" aria-label="Eternity Finance">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/brand/eternity-wordmark${white ? "-white" : ""}.png`} alt="" width={81} height={20} className="h-[17px] w-auto sm:h-5" />
      <span className="hidden font-medium sm:inline">Finance</span>
    </span>
  );
}
