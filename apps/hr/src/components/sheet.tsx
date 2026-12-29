import { Icon } from "@/components/icons";

/** The inside of every side sheet: blue head, then the content (owner, 29 Dec 2026). Fields, lists and the button at the foot are styled in globals.css. */
export function SheetFrame({ id, title, onClose, children }: { id: string; title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="flex h-full max-h-[inherit] flex-col whitespace-normal text-left">
      <div className="sheet-head flex shrink-0 items-center justify-between gap-4 px-4 py-3.5 text-white">
        <h2 id={id} className="min-w-0 break-words text-[18px] font-semibold leading-6 tracking-[-0.01em]">{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#dc2626] text-white hover:bg-[#b91c1c]"><Icon name="x" size={14} /></button>
      </div>
      <div className="sheet-body min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
    </div>
  );
}
