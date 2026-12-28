const TONE = { aqua: ["#8fe6da", "#3cc4b4"], gold: ["#ffdf94", "#f7b844"], blue: ["#8fb0ff", "#3f68ee"], violet: ["#c9b4ff", "#8a63ea"] };

export type Tone = keyof typeof TONE;
/** Water that fills the whole block it is in (the block is the bowl: owner, 28 Dec 2026): one gentle wave, `level` 0 to 1 of the block.
 *  The block needs `relative overflow-hidden`, its text `relative`. */
export function Water({ level, tone }: { level: number; tone: Tone }) {
  if (!(level > 0)) return null;
  const [top, deep] = TONE[tone], wave = `<svg xmlns='http://www.w3.org/2000/svg' width='480' height='10' viewBox='0 0 480 10'><path d='M0 5C80 5 80 0 160 0S320 10 400 10C440 10 440 5 480 5V10H0Z' fill='${top}'/></svg>`;
  return (
    <div aria-hidden="true" className="absolute inset-x-0 bottom-0" style={{ height: `${Math.max(6, Math.min(1, level) * 92)}%`, background: `linear-gradient(${top}, ${deep})` }}>
      <span className="water" style={{ backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(wave)}")` }} />
    </div>
  );
}
