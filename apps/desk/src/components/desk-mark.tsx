// The Eternity wordmark with the product name.
export function DeskMark() {
  return (
    <span className="flex items-center gap-2" role="img" aria-label="Eternity Desk">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/eternity-wordmark.webp" alt="" width={77} height={19} className="block h-[19px] w-auto" />
      <span className="text-[15px] font-semibold tracking-[-0.01em] text-cx-desk">Desk</span>
    </span>
  );
}

/** The white top bar of the pages outside the menu: sign in, sign up, passwords. */
export function MarkBar({ children }: { children?: React.ReactNode }) {
  return <header className="flex h-14 items-center border-b border-[#e8eaee] bg-white px-4 sm:px-6"><DeskMark />{children}</header>;
}
