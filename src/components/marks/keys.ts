// Spreadsheet-style moves for a column of boxes: give each box in the column the same data-col,
// then Enter or down goes to the next box in that column, up to the one before.
export function columnKeys(ev: React.KeyboardEvent<HTMLInputElement>) {
  if (ev.key !== "Enter" && ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
  const col = ev.currentTarget.dataset.col;
  if (!col) return;
  ev.preventDefault();
  const all = [...document.querySelectorAll<HTMLInputElement>(`input[data-col="${col}"]:not(:disabled)`)];
  const next = all[all.indexOf(ev.currentTarget) + (ev.key === "ArrowUp" ? -1 : 1)];
  if (next) { next.focus(); next.select(); }
}
