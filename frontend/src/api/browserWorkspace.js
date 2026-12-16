import { strToU8, unzip, zipSync } from 'fflate';

const MAX_ARCHIVE = 8 * 1024 * 1024;
const MAX_EXPANDED = 24 * 1024 * 1024;
const extensions = /\.(py|js|jsx|ts|tsx|java|c|cpp|h|hpp|go|rb|php|cs|rs|kt|swift|html|css|json|md|txt|ya?ml|sql|toml|sh)$/i;
const excluded = new Set(['node_modules', '.git', 'venv', 'env', '.venv', '__pycache__', 'dist', 'build', '.next', 'target', '.idea', '.vscode', 'coverage']);
const stopWords = new Set('the a an is are was in of to and or for on it this me please what how does with from show project code explain'.split(' '));

function terms(text) {
  return (text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter(term => term.length > 1 && !stopWords.has(term));
}

async function readProject(archive, github) {
  if (!archive || archive.size > MAX_ARCHIVE) throw new Error('Choose a ZIP smaller than 8 MB.');
  const bytes = new Uint8Array(await archive.arrayBuffer());
  let total = 0;
  let entries = 0;
  const contents = await new Promise((resolve, reject) => unzip(bytes, {
    filter({ name, originalSize }) {
      total += originalSize;
      entries += 1;
      if (total > MAX_EXPANDED || entries > 4000) throw new Error('The archive is too large after extraction.');
      const parts = name.split('/');
      return originalSize <= 500000 && extensions.test(name) &&
        !parts.some(part => excluded.has(part) || part === '..' || part.startsWith('.env')) &&
        !name.startsWith('/') && !name.includes('\\');
    },
  }, (error, result) => error ? reject(error) : resolve(result)));

  const decoder = new TextDecoder();
  const files = Object.entries(contents).map(([name, data]) => {
    const path = github ? name.slice(name.indexOf('/') + 1) : name;
    const content = decoder.decode(data);
    const lines = content ? content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n$/, '').split('\n').length : 0;
    return { path, content, lines, size_bytes: data.length };
  });
  if (!files.length) throw new Error('No readable source files were found.');
  return files;
}

function buildIndex(files) {
  const chunks = [];
  const frequency = new Map();
  for (const { path, content } of files) {
    const pathTerms = new Set(terms(path));
    for (let start = 0; start < content.length; start += 800) {
      const text = content.slice(start, start + 1000).trim();
      if (!text) continue;
      const words = new Set([...pathTerms, ...terms(text)]);
      for (const word of words) frequency.set(word, (frequency.get(word) || 0) + 1);
      chunks.push({ path, text, pathTerms, words });
      if (chunks.length > 3000) throw new Error('This project is too large to index. Try a smaller source ZIP.');
      if (start + 1000 >= content.length) break;
    }
  }
  if (!chunks.length) throw new Error('No source files are available to index.');
  return { chunks, frequency };
}

function search({ chunks, frequency }, question, count) {
  const query = [...new Set(terms(question))];
  return chunks.map(chunk => ({
    chunk,
    score: query.reduce((score, term) => score + (chunk.words.has(term)
      ? (chunk.pathTerms.has(term) ? 2 : 1) * Math.log1p(chunks.length / frequency.get(term))
      : 0), /(^|\/)readme\./i.test(chunk.path) ? 0.15 : 0),
  })).sort((a, b) => b.score - a.score).slice(0, count).map(({ chunk }) => chunk);
}

export function createBrowserWorkspace(remote) {
  let archive;
  let files = [];
  let index;
  let history = [];
  const snapshot = () => ({ data: { files: files.map(({ path, size_bytes, lines }) => ({ path, size_bytes, lines })), indexed: Boolean(index) } });

  return {
    async get(path) {
      if (path === '/api/project-backup') return { data: archive };
      if (path === '/api/chat/history') return { data: { history } };
      return snapshot();
    },

    async post(path, body) {
      try {
        if (path === '/api/upload-zip' || path === '/api/import-github') {
          const github = path === '/api/import-github';
          const blob = github ? (await remote.post('/api/repository-archive', body, { responseType: 'blob' })).data : body.get('file');
          const imported = await readProject(blob, github);
          // Store the normalized paths so a GitHub archive restores like a ZIP upload.
          archive = github
            ? new Blob([zipSync(Object.fromEntries(imported.map(file => [file.path, strToU8(file.content)])))], { type: 'application/zip' })
            : blob;
          files = imported;
          index = undefined;
          history = [];
          return snapshot();
        }
        if (path === '/api/index-project') {
          await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
          index = buildIndex(files);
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
          const chunks = search(index, question, 5);
          if (guidance !== undefined) {
            chunks.push(...search(index, 'entry point workflow frontend backend database services model data flow pipeline ingestion', 6));
            const overview = files.find(file => /^readme\./i.test(file.path));
            if (overview) chunks.unshift({ path: overview.path, text: overview.content.slice(0, 4500) });
          }
          const context = [...new Map(chunks.map(({ path, text }) => [path + '\n' + text, { path, text }])).values()];
          const previous = (body.history ?? history).slice(-6).map(({ role, text }) => ({ role, text: text.slice(0, 2200) }));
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
