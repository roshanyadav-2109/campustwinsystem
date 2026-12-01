import "server-only";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const qrcode = require("./vendor/qrcode.js") as (type: number, level: string) => {
  addData(s: string): void; make(): void; getModuleCount(): number; isDark(r: number, c: number): boolean;
};

// A QR code as a self-contained SVG path (black on white, with a quiet zone), drawn on the server.
export function qrSvg(text: string, px = 280): { svg: string } {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const quiet = 3;
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  const size = n + quiet * 2;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="Alumni ID card code"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>` };
}
