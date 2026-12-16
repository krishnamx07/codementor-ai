import { readGitHub, readZip, sourceBackup } from './projectSources.js';
import { projectContext, projectIntent } from './projectContext.js';
const stopWords = new Set('the a an is are was in of to and or for on it this me please what how does with from show project code explain'.split(' '));

function terms(text) {
  return (text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter(term => term.length > 1 && !stopWords.has(term));
}

async function buildIndex(files, onProgress) {
  const chunks = [];
  const postings = new Map();
  const overviewChunks = [];
  let sliceStart = performance.now();
  let lastUpdate = sliceStart;
  let completed = 0;
  onProgress?.({ completed, total: files.length });
  for (const { path, content } of files) {
    const pathTerms = new Set(terms(path));
    const overview = /(^|\/)readme\./i.test(path);
    for (let start = 0; start < content.length; start += 800) {
      if (performance.now() - sliceStart >= 24) {
        if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
        else await new Promise(resolve => setTimeout(resolve, 0));
        sliceStart = performance.now();
      }
      const text = content.slice(start, start + 1000).trim();
      if (!text) continue;
      const chunkId = chunks.length;
      const words = new Set([...pathTerms, ...terms(text)]);
      for (const word of words) {
        const matches = postings.get(word);
        if (matches === undefined) postings.set(word, chunkId);
        else if (typeof matches === 'number') postings.set(word, [matches, chunkId]);
        else matches.push(chunkId);
      }
      chunks.push({ path, text, pathTerms });
      if (overview) overviewChunks.push(chunkId);
      if (start + 1000 >= content.length) break;
    }
    completed += 1;
    const now = performance.now();
    if (now - lastUpdate >= 150 || completed === files.length) {
      lastUpdate = now;
      onProgress?.({ completed, total: files.length });
    }
  }
  if (!chunks.length) throw new Error('No source files are available to index.');
  return { chunks, postings, overviewChunks };
}

function search({ chunks, postings, overviewChunks }, question, count) {
  const query = [...new Set(terms(question))];
  const scores = new Float64Array(chunks.length);
  for (const chunkId of overviewChunks) scores[chunkId] = 0.15;
  for (const term of query) {
    const matches = postings.get(term);
    if (matches === undefined) continue;
    const ids = typeof matches === 'number' ? [matches] : matches;
    const weight = Math.log1p(chunks.length / ids.length);
    for (const chunkId of ids) scores[chunkId] += weight * (chunks[chunkId].pathTerms.has(term) ? 2 : 1);
  }
  const best = [];
  for (let chunkId = 0; chunkId < chunks.length; chunkId += 1) {
    const score = scores[chunkId];
    if (best.length === count && score <= scores[best.at(-1)]) continue;
    const position = best.findIndex(id => score > scores[id]);
    best.splice(position < 0 ? best.length : position, 0, chunkId);
    if (best.length > count) best.pop();
  }
  return best.map(chunkId => chunks[chunkId]);
}

export function createBrowserWorkspace(remote) {
  let archive;
  let files = [];
  let index;
  let history = [];
  const snapshot = () => ({ data: { files: files.map(({ path, size_bytes, lines }) => ({ path, size_bytes, lines })), indexed: Boolean(index) } });

  return {
    async get(path) {
      if (path === '/api/project-backup') {
        archive ??= sourceBackup(files);
        return { data: await archive };
      }
      if (path === '/api/chat/history') return { data: { history } };
      return snapshot();
    },

    async post(path, body, { signal, onProgress } = {}) {
      try {
        if (path === '/api/upload-zip' || path === '/api/import-github') {
          const github = path === '/api/import-github';
          const imported = github ? await readGitHub(body.repo_url, { signal, onProgress }) : await readZip(body.get('file'), { signal });
          signal?.throwIfAborted();
          if (!imported.length) throw new Error('No readable source files were found.');
          archive = undefined;
          files = imported;
          index = undefined;
          history = [];
          return snapshot();
        }
        if (path === '/api/index-project') {
          await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
          index = await buildIndex(files, onProgress);
          history = [];
          return { data: {} };
        }
        if (path === '/api/chat/clear') {
          history = [];
          return { data: {} };
        }
        if (path === '/api/chat') {
          if (!index) throw new Error('Index your sources before sending a question.');
          const [question, guidance] = body.question.split('\n\nShow the high-level architecture', 2);
          const conversation = body.history ?? history;
          const lengthFollowUp = /^(?:explain|expand|rewrite)(?:\s+(?:it|that|this|the answer))?\s+in\s+\d{1,5}\s+words[.!]?$/i.test(question.trim());
          const priorQuestion = lengthFollowUp ? conversation.findLast(message => message.role === 'user')?.text : null;
          const sourceQuestion = priorQuestion || question;
          const intent = guidance === undefined ? projectIntent(sourceQuestion) : null;
          const chunks = search(index, sourceQuestion, intent ? 24 : 5);
          if (guidance !== undefined) {
            chunks.push(...search(index, 'entry point workflow frontend backend database services model data flow pipeline ingestion', 6));
            const overview = files.find(file => /^readme\./i.test(file.path));
            if (overview) chunks.unshift({ path: overview.path, text: overview.content.slice(0, 4500) });
          }
          const context = intent ? projectContext(files, intent, chunks)
            : [...new Map(chunks.map(({ path, text }) => [path + '\n' + text, { path, text }])).values()];
          const previous = conversation.slice(-6).map(({ role, text }) => ({ role, text: text.slice(0, 2200) }));
          const response = await remote.post('/api/answer', { question: body.question, context, history: previous });
          history = [...previous, { role: 'user', text: question }, { role: 'ai', text: response.data.answer, sources: response.data.sources }];
          return response;
        }
        throw new Error('Unknown workspace action.');
      } catch (error) {
        if (error.response?.data instanceof Blob) {
          try { error.response.data = JSON.parse(await error.response.data.text()); } catch { /* use the request error */ }
        }
        if (!error.response) error.response = { data: { detail: error.message } };
        throw error;
      }
    },
  };
}
