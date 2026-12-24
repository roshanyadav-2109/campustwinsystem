// A page that needs the whole width (marks entry, a register) puts <FullWidth /> anywhere in what it renders, and the
// shell leaves out the second menu while it is on screen. The black bar, search and the rest stay; phones do not change.
//
//   import { FullWidth } from "@/ui/full-width";
//   return (<><FullWidth />...the page...</>);
//
// It is only a mark in the HTML that src/ui/shell.css looks for: no script, so the page is right on the first paint.
// Put it in the route's loading.tsx too, if it has its own, so the menu does not show while the page loads.
export function FullWidth() {
  return <span hidden data-full-width="" />;
}
