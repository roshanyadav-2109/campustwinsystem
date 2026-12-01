import "server-only";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const qrcode = require("./vendor/qrcode.js") as (type: number, level: string) => {
  addData(s: string): void; make(): void; getModuleCount(): number; isDark(r: number, c: number): boolean;
};

// A QR code as a self-contained SVG (black on white, with a quiet zone), drawn on the server; the vendored generator
// (lib/vendor/qrcode.js, MIT) is the one Placement uses. Bus passes, visitor badges and library member cards print it,
// holding exactly the code the scan functions already accept (no new token).
export function qrSvg(text: string, px = 120, label = "QR code"): string {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const quiet = 3;
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  const size = n + quiet * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="${label.replace(/[<>"&]/g, "")}"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

// Code 128 (set B) as an SVG barcode, for USB barcode scanners at the library desk and the gate. Printable ASCII only.
const C128 = ["212222","222122","222221","121223","121322","131222","122213","122312","132212","221213","221312","231212","112232","122132","122231","113222","123122","123221","223211","221132","221231","213212","223112","312131","311222","321122","321221","312212","322112","322211","212123","212321","232121","111323","131123","131321","112313","132113","132311","211313","231113","231311","112133","112331","132131","113123","113321","133121","313121","211331","231131","213113","213311","213131","311123","311321","331121","312113","312311","332111","314111","221411","431111","111224","111422","121124","121421","141122","141221","112214","112412","122114","122411","142112","142211","241211","221114","413111","241112","134111","111242","121142","121241","114212","124112","124211","411212","421112","421211","212141","214121","412121","111143","111341","131141","114113","114311","411113","411311","113141","114131","311141","411131","211412","211214","211232","2331112"];
export function code128Svg(text: string, height = 40, module = 1.5): string {
  const t = [...text].filter((ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) <= 126).join("").slice(0, 40);
  const codes = [104, ...[...t].map((ch) => ch.charCodeAt(0) - 32)];
  const check = codes.reduce((s, c, i) => s + c * (i === 0 ? 1 : i), 0) % 103;
  const all = [...codes, check, 106];
  let x = 10; let d = "";
  for (const c of all) {
    const w = C128[c];
    for (let i = 0; i < w.length; i++) { const n = Number(w[i]); if (i % 2 === 0) d += `M${x} 0h${n}v${height}h-${n}z`; x += n; }
  }
  const width = x + 10;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width * module}" height="${height}" shape-rendering="crispEdges" preserveAspectRatio="none" role="img" aria-label="Barcode ${t.replace(/[<>"&]/g, "")}"><rect width="${width}" height="${height}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
