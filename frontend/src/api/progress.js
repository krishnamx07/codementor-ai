export function stageProgress(label, onProgress, unit = 'files') {
  const start = performance.now();
  let last = start;
  onProgress?.({ label });
  return (completed, total, extra = {}) => {
    if (!onProgress) return;
    const now = performance.now();
    if (now - last < 160 && completed !== total) return;
    last = now;
    const elapsed = (now - start) / 1000;
    const seconds = total && completed && elapsed >= 0.4
      ? Math.ceil(elapsed * (total - completed) / completed) : null;
    onProgress({ label, completed, total, unit, seconds, ...extra });
  };
}

// GitHub streams archives without Content-Length. Count local ZIP headers
// across chunks for an approximate entry count only, never for extraction.
export function entryCounter() {
  let signature = 0;
  let entries = 0;
  return chunk => {
    for (let i = 0; i < chunk.length; i++) {
      signature = (signature << 8) | chunk[i];
      if (signature === 0x504b0304) entries++;
    }
    // The last entry may still be in flight.
    return Math.max(0, entries - 1);
  };
}
