// A person's photo made small on the device before it is uploaded: longest side 800 px, enough for an ID card and the big
// view, so a list of sixty faces stays light. When the browser cannot read the picture, the original goes up as before.
const SIDE = 800;

export async function smallPhoto(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale)); canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const g = canvas.getContext("2d");
    if (!g) return file;
    g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height); // a see-through PNG gets a white background
    g.imageSmoothingQuality = "high";
    g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.86));
    return blob && blob.type === "image/jpeg" && blob.size < file.size ? new File([blob], file.name, { type: "image/jpeg" }) : file;
  } catch { return file; }
}
