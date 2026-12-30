// Is this sound a person speaking? A voice repeats itself 70 to 400 times a second (its pitch) while a vowel lasts; a knock, a click, typing, a fan or
// wind does not. It looks at the last 60 milliseconds, at 8 kHz.
export function humanEar(rate: number) {
  const N = 480, buf = new Float32Array(N), k = rate / 8000; let low = 0;
  return (frame: Float32Array): boolean => {
    const n = Math.floor(frame.length / k); if (n >= N) return false;
    buf.copyWithin(0, n);
    for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.floor(i * k); j < Math.floor((i + 1) * k); j++) { s += frame[j]; c++; } low += ((c ? s / c : 0) - low) * 0.55; buf[N - n + i] = low; } // the hiss above a voice is taken off
    let mean = 0; for (const x of buf) mean += x; mean /= N;
    let best = 0, before = 1, last = 1;
    for (let lag = 20; lag <= 114; lag++) { // 400 to 70 times a second
      let ab = 0, aa = 0, bb = 0; for (let i = lag; i < N; i += 2) { const a = buf[i] - mean, b = buf[i - lag] - mean; ab += a * b; aa += a * a; bb += b * b; }
      const r = ab / (Math.sqrt(aa * bb) || 1); if (last > before && last >= r && last > best) best = last; // a real peak: a deep thump only slopes down
      before = last; last = r;
    }
    return best > 0.62;
  };
}
