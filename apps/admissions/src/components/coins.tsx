/** A gold coin for tokens (star) or money (₹), or a green note for money spent. */
export function Coin({ kind, size = 32 }: { kind: "token" | "rupee" | "note"; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/coins/${kind}.svg`} alt="" width={size} height={size} className="shrink-0" />;
}
/** The coin with a white capsule coming out from behind it on the right. */
export function CoinPill({ kind, children }: { kind: "token" | "rupee"; children: React.ReactNode }) {
  return (
    <span className="relative inline-flex h-[30px] items-center rounded-full bg-white pl-[38px] pr-3.5 text-[13.5px] font-semibold tabular-nums tracking-[-0.01em] text-[#14161f]">
      <span className="absolute -left-0.5 top-1/2 flex -translate-y-1/2 drop-shadow-[0_1px_2px_rgb(90_50_0/0.35)]"><Coin kind={kind} size={36} /></span>{children}
    </span>
  );
}
/** The large gold coin on the balance: real metal, turns once every few seconds (36 pictures in one strip). */
export function TurningCoin({ size }: { size: number }) {
  return <span aria-hidden="true" className="coin-turn block" style={{ width: size, height: size, backgroundImage: "url(/coins/coin-turn.webp)" }} />;
}
