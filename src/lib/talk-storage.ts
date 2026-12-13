"use client";
// TALK file storage: the one place an upload goes through. The owner has not chosen where TALK's photos, files and
// voice messages are kept (standing rule: never create buckets or storage keys here), so only the "none" adapter is
// wired. While storage is off, the database also refuses photo, file and voice attachments (0816), and the composer
// shows the designed "Not available yet" state. Google Drive and OneDrive links work regardless: they are plain links.
//
// To switch storage on later: write an adapter below (our R2 through a signed upload link, src/lib/files/links.ts; owner,
// 13 Dec 2026: no Google Drive or OneDrive storage), return it from storageFor() when talk_media_status().storage names it, and
// set talk.talk_space.attach_storage for the institution. Nothing else in TALK changes.

export type UploadMeta = { kind: "photo" | "file" | "voice"; name: string; mime: string; bytes: number };
export type Uploaded = { object_key: string };
export interface TalkStorage {
  /** null when uploads are off */
  readonly name: string | null;
  upload(blob: Blob, meta: UploadMeta, onProgress?: (fraction: number) => void): Promise<Uploaded>;
}

const none: TalkStorage = {
  name: null,
  upload: async () => { throw new Error("Photos, files and voice messages are not available yet."); },
};

/** the adapter for the institution's storage setting (talk_media_status().storage); only "none" exists today */
export function storageFor(setting: string | null | undefined): TalkStorage {
  switch (setting) {
    default: return none;
  }
}

/* ---------- on the device, before any upload ---------- */

/** A photo reduced on the device: longest side 1600 px, WebP (JPEG where WebP can't be made) at 0.78; the EXIF data is
 *  dropped by drawing it on a canvas (the browser has already applied the orientation). */
export async function compressPhoto(file: File): Promise<{ blob: Blob; width: number; height: number; type: string }> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const as = (type: string) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, type, 0.78));
  let blob = await as("image/webp");
  let type = "image/webp";
  if (!blob || blob.type !== "image/webp") { blob = await as("image/jpeg"); type = "image/jpeg"; }
  return { blob: blob!, width: w, height: h, type };
}

export const MAX_FILE = 20 * 1024 * 1024;
export const LIMITS = { photos: 10, files: 5 };

/** A voice recorder on the microphone: mono Opus at about 28 kbps, no time limit. Waveform levels for the card. */
export type Recorder = { stop: () => Promise<{ blob: Blob; seconds: number; waveform: number[] }>; cancel: () => void; level: () => number };
export async function startRecording(): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const mime = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
  const rec = new MediaRecorder(stream, { mimeType: mime || undefined, audioBitsPerSecond: 28000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const ctx = new AudioContext();
  const an = ctx.createAnalyser();
  an.fftSize = 256;
  ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Uint8Array(an.frequencyBinCount);
  const peaks: number[] = [];
  const level = () => { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); return m / 128; };
  const sampler = setInterval(() => peaks.push(level()), 250);
  const t0 = performance.now();
  rec.start(1000);
  const end = () => { clearInterval(sampler); stream.getTracks().forEach((t) => t.stop()); ctx.close(); };
  return {
    level,
    cancel: () => { try { rec.stop(); } catch { /* already stopped */ } end(); },
    stop: () => new Promise((ok) => {
      rec.onstop = () => {
        end();
        // squeeze the peaks to at most 120 bars (a long message fits the card)
        const n = Math.min(120, Math.max(1, peaks.length)), step = peaks.length / n;
        const waveform = Array.from({ length: n }, (_, i) => Math.round(100 * Math.max(0, ...peaks.slice(Math.floor(i * step), Math.floor((i + 1) * step) || Math.floor(i * step) + 1))));
        ok({ blob: new Blob(chunks, { type: rec.mimeType || "audio/webm" }), seconds: Math.round((performance.now() - t0) / 1000), waveform });
      };
      rec.stop();
    }),
  };
}
