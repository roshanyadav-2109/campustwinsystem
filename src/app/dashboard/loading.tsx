// Shown the moment a page is opened, while it loads: the outline of a page in the new card
// language (title, a summary card, a register card) in warm paper with a slow light passing
// over it (src/ui/ct.css). Same borders and grid as the real page, so nothing jumps.
// Motion stops for anyone who has asked their device for reduced motion.
export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading" className="mx-auto max-w-[1240px]">
      <span className="ct-skel h-7 w-48" />
      <span className="ct-skel mt-2.5 h-3.5 w-32" />
      <div className="ct-card mt-6 flex divide-x divide-[var(--ct-line)]">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex-1 px-5 py-4">
            <span className="ct-skel h-3 w-20" />
            <span className="ct-skel mt-3 h-6 w-16" />
            <span className="ct-skel mt-3 h-1.5 w-full" />
          </div>
        ))}
      </div>
      <div className="ct-card mt-4 px-5 pb-2 pt-3">
        <span className="ct-skel h-3 w-40" />
        <div className="mt-3 border-t border-[var(--ct-line-strong)]">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="flex items-center gap-4 border-b border-[var(--ct-line)] py-2.5 last:border-0">
              <span className="ct-skel h-3 w-5" />
              <span className="ct-skel h-8 w-8 rounded-[7px]" />
              <span className="ct-skel h-3.5" style={{ width: 120 + ((i * 37) % 80) }} />
              <span className="ct-skel ml-auto h-3 w-20" />
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">Loading</span>
    </div>
  );
}
