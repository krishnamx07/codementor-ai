/** Buffer unfinished words and pace bursts without blocking the network reader. */
export function createPlayback() {
  let visible = '';
  const queued = [];
  let consumed = 0;
  let timer;
  let finish;
  let instant = false;
  const listeners = new Set();

  function tick() {
    timer = null;
    if (!queued.length) return;
    const count = instant || globalThis.document?.hidden ? queued.length : Math.ceil(queued.length / 160);
    visible += queued.splice(0, count).join('');
    listeners.forEach(notify => notify());
    if (queued.length) timer = setTimeout(tick, 34);
    else finish?.();
  }

  function update(text, done = false) {
    // Do not pass incomplete architecture objects or diagram fences to Markdown.
    const stop = text.search(/^\s*(?:\{|\x60{3}(?:architecture|journey|json)|#{1,6}\s+Journey object)/im);
    const safe = stop < 0 ? text : text.slice(0, stop);
    const tail = safe.slice(consumed);
    const words = tail.match(done ? /\s*\S+\s*/g : /\s*\S+\s+/g) || [];
    for (const word of words) {
      queued.push(word);
      consumed += word.length;
    }
    if (!timer && queued.length) timer = setTimeout(tick, 16);
  }

  return {
    subscribe(notify) { listeners.add(notify); return () => listeners.delete(notify); },
    snapshot: () => visible,
    update,
    complete(answer) {
      update(answer, true);
      if (!queued.length || globalThis.document?.hidden) return;
      return new Promise(resolve => { finish = resolve; });
    },
    skip() {
      instant = true;
      clearTimeout(timer);
      tick();
    },
    dispose() {
      clearTimeout(timer);
      finish?.();
      listeners.clear();
    },
  };
}
