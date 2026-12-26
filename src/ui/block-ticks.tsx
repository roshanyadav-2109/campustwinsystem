"use client";
// The filter of a section block (owner, 26 Dec 2026): tick boxes level with the block's figure, on the right, no group name written, no
// dropdown. A tick changes every graph on the page it can and the list under them; nothing ticked means everything.
export function BlockTicks({ label, options, value, onChange }: {
  /** for screen readers only */ label: string; options: { key: string; label: string }[]; value: string[]; onChange: (v: string[]) => void;
}) {
  return (
    <div className="ct-bt" role="group" aria-label={label}>
      {options.map((o) => (
        <label key={o.key}><input type="checkbox" checked={value.includes(o.key)} onChange={(e) => onChange(e.target.checked ? [...value, o.key] : value.filter((k) => k !== o.key))} />{o.label}</label>
      ))}
    </div>
  );
}
