// Shown the moment a page is opened, while it loads: the outline of a page (title, a line
// of filters, register rows) in warm paper, with a slow light passing over it (src/ui/ct.css).
// Motion stops for anyone who has asked their device for reduced motion.
export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading" className="max-w-[1100px]">
      <span className="ct-skel h-7 w-48" />
      <span className="ct-skel mt-2.5 h-3.5 w-32" />
      <div className="mt-6 flex gap-3">
        <span className="ct-skel h-[34px] w-36" />
        <span className="ct-skel h-[34px] w-28" />
      </div>
      <div className="mt-5 border-t border-[var(--ct-line-strong)]">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-[var(--ct-line)] py-3">
            <span className="ct-skel h-3 w-5" />
            <span className="ct-skel h-9 w-9 rounded-[8px]" />
            <span className="flex flex-col gap-1.5">
              <span className="ct-skel h-3.5" style={{ width: 120 + ((i * 37) % 80) }} />
              <span className="ct-skel h-3 w-20" />
            </span>
          </div>
        ))}
      </div>
      <span className="sr-only">Loading</span>
    </div>
  );
}
