import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Workspace from './Workspace';
import LiveReply from './LiveReply';
import { createPlayback } from './api/playback';
import { flushSync } from 'react-dom';
import { FiMoon, FiSun, FiBookOpen, FiPlus, FiArrowUp, FiUpload, FiGithub, FiFileText, FiSearch, FiX, FiCheck, FiChevronRight, FiLayers, FiMessageSquare, FiTrash2, FiDownload, FiEdit2 } from 'react-icons/fi';
import AnswerMarkdown, { architectureGuidance, isArchitectureQuestion } from './AnswerMarkdown';
import api, { browserWorkspace, openWorkspace } from './api/api';
import { MAX_SOURCE_MIB } from './api/projectSources';
import { formatRetryTime, retryAfterSeconds } from './api/chatRetry';
import { notebookKey as NOTEBOOK_KEY, readBackup, writeBackup, removeBackup } from './notebookBackup';
import './App.css';

const tools = [
  { title: 'Project overview', theme: 'overview', description: 'Purpose, features, and tech stack', prompt: 'Give me a concise project overview: its purpose, main features, and technology stack. Use headings and bullet points.' },
  { title: 'Architecture', theme: 'architecture', description: 'How the main components connect', prompt: 'Explain the architecture of this project and how its main components communicate. Cite the relevant file paths.' },
  { title: 'Code walkthrough', theme: 'walkthrough', description: 'Trace the code from its entry point', prompt: 'Walk me through the main execution flow of this project, from entry point to the core functionality. Reference the relevant files.' },
  { title: 'Set up and run', theme: 'setup', description: 'Install, configure, and start the project', prompt: 'Explain how to set up and run this project using the configuration and documentation in the source files. Identify any required environment variables without exposing secret values.' },
];

function readNotebook() {
  try { return JSON.parse(sessionStorage.getItem(NOTEBOOK_KEY) || '{}') || {}; }
  catch { return {}; }
}

function writeNotebook(notebook) {
  try { sessionStorage.setItem(NOTEBOOK_KEY, JSON.stringify(notebook)); } catch {}
}

function ImportProgress({ progress }) {
  const { label, total, completed, unit, seconds, estimated, downloaded } =
    typeof progress === 'string' ? { label: progress } : progress;
  const percent = total ? Math.floor(completed / total * 100) : null;
  const mib = value => (value / 2 ** 20).toFixed(1);
  const detail = downloaded != null
    ? mib(downloaded) + (total && !estimated ? ' of ' + mib(total) : '') + ' MiB'
    : total ? `${completed.toLocaleString()} of ${total.toLocaleString()} ${unit}` : '';
  const eta = percent === 100 ? 'Done' : !total && downloaded != null ? 'Size unknown'
    : seconds == null ? 'Estimating time...' : seconds < 60 ? `About ${seconds}s left`
    : `About ${Math.floor(seconds / 60)}m ${seconds % 60}s left`;
  return (
    <div className="import-meter">
      <div><strong role="status">{label}</strong>
        {percent != null && <b>{estimated ? '~' : ''}{percent}%</b>}
      </div>
      <div className="indexing-track" role="progressbar" aria-label={label}
        aria-valuenow={percent ?? undefined} aria-valuetext={percent != null ? `${estimated ? 'Approximately ' : ''}${percent}%, ${eta}` : undefined}>
        <span aria-hidden="true" style={percent == null ? undefined : { width: percent + '%', animation: 'none' }} />
      </div>
      <div><span>{detail}</span><span>{eta}</span></div>
    </div>
  );
}

function PanelToggle({ panel, hidden, onChange }) {
  const label = (hidden ? 'Show ' : 'Hide ') + panel;
  return (
    <button type="button" className="panel-toggle" aria-label={label} title={label}
      aria-controls={panel.toLowerCase() + '-panel'} aria-expanded={!hidden}
      onClick={event => {
        const id = event.currentTarget.getAttribute('aria-controls');
        flushSync(() => onChange(!hidden));
        document.querySelector(`.panel-toggle[aria-controls="${id}"][aria-expanded="${hidden}"]`)?.focus({ preventScroll: true });
      }}>
      {hidden && panel}
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <rect x="2.5" y="4" width="19" height="16" rx="3" />
        <path d={panel === 'Sources' ? 'M9 4v16' : 'M15 4v16'} />
      </svg>
    </button>
  );
}

function useHiddenPanel(panel) {
  const key = 'codementor.hidden.' + panel;
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(key) === 'true'; }
    catch { return false; }
  });
  function update(value) {
    setHidden(value);
    try { localStorage.setItem(key, String(value)); }
    catch { /* Storage may be disabled. Keep the current session usable. */ }
  }
  return [hidden, update];
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');

  function toggle(event) {
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      applyTheme();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    document.documentElement.style.setProperty('--theme-origin',
      `${rect.left + rect.width / 2}px ${rect.top + rect.height / 2}px`);
    document.startViewTransition(() => flushSync(applyTheme));
  }

  function applyTheme() {
    const theme = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    setDark(!dark);
    try {
      localStorage.setItem('codementor.theme', theme);
    } catch { /* Keep the toggle usable when storage is blocked. */ }
  }

  return (
    <button type="button" className="theme-toggle" onClick={toggle}
      aria-label="Dark mode" aria-pressed={dark}
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}>
      {dark ? <FiSun aria-hidden="true" /> : <FiMoon aria-hidden="true" />}
    </button>
  );
}

function FileType({ path }) {
  const ext = path.split('/').pop().split('.').pop().toLowerCase();
  return <span aria-hidden="true" className="file-icon" data-ext={ext}>{/^[a-z0-9]{1,4}$/.test(ext) ? ext : <FiFileText />}</span>;
}

export default function App() {
  const [connected, setConnected] = useState(null);
  const [hydrated, setHydrated] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');
  const backupId = useRef(null);
  const backupReady = useRef(false);
  const recoveredHistory = useRef(false);
  const restoreView = useRef(null);
  const notebookState = useRef({});
  const scrollPositions = useRef({});
  const sourceScroll = useRef(null);
  const studioScroll = useRef(null);
  const [files, setFiles] = useState([]);
  const [indexed, setIndexed] = useState(false);
  const [title, setTitle] = useState('Untitled notebook');
  const [modal, setModal] = useState(false);
  const [method, setMethod] = useState('zip');
  const [zip, setZip] = useState(null);
  const [url, setUrl] = useState('');
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState('');
  const [importStatus, setImportStatus] = useState('');
  const [indexProgress, setIndexProgress] = useState(null);
  const importRequest = useRef(null);
  const [error, setError] = useState('');
  const [retryUntil, setRetryUntil] = useState(0);
  const [retrySeconds, setRetrySeconds] = useState(0);
  const [indexError, setIndexError] = useState('');
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [notes, setNotes] = useState([]);
  const [noteAction, setNoteAction] = useState(null);
  const [sourcesHidden, hideSources] = useHiddenPanel('sources');
  const [studioHidden, hideStudio] = useHiddenPanel('studio');
  const [tab, setTab] = useState('chat');
  const chatScroll = useRef(null);
  const playback = useRef(null);
  const followAnswer = useRef(true);
  useEffect(() => () => playback.current?.dispose(), []);
  const newestAnswer = useRef(null);
  const pendingAnswerScroll = useRef(false);
  const dialog = useRef(null);
  const composer = useRef(null);
  const sourceAction = useRef(null);
  const pendingComposerFocus = useRef(false);
  const ready = files.length > 0 && indexed;
  const indexing = busy === 'index';

  useEffect(() => {
    if (!retryUntil) return;
    let timer;
    function updateRetry() {
      const remaining = Math.max(0, Math.ceil((retryUntil - Date.now()) / 1000));
      setRetrySeconds(remaining);
      if (!remaining) clearInterval(timer);
    }
    timer = setInterval(updateRetry, 1000);
    updateRetry();
    return () => clearInterval(timer);
  }, [retryUntil]);

  useEffect(() => {
    let cancelled = false;
    const initialization = new AbortController();
    async function restoreNotebook() {
      try {
        const saved = readNotebook();
        const [project, history] = await openWorkspace(initialization.signal);
        if (cancelled) return;
        setConnected(true);
        let restored = project.data.files || [];
        let serverIndexed = project.data.indexed;
        let recovered = false;
        let recoveryError = '';

        if (!restored.length && saved.backupId) {
          try {
            const archive = await readBackup(saved.backupId);
            if (cancelled) return;
            if (archive) {
              setRecovering(true);
              const body = new FormData();
              body.append('file', archive, 'notebook.zip');
              const upload = await api.post('/api/upload-zip', body);
              restored = upload.data.files;
              recovered = true;
              serverIndexed = false;
              if (saved.indexed) {
                await api.post('/api/index-project');
                serverIndexed = true;
              }
            }
          } catch (err) {
            recoveryError = err.response?.data?.detail || 'Could not restore the browser backup.';
          }
        }
        if (cancelled) return;
        setRecovering(false);
        setFiles(restored);
        setBackupNotice(recoveryError);
        if (restored.length) {
          const signature = JSON.stringify(restored);
          const matching = recovered || saved.signature === signature;
          setTitle(matching && saved.title ? saved.title : 'Project notebook');
          setIndexed(serverIndexed ?? (history.data.history.length > 0 || (matching && saved.indexed === true)));
          if (matching) {
            backupId.current = saved.backupId || null;
            backupReady.current = !!saved.backupId;
            recoveredHistory.current = recovered || saved.recoveredHistory === true;
            setTab(['sources', 'chat', 'studio'].includes(saved.tab) ? saved.tab : 'chat');
            setFilter(saved.filter || '');
            setQuestion(saved.question || '');
            scrollPositions.current = { ...saved.positions };
            restoreView.current = scrollPositions.current;
          }
          const serverMessages = (history.data.history || []).map(message => message.role === 'user'
            ? { ...message, text: message.text.split('\n\n' + architectureGuidance.split('\n')[0])[0] }
            : message);
          const cached = matching && Array.isArray(saved.messages) ? saved.messages : [];
          const tail = serverMessages.at(-1);
          const lastCached = cached.at(-1);
          const keepCached = recoveredHistory.current ||
            (tail && lastCached?.text === tail.text && lastCached.role === tail.role && cached.length >= serverMessages.length);
          setMessages(keepCached ? cached : serverMessages);
          setNotes(matching ? saved.notes || [] : []);
        }
      } catch {
        if (!cancelled) setConnected(false);
      } finally {
        if (!cancelled) setHydrated(true);
      }
    }
    restoreNotebook();
    return () => { cancelled = true; initialization.abort(); };
  }, []);

  useLayoutEffect(() => {
    if (!hydrated || !files.length) return;
    notebookState.current = {
      signature: JSON.stringify(files), title, indexed, notes, tab, filter, question, messages,
      backupId: backupReady.current ? backupId.current : null,
      recoveredHistory: recoveredHistory.current,
    };
    writeNotebook({ ...notebookState.current, positions: scrollPositions.current });
  }, [hydrated, files, title, indexed, notes, tab, filter, question, messages]);

  useEffect(() => {
    if (!hydrated || !files.length || indexing || backupReady.current) return;
    let cancelled = false;
    const id = backupId.current || crypto.randomUUID();
    backupId.current = id;
    async function saveSources() {
      try {
        const { data } = await api.get('/api/project-backup', { responseType: 'blob' });
        if (cancelled) return;
        await writeBackup(id, data);
        if (cancelled) return;
        backupReady.current = true;
        notebookState.current.backupId = id;
        writeNotebook({ ...notebookState.current, positions: scrollPositions.current });
      } catch {
        if (!cancelled) setBackupNotice('This browser could not save a project backup. Keep a copy of your sources.');
      }
    }
    saveSources();
    return () => { cancelled = true; };
  }, [hydrated, files, indexing]);

  function rememberScroll(name, event) {
    if (!notebookState.current.signature) return;
    scrollPositions.current[name] = event.currentTarget.scrollTop;
    if (name === 'chat' && busy === 'chat') {
      const panel = event.currentTarget;
      followAnswer.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 48;
      return;
    }
    writeNotebook({ ...notebookState.current, positions: scrollPositions.current });
  }

  useLayoutEffect(() => {
    if (!hydrated) return;
    if (restoreView.current) {
      for (const [name, ref] of Object.entries({ chat: chatScroll, sources: sourceScroll, studio: studioScroll })) {
        if (ref.current?.clientHeight && Number.isFinite(restoreView.current[name])) {
          ref.current.scrollTop = restoreView.current[name];
        }
      }
      restoreView.current = null;
      return;
    }
    const panel = chatScroll.current;
    if (!panel?.clientHeight) return;

    if (playback.current && busy !== 'chat') {
      const streamed = !!playback.current.snapshot();
      playback.current = null;
      if (streamed && messages.at(-1)?.role === 'ai') {
        if (followAnswer.current) panel.scrollTop = panel.scrollHeight;
        return;
      }
    }
    const answer = newestAnswer.current;
    if (pendingAnswerScroll.current && answer && messages.at(-1)?.role === 'ai') {
      pendingAnswerScroll.current = false;
      panel.scrollTop += answer.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    } else {
      panel.scrollTop = panel.scrollHeight;
    }
  }, [hydrated, messages, busy]);

  useLayoutEffect(() => {
    const panel = { chat: chatScroll, sources: sourceScroll, studio: studioScroll }[tab]?.current;
    if (panel?.clientHeight && Number.isFinite(scrollPositions.current[tab])) {
      panel.scrollTop = scrollPositions.current[tab];
    }
  }, [tab]);
  useEffect(() => { if (modal) dialog.current?.showModal(); else if (dialog.current?.open) dialog.current.close(); }, [modal]);

  useEffect(() => {
    if (tab === 'chat' && files.length > 0 && !busy && pendingComposerFocus.current) {
      pendingComposerFocus.current = false;
      composer.current?.focus({ preventScroll: true });
    }
  }, [tab, question, files.length, busy]);

  function closeModal() {
    if (busy) return;
    setModal(false);
    setError('');
  }

  function goToSources() {
    if (window.matchMedia('(min-width:901px)').matches) hideSources(false);
    setTab('sources');
    requestAnimationFrame(() => sourceAction.current?.focus());
  }

  function draftFileQuestion(path) {
    pendingComposerFocus.current = true;
    setQuestion(current => current.trim()
      ? current.trimEnd() + '\nReferenced file: ' + path
      : 'What does ' + path + ' do?');
    setTab('chat');
  }
  function selectZip(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setZip(null);
      setError('Choose a file ending in .zip.');
      return;
    }
    setZip(file);
    setError('');
  }

  function openSources(type) {
    setError('');
    setMethod(type);
    setModal(true);
  }

  async function loadProject(e, sample = false) {
    e.preventDefault(); setError('');
    if (importRequest.current || (sample && (files.length || busy))) return;
    const source = sample ? 'zip' : method;
    if (source === 'zip' && !sample && !zip) { setError('Choose a ZIP file to continue.'); return; }
    if (source === 'github' && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(?:\.git)?\/?$/.test(url.trim())) { setError('Enter a public repository URL, such as https://github.com/owner/repository.'); return; }
    const request = new AbortController();
    importRequest.current = request;
    setImportStatus(source === 'zip' ? 'Reading source files from the ZIP…' : 'Connecting to GitHub…');
    setBusy('import');
    try {
      const archive = sample ? await import('./studyCards').then(module => module.studyCards()) : zip;
      let response;
      const options = { signal: request.signal, ...(browserWorkspace ? { onProgress: setImportStatus } : {}) };
      if (source === 'zip') { const data = new FormData(); data.append('file', archive); response = await api.post('/api/upload-zip', data, options); }
      else response = await api.post('/api/import-github', { repo_url: url.trim() }, options);
      if (backupId.current) removeBackup(backupId.current).catch(() => {});
      backupId.current = null;
      backupReady.current = false;
      recoveredHistory.current = false;
      setBackupNotice('');
      scrollPositions.current = {};
      setQuestion('');
      setFiles(response.data.files); setIndexed(false); setMessages([]); setNotes([]); setFilter(''); setIndexError('');
      setNoteAction(null);
      setTitle(source === 'zip' ? archive.name.replace(/\.zip$/i, '') : url.trim().replace(/\/$/, '').split('/').pop().replace(/\.git$/, ''));
      setModal(false); setTab('sources');
      await indexProject();
    } catch (err) {
      if (!request.signal.aborted) setError(err.response?.data?.detail || 'Could not add this project. Check your connection and try again.');
    } finally {
      importRequest.current = null;
      setImportStatus('');
      setBusy('');
    }
  }
  async function indexProject() {
    setBusy('index'); setIndexError('');
    setIndexProgress(null);
    try {
      await api.post('/api/index-project', undefined, browserWorkspace ? { onProgress: setIndexProgress } : undefined);
      setIndexed(true); setMessages([]); setTab('chat');
    }
    catch (err) { setIndexError(err.response?.data?.detail || 'Indexing failed. Please try again.'); goToSources(); }
    finally { setIndexProgress(null); setBusy(''); }
  }
  async function ask(text = question) {
    const value = text.trim(); if (!value || busy || !ready || Date.now() < retryUntil) return;
    setRetryUntil(0); setRetrySeconds(0);
    const reply = createPlayback();
    playback.current = reply;
    followAnswer.current = true;
    const architecture = isArchitectureQuestion(value);
    const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches && !architecture;
    setQuestion(''); setError(''); setTab('chat'); setMessages(old => [...old, { role: 'user', text: value }]); setBusy('chat');
    try {
      const request = architecture ? value + '\n\n' + architectureGuidance : value;
      const { data } = await api.post('/api/chat', { question: request, ...(browserWorkspace ? { history: messages } : {}) },
        browserWorkspace && animate ? { onText: reply.update } : {});
      if (animate) await reply.complete(data.answer);
      pendingAnswerScroll.current = !reply.snapshot();
      setMessages(old => [...old, { role: 'ai', text: data.answer, sources: data.sources }]);
    }
    catch (err) {
      setMessages(old => old.at(-1)?.role === 'user' && old.at(-1).text === value ? old.slice(0, -1) : old);
      const status = err.response?.status;
      const seconds = retryAfterSeconds(err.response?.headers?.['retry-after']) ||
        (status === 429 ? 30 : [502, 504].includes(status) || err.code === 'ERR_NETWORK' ? 15 : 0);
      if (seconds > 0) {
        setRetrySeconds(seconds);
        setRetryUntil(Date.now() + seconds * 1000);
      }
      setError(err.response?.data?.detail || 'The answer could not be generated. Please try again.');
      setQuestion(value);
    }
    finally { reply.dispose(); setBusy(''); }
  }
  async function clearChat() {
    setBusy('clear');
    setError('');
    try { await api.post('/api/chat/clear'); recoveredHistory.current = false; setMessages([]); }
    catch { setError('Could not clear the conversation. Please try again.'); }
    finally { setBusy(''); }
  }
  function downloadNotes() {
    const blob = new Blob([notes.map(n => n.text).join('\n\n---\n\n')], { type: 'text/markdown' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `${title}-notes.md`; link.click(); URL.revokeObjectURL(link.href);
  }
  function saveNoteEdit(event) {
    event.preventDefault();
    const text = noteAction?.text.trim();
    if (!text) return;
    setNotes(current => current.map(note => note.id === noteAction.id ? { ...note, text } : note));
    setNoteAction(null);
  }

  function deleteNote(id) {
    setNotes(current => current.filter(note => note.id !== id));
    setNoteAction(null);
  }
  if (!hydrated) return (
    <div className="app-shell">
      <header className="topbar"><div className="brand"><span className="brand-icon"><FiBookOpen aria-hidden="true" /></span>CodeMentor</div></header>
      <main className="notebook-startup">
        <span className="indexing-wheel" aria-hidden="true" />
        <h1>{recovering ? 'Restoring your notebook' : 'Opening your workspace'}</h1>
        <p role="status">{recovering ? 'Restoring your source index.' : browserWorkspace ? 'Loading your browser workspace.' : 'The backend may take about a minute to wake after being idle.'}</p>
      </main>
    </div>
  );

  return <div className="app-shell">
    <a className="skip-link" href="#chat" onClick={() => setTab('chat')}>Skip to chat</a>
    <header className="topbar">
      <div className="brand"><span className="brand-icon"><FiBookOpen aria-hidden="true" /></span>CodeMentor</div>
      <h1 className="project-name" title={title}>{files.length ? title : 'New notebook'}</h1>
      <span className={`connection ${connected ? 'online' : ''}`} role="status"><i />{connected === null ? 'Connecting' : connected ? 'Connected' : 'Offline'}</span>
      <ThemeToggle />
    </header>
    {busy === 'index' && (
      <div className="indexing-status">
        <span className="indexing-icon" aria-hidden="true"><FiLayers /></span>
        <ImportProgress progress={indexProgress || 'Indexing sources'} />
      </div>
    )}
    {backupNotice && <p className="error-banner" role="status">{backupNotice}</p>}
    <nav className="mobile-tabs" aria-label="Workspace panels">{['sources', 'chat', 'studio'].map(item => <button key={item} aria-current={tab === item ? 'page' : undefined} onClick={() => setTab(item)}>{item}</button>)}</nav>
    <Workspace sourcesHidden={sourcesHidden} studioHidden={studioHidden}>
      <aside id="sources-panel" className={`panel sources-panel ${tab === 'sources' ? 'mobile-active' : ''}`} aria-label="Sources">
        <div className="panel-heading"><h2>Sources</h2><PanelToggle panel="Sources" hidden={false} onChange={hideSources} /></div>
        {files.length > 0 && <div className="source-actions"><button ref={files.length && !indexed ? undefined : sourceAction} className="outline-button full" onClick={() => { setError(''); setModal(true); }} disabled={!!busy}><FiPlus aria-hidden="true" /> Add sources</button></div>}
        {files.length ? <>
          <div className="source-search"><FiSearch aria-hidden="true" /><input aria-label="Search source files" placeholder="Search sources" value={filter} onChange={e => setFilter(e.target.value)} /></div>
          <div className="source-caption"><span>{files.length} source files</span><span>{indexed ? 'Indexed' : busy === 'index' ? 'Indexing…' : 'Not indexed'}</span></div>
          <div className="file-list" ref={sourceScroll} onScroll={event => rememberScroll('sources', event)}>{files.filter(f => f.path.toLowerCase().includes(filter.toLowerCase())).map(file => <button type="button" className="file-row" key={file.path} title={file.path} disabled={!!busy} aria-label={'Ask about ' + file.path} onClick={() => draftFileQuestion(file.path)}><FileType path={file.path} /><span className="file-name"><strong>{file.path.split('/').pop()}</strong><small>{file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : 'Project root'}</small></span><span className="line-count">{file.lines} ln</span></button>)}{!files.some(f => f.path.toLowerCase().includes(filter.toLowerCase())) && <p className="muted empty-search">No matching source files.</p>}</div>
          <div className="index-area">{!indexed && <p><FiLayers aria-hidden="true" />{indexed ? 'Sources are ready for your questions.' : busy === 'index' ? 'Preparing sources for chat.' : 'Index your sources to start exploring.'}</p>}{indexed
      ? <span className="indexed-status"><FiCheck aria-hidden="true" /> Project indexed</span>
      : busy === 'index' ? null
      : <button ref={sourceAction} className="primary-button full" disabled={!!busy} onClick={indexProject}>
          {indexError ? 'Retry indexing' : 'Index project'}
        </button>}
    {indexError && <p className="index-error" role="alert">{indexError}</p>}</div>
        </> : <div className="sources-empty">
          <h3>Bring your own project</h3>
          <button disabled={!!busy} ref={sourceAction} onClick={() => openSources('github')}><FiGithub />Import from GitHub</button>
          <button disabled={!!busy} onClick={() => openSources('zip')}><FiUpload />Upload a ZIP</button>
          <div className="source-guide">
            <h3>How it works</h3>
            <ol>
              <li>Choose a public repository or a ZIP of your code.</li>
              <li>Ask a question or select a file to explore it.</li>
              <li>Save useful answers in Studio for revision.</li>
            </ol>
          </div>
        </div>}
            </aside>

      <section id="chat" className={`panel chat-panel ${tab === 'chat' ? 'mobile-active' : ''}`} aria-label="Chat">
        <div className="panel-heading"><div className="chat-title">
            <h2>Chat</h2>
            {sourcesHidden && <PanelToggle panel="Sources" hidden onChange={hideSources} />}
            {studioHidden && <PanelToggle panel="Studio" hidden onChange={hideStudio} />}
          </div><div className="chat-heading-actions"><span className="small-label">{ready ? files.length.toLocaleString() + ' files indexed' : ''}</span>{messages.length > 0 && <button className="icon-button" aria-label="Clear conversation" title="Clear conversation" disabled={!!busy} onClick={clearChat}><FiTrash2 aria-hidden="true" /></button>}</div></div>
        <div className="chat-scroll" ref={chatScroll} onScroll={event => rememberScroll('chat', event)} aria-busy={busy === 'chat'}>
          {!messages.length ? <div className="chat-welcome">{!files.length ? <>
            <div className="study-art" aria-hidden="true">
              <div className="code-sheet"><b>cards.js</b><code>function <em>flip</em>() {'{'}<br/>&nbsp; show(answer)<br/>{'}'}</code></div>
              <div className="quiz-sheet"><b>01 / 03</b>What is HTML?<span>Show answer</span></div>
            </div>
            <h2>See how websites<br/><em>really work.</em></h2>
            <p>Explore a real project file by file. Ask how a button works, where the styles live, or what happens after a click.</p>
            <div className="study-buttons">
              <button className="primary-button" disabled={!!busy} onClick={e => loadProject(e, true)}>{busy === 'import' ? <><span className="spinner" aria-hidden="true" />Opening example…</> : 'Try the flashcard example'}</button>
              <button className="outline-button" disabled={!!busy} onClick={() => openSources('github')}>Add sources</button>
            </div>
          </> : <>
          <h2>{ready ? 'What would you like to learn?' : 'Preparing your project'}</h2>
          <p>{ready ? 'Ask your own question or start with one of these.' : 'Your files are here. Indexing makes them searchable.'}</p>
          {!indexed ? <button className="primary-button" disabled={!!busy} onClick={indexProject}>{busy === 'index' ? <><span className='indexing-wheel' aria-hidden='true' />Indexing your sources…</> : <><FiLayers aria-hidden='true' />Index sources to start</>}</button> : <div className="suggestions">{(title === 'Study Cards' && files.some(f => f.path === 'cards.js')
            ? ['How does the Show answer button work?', 'How can I add another flashcard?', 'How do I change the button color?']
            : ['What does this project do?', 'How do the files work together?', 'Which file should I read first?']).map(q => <button key={q} onClick={() => ask(q)} disabled={!!busy || retrySeconds > 0}>{q}<FiChevronRight aria-hidden="true" /></button>)}</div>}</>}</div> : messages.map((m, i) => <article key={i} ref={i === messages.length - 1 && m.role === 'ai' ? newestAnswer : null} className={`message ${m.role}`}><div className="message-author">{m.role === 'ai' ? <><FiBookOpen aria-hidden="true" />CodeMentor</> : 'You'}</div><div className="message-content"><AnswerMarkdown text={m.text} assistant={m.role === 'ai'} /></div>{m.sources?.length > 0 && <details className="citations"><summary>{m.sources.length} referenced source{m.sources.length > 1 ? 's' : ''}</summary>{m.sources.map(s => <button type="button" className="citation-link" key={s} disabled={!!busy || !ready} onClick={() => draftFileQuestion(s)}><FiFileText aria-hidden="true" />{s}</button>)}</details>}{m.role === 'ai' && <button className="text-button" disabled={notes.some(n => n.text === m.text)} onClick={() => setNotes(old => [...old, { id: crypto.randomUUID(), text: m.text }])}><FiPlus aria-hidden="true" />{notes.some(n => n.text === m.text) ? 'Saved to notes' : 'Save to note'}</button>}</article>)}
          {busy === 'chat' && playback.current && <LiveReply playback={playback.current} panel={chatScroll} follow={followAnswer} />}
        </div>
        {(error || retrySeconds > 0) && !modal && <div className={`error-banner${retryUntil ? ' chat-retry-banner' : ''}`}>
          {error && <span role="alert">{error}</span>}
          {retrySeconds > 0 ? <span className="chat-retry-timer" role="timer" aria-label="Time until you can retry">Retry in {formatRetryTime(retrySeconds)}</span>
            : retryUntil > 0 && <span className="chat-retry-ready" role="status">You can send your question again.</span>}
        </div>}
        {files.length > 0 && <div className="composer-area">
          <form className={`composer ${!ready ? 'unavailable' : ''}`} onSubmit={e => { e.preventDefault(); ask(); }}><label className="sr-only" htmlFor="question">Ask about your codebase</label><textarea id="question" ref={composer} rows="1" value={question} onChange={e => setQuestion(e.target.value)} disabled={!files.length || !!busy} placeholder={ready ? 'Ask about your codebase…' : 'Draft a question while your files are indexed…'} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!e.nativeEvent.isComposing && e.keyCode !== 229) ask(); } }} /><div className="composer-bottom"><span>{retrySeconds > 0 ? 'Question saved as a draft' : ready ? files.length + ' sources' : files.length ? 'Index sources to send' : 'Add sources to start'}</span><button type="submit" className="send-button" aria-label="Send question" disabled={!ready || !!busy || retrySeconds > 0 || !question.trim()}><FiArrowUp aria-hidden="true" /></button></div></form><p className="composer-caption">Answers are based on your sources. Always review important details.</p></div>}
      </section>

      <aside id="studio-panel" className={`panel studio-panel ${tab === 'studio' ? 'mobile-active' : ''}`} aria-labelledby="studio-title">
        <div className="panel-heading"><h2 id="studio-title">Studio</h2><PanelToggle panel="Studio" hidden={false} onChange={hideStudio} /></div>
        <div className="studio-content" ref={studioScroll} onScroll={event => rememberScroll('studio', event)}>
          <h3 className="studio-actions-heading" id="studio-actions-title">Ask about this project</h3>
          <div className="studio-actions" role="group" aria-labelledby="studio-actions-title">
            {tools.map(({ title: label, theme, description, prompt }) => (
              <button key={label} type="button" className={`studio-action studio-action--${theme}`} disabled={!ready || !!busy || retrySeconds > 0} onClick={() => ask(prompt)}>
                <span>{label}</span>
                <small>{description}</small>
              </button>
            ))}
          </div>
          {!ready && (
            <button type="button" className="outline-button full studio-source-action" disabled={!!busy} onClick={goToSources}>
              {busy === 'index' ? 'Indexing sources…' : files.length ? 'Go to source indexing' : 'Go to Add sources'}
            </button>
          )}
          <section className="studio-notes" aria-labelledby="studio-notes-title">
            <div className="studio-notes-heading">
              <h3 id="studio-notes-title">Saved notes <span key={notes.length} className="studio-note-count">{notes.length}</span></h3>
              {notes.length > 0 && <button type="button" className="text-button download-notes" onClick={downloadNotes}><FiDownload aria-hidden="true" /> Export notes</button>}
            </div>
            {notes.length ? (
              <div className="notes-list">
                {notes.map(note => (
                  <details className="saved-note" key={note.id}>
                    <summary><FiFileText aria-hidden="true" />{note.text.replace(/[#*`]/g, '').split('\n').find(Boolean)?.slice(0, 65) || 'Saved answer'}</summary>
                    {noteAction?.id === note.id && noteAction.kind === 'edit' ? (
                      <form className="studio-note-edit" onSubmit={saveNoteEdit}>
                        <label htmlFor="studio-note-text">Note text</label>
                        <textarea id="studio-note-text" autoFocus rows={6} value={noteAction.text}
                          onChange={event => setNoteAction({ ...noteAction, text: event.target.value })} />
                        <div className="studio-note-actions">
                          <button type="button" className="text-button" onClick={() => setNoteAction(null)}>Cancel</button>
                          <button type="submit" className="text-button" disabled={!noteAction.text.trim()}>Save changes</button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="note-body"><AnswerMarkdown note text={note.text} /></div>
                        {noteAction?.id === note.id && noteAction.kind === 'delete' ? (
                          <div className="studio-note-confirm">
                            <p>Delete this saved note?</p>
                            <div className="studio-note-actions">
                              <button type="button" className="text-button" onClick={() => setNoteAction(null)}>Cancel</button>
                              <button type="button" className="text-button studio-note-delete" onClick={() => deleteNote(note.id)}>Delete note</button>
                            </div>
                          </div>
                        ) : (
                          <div className="studio-note-actions">
                            <button type="button" className="text-button" onClick={() => setNoteAction({ kind: 'edit', id: note.id, text: note.text })}><FiEdit2 aria-hidden="true" /> Edit</button>
                            <button type="button" className="text-button studio-note-delete" onClick={() => setNoteAction({ kind: 'delete', id: note.id })}><FiTrash2 aria-hidden="true" /> Delete</button>
                          </div>
                        )}
                      </>
                    )}
                  </details>
                ))}
              </div>
            ) : (
              <div className="studio-notes-empty">
                <FiMessageSquare aria-hidden="true" />
                <div><strong>No saved notes yet</strong><p>Select <b>Save to note</b> under a chat answer to keep it here.</p></div>
              </div>
            )}
          </section>
        </div>
      </aside>
    </Workspace>

    <dialog
      className="source-dialog"
      ref={dialog}
      onCancel={event => { event.preventDefault(); closeModal(); }}
      onClick={event => { if (event.target === dialog.current) closeModal(); }}
      aria-labelledby="source-dialog-title"
      aria-describedby="source-dialog-description"
    >
      <div className="source-dialog-inner">
        <header className="source-dialog-header">
          <div>
            <h2 id="source-dialog-title">Add sources</h2>
            <p id="source-dialog-description">Upload a ZIP or import a public GitHub repository.</p>
          </div>
          <button type="button" className="icon-button" autoFocus aria-label="Close add sources" disabled={!!busy} onClick={closeModal}>
            <FiX aria-hidden="true" />
          </button>
        </header>
        <div className="source-methods" role="group" aria-label="Source type">
          <button type="button" aria-pressed={method === 'zip'} disabled={!!busy} onClick={() => { setMethod('zip'); setError(''); }}>
            <FiUpload aria-hidden="true" /> ZIP archive
          </button>
          <button type="button" aria-pressed={method === 'github'} disabled={!!busy} onClick={() => { setMethod('github'); setError(''); }}>
            <FiGithub aria-hidden="true" /> GitHub
          </button>
        </div>
        <form noValidate onSubmit={loadProject} aria-busy={busy === 'import'}>
          {method === 'zip' ? (
            <div
              className="source-drop"
              onDragOver={event => {
                event.preventDefault();
                if (!busy) event.currentTarget.classList.add('dragging');
              }}
              onDragLeave={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.classList.remove('dragging');
              }}
              onDrop={event => { event.preventDefault(); event.currentTarget.classList.remove('dragging'); if (!busy) selectZip(event.dataTransfer.files[0]); }}
            >
              <FiUpload aria-hidden="true" />
              <div className="source-drop-text">
                <strong>{zip ? zip.name : 'Drop your ZIP archive here'}</strong>
                <span id="source-field-hint">{zip ? 'ZIP archive selected' : browserWorkspace ? `Up to ${MAX_SOURCE_MIB} MiB of readable source. Media and build folders are skipped.` : 'Use a .zip file containing your project’s source code.'}</span>
              </div>
              <input className="sr-only" id="source-zip" type="file" accept=".zip" disabled={!!busy}
                aria-invalid={!!error} aria-describedby={error ? 'source-field-hint source-error' : 'source-field-hint'}
                onChange={event => { selectZip(event.target.files[0]); event.target.value = ''; }} />
              <label className="outline-button source-file-picker" htmlFor="source-zip">
                {zip ? 'Change ZIP file' : 'Choose ZIP file'}
              </label>
            </div>
          ) : (
            <div className="repo-field">
              <label htmlFor="repo-url">Public GitHub repository URL</label>
              <input id="repo-url" type="url" placeholder="https://github.com/owner/repository" value={url}
                onChange={event => { setUrl(event.target.value); setError(''); }} disabled={!!busy}
                aria-invalid={!!error} aria-describedby={error ? 'source-error' : undefined} />
            </div>
          )}
          {error && <p id="source-error" className="form-error" role="alert">{error}</p>}
          {busy === 'import' && <ImportProgress progress={importStatus} />}
          {connected === false && <p className="form-error" role="status">The backend is offline. Reconnect before adding sources.</p>}
          <footer className="source-dialog-footer">
            {files.length > 0 && <p>Adding a project replaces the current sources, conversation, and notes.</p>}
            <div className="source-dialog-actions">
              <button type="button" className="outline-button" disabled={!!busy && (busy !== 'import' || !browserWorkspace)}
                onClick={() => busy === 'import' ? importRequest.current?.abort() : closeModal()}>Cancel</button>
              <button type="submit" className="primary-button" disabled={!!busy || connected !== true}>
                {busy === 'import' ? <><span className="spinner" />Adding project…</> : method === 'zip' ? 'Upload project' : 'Import repository'}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </dialog>
  </div>;
}

import './notebook-polish.css';
import './study.css';
import './motion.css';
