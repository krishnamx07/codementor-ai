import { useLayoutEffect, useRef, useState } from 'react';

const storageKey = 'codementor.panelWidths';
const minimum = { sources: 219, studio: 272 };
const chatMinimum = 340;
const gap = 12;

function readWidths() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    return Object.fromEntries(Object.keys(minimum)
      .filter(side => Number.isFinite(saved?.[side]) && saved[side] >= minimum[side])
      .map(side => [side, saved[side]]));
  } catch { return {}; }
}

function Divider({ side, width, max, resize, commit }) {
  const start = useRef(null);
  const direction = side === 'sources' ? 1 : -1;
  const name = side === 'sources' ? 'Sources' : 'Studio';
  const clamp = value => Math.max(minimum[side], Math.min(max, Math.round(value)));

  function begin(event) {
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX, width };
  }

  function move(event) {
    if (!start.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    resize(clamp(start.current.width + direction * (event.clientX - start.current.x)));
  }

  function keyDown(event) {
    const step = direction * (event.shiftKey ? 40 : 10);
    const values = { ArrowLeft: width - step, ArrowRight: width + step, Home: minimum[side], End: max };
    if (!Object.hasOwn(values, event.key)) return;
    event.preventDefault();
    resize(clamp(values[event.key]), true);
  }

  return <div role="separator" tabIndex={0} className={`panel-divider divider-${side}`}
    aria-label={`Resize ${name}`} aria-controls={`${side}-panel`} aria-orientation="vertical"
    aria-valuemin={minimum[side]} aria-valuemax={max} aria-valuenow={width}
    aria-valuetext={`${width} pixels`} title={`Drag to resize ${name}. Double-click to reset.`}
    onPointerDown={begin} onPointerMove={move} onKeyDown={keyDown}
    onLostPointerCapture={() => { start.current = null; commit(); }}
    onDoubleClick={() => resize(undefined, true)} />;
}

export default function Workspace({ sourcesHidden, studioHidden, children }) {
  const root = useRef(null);
  const [width, setWidth] = useState(0);
  const [preferred, setPreferred] = useState(readWidths);
  useLayoutEffect(() => {
    const measure = () => setWidth(root.current.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);

  // Fit saved widths to smaller windows without overwriting the user's settings.
  const budget = Math.max(minimum.sources + minimum.studio, width - chatMinimum - 2 * gap);
  const sources = Math.min(budget - minimum.studio, Math.max(minimum.sources, preferred.sources ?? Math.round(width * .214)));
  const studio = Math.min(budget - sources, Math.max(minimum.studio, preferred.studio ?? Math.round(width * .26)));

  function commit(value = preferred) {
    try { localStorage.setItem(storageKey, JSON.stringify(value)); }
    catch { /* Keep resizing available even when storage is blocked. */ }
  }

  function resize(side, value, save) {
    const next = { ...preferred, [side]: value };
    // Keep a previously constrained Studio edge still when Sources is dragged back.
    if (side === 'sources' && value !== undefined && studio < (preferred.studio ?? Math.round(width * .26))) next.studio = studio;
    setPreferred(next);
    if (save) commit(next);
  }

  return <main ref={root} className="workspace" data-hide-sources={sourcesHidden} data-hide-studio={studioHidden}
    style={{ '--sources-width': sources + 'px', '--studio-width': studio + 'px', '--panel-gap': gap + 'px' }}>
    {children}
    {!sourcesHidden && <Divider side="sources" width={sources} max={budget - studio}
      resize={(value, save) => resize('sources', value, save)} commit={commit} />}
    {!studioHidden && <Divider side="studio" width={studio} max={budget - sources}
      resize={(value, save) => resize('studio', value, save)} commit={commit} />}
  </main>;
}
