import React, { useEffect, useState } from 'react';
import { notebookKey, readBackup, writeBackup, removeBackup } from './notebookBackup';

const oldSite = 'https://codementor-web-krish.vercel.app';
const newSite = 'https://codementor-web-ai.vercel.app';
const stay = '/?stay=1';
const receiver = '#receive-notebook';
const ticket = /^#import-notebook=([a-f0-9-]{36})$/;

function Notice({ title, children }) {
  return <main className="transfer-page"><section>
    <strong>CodeMentor</strong>
    <h1>{title}</h1>
    {children}
  </section></main>;
}

function MoveNotebook({ raw }) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  function transfer() {
    const popup = window.open(newSite + '/' + receiver, '_blank', 'popup,width=480,height=360');
    if (!popup) return setStatus('Allow the transfer window in your browser, then try again.');
    setBusy(true);
    setStatus('Copying your notebook in this browser…');
    let sent = false;
    const timer = setInterval(() => {
      if (popup.closed) finish('The transfer window closed. Try again.');
    }, 500);
    const timeout = setTimeout(() => finish('The transfer timed out. Try again.'), 90000);

    function finish(message) {
      clearInterval(timer);
      clearTimeout(timeout);
      window.removeEventListener('message', receive);
      popup.close();
      setBusy(false);
      setStatus(message);
    }

    async function receive(event) {
      if (event.source !== popup || event.origin !== newSite) return;
      const { type, id } = event.data || {};
      if (type === 'ready' && !sent) {
        sent = true;
        try {
          const saved = JSON.parse(raw);
          const archive = saved.backupId && await readBackup(saved.backupId);
          if (!(archive instanceof Blob) || !archive.size) throw new Error();
          popup.postMessage({ type: 'copy', raw, archive }, newSite);
        } catch {
          finish('The source backup is missing or unreadable. Keep this tab open and use the original site.');
        }
      } else if (type === 'saved' && sent && ticket.test('#import-notebook=' + id)) {
        finish('Opening your notebook…');
        location.replace(newSite + '/#import-notebook=' + id);
      } else if (type === 'failed') {
        finish('The new address could not save the copy. Check browser storage and retry.');
      }
    }
    window.addEventListener('message', receive);
  }

  return <Notice title="Take your notebook with you">
    <p>CodeMentor has moved to codementor-web-ai.vercel.app. Copy this tab’s sources, chats and notes to the new address. The original stays in this browser.</p>
    <button className="primary-button" disabled={busy} onClick={transfer}>Copy and continue</button>
    <p role="status">{status}</p>
    <a href={stay}>Stay on the original site</a>
  </Notice>;
}

// A top-level window can write the destination's first-party storage.
// Send only to the expected window and origin. No source data goes in the URL.
function ReceiveNotebook() {
  useEffect(() => {
    const sender = window.opener;
    if (!sender) return;
    async function receive(event) {
      if (event.source !== sender || event.origin !== oldSite || event.data?.type !== 'copy') return;
      window.removeEventListener('message', receive);
      try {
        const { raw, archive } = event.data;
        const id = crypto.randomUUID();
        await writeBackup('transfer-' + id, { raw, archive });
        sender.postMessage({ type: 'saved', id }, oldSite);
      } catch {
        sender.postMessage({ type: 'failed' }, oldSite);
      }
    }
    window.addEventListener('message', receive);
    sender.postMessage({ type: 'ready' }, oldSite);
    return () => window.removeEventListener('message', receive);
  }, []);
  return <Notice title="Connecting to your original tab"><p>This window closes automatically after the copy is saved.</p></Notice>;
}

function ImportNotebook({ id, children }) {
  const [state, setState] = useState('loading');
  useEffect(() => {
    let cancelled = false;
    async function restore() {
      try {
        if (sessionStorage.getItem(notebookKey)) return setState('conflict');
        const key = 'transfer-' + id;
        const { raw, archive } = await readBackup(key);
        if (cancelled) return;
        const saved = JSON.parse(raw);
        const backupId = crypto.randomUUID();
        await writeBackup(backupId, archive);
        if (cancelled) return;
        sessionStorage.setItem(notebookKey, JSON.stringify({ ...saved, backupId }));
        history.replaceState(null, '', '/');
        setState('ready');
        removeBackup(key).catch(() => {});
      } catch {
        if (!cancelled) setState('error');
      }
    }
    restore();
    return () => { cancelled = true; };
  }, [id]);
  if (state === 'ready') return children;
  if (state === 'conflict') return <Notice title="Keep both notebooks">
    <p>This tab already has a notebook at the new address. Open the copy separately to keep both.</p>
    <a href={location.href} target="_blank" rel="noopener">Open copy in a new tab</a>
    <p><a href="/">Return to the existing notebook</a></p>
  </Notice>;
  if (state === 'error') return <Notice title="Couldn’t open the copy">
    <p>Your original is unchanged. Return to the original tab to retry.</p>
    <a href={oldSite + stay}>Open the original notebook</a>
  </Notice>;
  return <Notice title="Opening your notebook…" />;
}

export function notebookRoute(app) {
  if (location.origin === oldSite && !new URLSearchParams(location.search).has('stay')) {
    let raw;
    try { raw = sessionStorage.getItem(notebookKey); }
    catch { return app; }
    if (raw) return <MoveNotebook raw={raw} />;
    location.replace(newSite + location.pathname + location.search + location.hash);
    return null;
  }
  if (location.origin === newSite) {
    if (location.hash === receiver && window.opener) return <ReceiveNotebook />;
    const match = location.hash.match(ticket);
    if (match) return <ImportNotebook id={match[1]}>{app}</ImportNotebook>;
  }
  return app;
}
