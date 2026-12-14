// Twin's avatar: a living cell (peach membrane, golden and orange nuclei). No eyes, no green, no glow. SAME FILE in every product.
export function Cell({ size, live }: { size: number; live?: boolean }) {
  return <span className={live ? "twd-live" : undefined} style={{ display: "inline-flex" }}><span className="twd-cell" style={{ width: size, height: size }}><i className="n1" /><i className="n2" /></span></span>;
}
