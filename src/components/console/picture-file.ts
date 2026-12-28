// Pictures picked in the console are made small in the browser before they are uploaded.

/** any picture the browser can show, an SVG too (createImageBitmap cannot read an SVG file) */
async function read(file: File): Promise<{ img: CanvasImageSource; w: number; h: number; done: () => void }> {
  if (file.type !== "image/svg+xml") { const b = await createImageBitmap(file); return { img: b, w: b.width, h: b.height, done: () => b.close() }; }
  const url = URL.createObjectURL(file), img = new Image();
  img.src = url;
  await img.decode().catch((e) => { URL.revokeObjectURL(url); throw e; });
  // an SVG without its own size gets one; it is drawn sharp at any size
  const w = img.naturalWidth || 300, h = img.naturalHeight || 150, k = Math.max(1, 2400 / Math.max(w, h));
  return { img, w: w * k, h: h * k, done: () => URL.revokeObjectURL(url) };
}
function draw(p: { img: CanvasImageSource; w: number; h: number }, k: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(p.w * k)); c.height = Math.max(1, Math.round(p.h * k));
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(p.img, 0, 0, c.width, c.height);
  return { c, g };
}
const save = async (c: HTMLCanvasElement, name: string, type: string) => {
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, type, 0.92));
  if (!blob) throw new Error("unreadable");
  return new File([blob], name, { type: blob.type }); // a browser that cannot write WebP gives PNG
};

/** PNG keeps a see-through background */
export async function smallLogo(file: File): Promise<File> {
  const p = await read(file);
  const { c } = draw(p, Math.min(1, 512 / Math.max(p.w, p.h)));
  p.done();
  return save(c, "logo.png", "image/png");
}

/** The drawing for the bottom of the sign-in screens: empty space around it is cut off, so it stands on the bottom line. */
export async function smallDrawing(file: File): Promise<File> {
  const p = await read(file);
  const { c, g } = draw(p, Math.min(1, 2400 / p.w, 900 / p.h));
  p.done();
  const { data, width, height } = g.getImageData(0, 0, c.width, c.height);
  let l = width, r = -1, t = height, b = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    if (data[i + 3] < 12 || (data[i] > 247 && data[i + 1] > 247 && data[i + 2] > 247)) continue;
    if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
  }
  if (r < l) throw new Error("empty");
  const o = document.createElement("canvas");
  o.width = r - l + 1; o.height = b - t + 1;
  o.getContext("2d")!.drawImage(c, l, t, o.width, o.height, 0, 0, o.width, o.height);
  return save(o, "drawing.webp", "image/webp");
}
