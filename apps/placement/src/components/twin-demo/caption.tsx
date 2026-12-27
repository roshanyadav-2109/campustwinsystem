// Captions as people know them from video (owner, 27 Dec 2026): what the person says while they say it, what they could say, and what
// Twin Agent is doing. live: words arrive one at a time by themselves; otherwise they come in one after the other. SAME FILE in every product.
export function Caption({ text, live }: { text: string; live?: boolean }) {
  return (
    <p className="twcap" aria-live="polite">
      <span key={live ? "live" : text} aria-label={text}>
        {text.split(" ").map((w, i) => <i key={i} aria-hidden style={live ? undefined : { animationDelay: `${Math.min(i * 55, 900)}ms` }}>{w} </i>)}
      </span>
    </p>
  );
}
