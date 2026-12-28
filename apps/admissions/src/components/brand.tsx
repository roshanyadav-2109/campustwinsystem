import { PRODUCT } from "@/lib/auth/product";

/** The Eternity wordmark (public/brand, the company's own drawing) with the product's name beside it. No other mark is used as a logo (owner, 28 Dec 2026). */
export function Brand({ h = 20, white, className, short }: { h?: number; white?: boolean; className?: string; short?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2.5 leading-none tracking-[-0.02em] ${className ?? ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/brand/eternity-wordmark${white ? "-white" : ""}.png`} alt="Eternity" width={Math.round(h * 4.05)} height={h} className={short ? "h-[17px] w-auto sm:h-5" : undefined} style={short ? undefined : { height: h, width: Math.round(h * 4.05) }} />
      <span className={`font-medium ${short ? "hidden sm:inline" : ""}`}>{PRODUCT.name}</span>
    </span>
  );
}
