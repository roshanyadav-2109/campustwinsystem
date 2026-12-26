// Headline figures above a graph in a card, as small white blocks: the label on top, the figure under it, any small
// change or "/total" beside it (owner, 26 Dec 2026). Server and client safe. Looks: .ct-figblocks in kit.css.
// One block alone keeps its own width.
export function FigBlocks({ children }: { children: React.ReactNode }) {
  return <div className="ct-figblocks">{children}</div>;
}

export function FigBlock({ label, value, children, bad }: { label: string; value: React.ReactNode; children?: React.ReactNode; bad?: boolean }) {
  return (
    <div className={bad ? "ct-figblock is-bad" : "ct-figblock"}>
      <span>{label}</span>
      <p><b>{value}</b>{children}</p>
    </div>
  );
}
