// Captions as people know them from video: white words on the black bar, arriving one after the other. live: the person's own words,
// which arrive as they are said. SAME FILE in every product.
export function Caption({ text, live, soft }: { text: string; live?: boolean; /** a suggestion, not something said */ soft?: boolean }) {
  return (
    <p className={`twcap${soft ? " soft" : ""}`} aria-live="polite">
      <span key={live ? "live" : text} aria-label={text}>
        {text.split(" ").map((w, i) => <i key={i} aria-hidden style={live ? undefined : { animationDelay: `${Math.min(i * 45, 700)}ms` }}>{w} </i>)}
      </span>
    </p>
  );
}
