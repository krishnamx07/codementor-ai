export const MAX_SOURCE_MIB = 64;
const MAX_SOURCE_BYTES = MAX_SOURCE_MIB * 1024 * 1024;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_SOURCE_FILES = 10000;
const MAX_ZIP_ENTRIES = 100000;
const extensions = /\.(py|js|jsx|mjs|cjs|ts|tsx|vue|svelte|astro|java|c|cpp|h|hpp|go|rb|php|cs|rs|kt|swift|html|css|scss|json|md|mdx|txt|yml|yaml|sql|toml|sh|xml|gradle|properties)$/i;
const excluded = new Set(['node_modules', '.git', 'venv', 'env', '.venv', '__pycache__', 'dist', 'build', '.next', 'target', '.idea', '.vscode', 'coverage', 'vendor']);
const decoder = new TextDecoder();

function eligible(path, size) {
  if (!path || path.length > 1024 || !Number.isSafeInteger(size) || size < 0 || size > MAX_FILE_BYTES) return false;
  const parts = path.split('/');
  return !path.includes('\\') && !path.includes('\0') &&
    !parts.some(part => !part || part === '.' || part === '..' || excluded.has(part) || part.startsWith('.env')) &&
    (extensions.test(path) || /^(Dockerfile|Makefile|Gemfile)$/i.test(parts.at(-1)));
}

function checkSourceBudget(count, size) {
  if (count > MAX_SOURCE_FILES || size > MAX_SOURCE_BYTES) {
    throw new Error(`This project exceeds 10,000 source files or ${MAX_SOURCE_MIB} MiB of readable source. Import a smaller project.`);
  }
}

function sourceFile(path, data) {
  const content = decoder.decode(data);
  const lines = content ? content.split(/\r\n|\r|\n/).length - Number(/[\r\n]$/.test(content)) : 0;
  return { path, content, lines, size_bytes: data.byteLength, data };
}

export async function readZip(archive) {
  if (!archive) throw new Error('Choose a ZIP file to continue.');
  const { BlobReader, ZipReader } = await import('@zip.js/zip.js');
  const zip = new ZipReader(new BlobReader(archive));
  let count = 0;
  let size = 0;
  const sources = [];
  const paths = new Set();
  try {
    for await (const entry of zip.getEntriesGenerator()) {
      if (++count > MAX_ZIP_ENTRIES) throw new Error('The ZIP has more than 100,000 entries.');
      const { filename, uncompressedSize } = entry;
      if (entry.directory || paths.has(filename) || !eligible(filename, uncompressedSize)) continue;
      checkSourceBudget(sources.length + 1, size + uncompressedSize);
      const parts = new Uint8Array(uncompressedSize);
      let offset = 0;
      const output = new WritableStream({
        write(chunk) {
          if (offset + chunk.byteLength > parts.byteLength) throw new Error('A ZIP entry exceeded its declared size.');
          parts.set(chunk, offset);
          offset += chunk.byteLength;
        },
      });
      await entry.getData(output, { checkSignature: true, useWebWorkers: false });
      if (offset !== uncompressedSize) throw new Error('A ZIP entry did not match its declared size.');
      size += offset;
      paths.add(filename);
      sources.push(sourceFile(filename, parts));
    }
  } finally {
    await zip.close();
  }
  return sources;
}

async function githubJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if ([403, 429].includes(response.status)) throw new Error('GitHub is limiting requests. Try again later or download and upload the repository ZIP.');
  if (!response.ok) throw new Error('GitHub could not open that public repository.');
  return response.json();
}

export async function readGitHub(url) {
  const match = /^https:\/\/github\.com\/([\w-]+)\/([\w.-]+)\/?$/i.exec(url?.trim());
  const repoName = match?.[2].replace(/\.git$/i, '');
  if (!repoName || /^\.+$/.test(repoName)) throw new Error('Enter a public GitHub repository URL.');
  const repo = `${match[1]}/${repoName}`;
  const base = `https://api.github.com/repos/${repo}`;
  const commit = await githubJson(`${base}/commits/HEAD`);
  const { tree, truncated } = await githubJson(`${base}/git/trees/${commit.commit.tree.sha}?recursive=1`);
  if (truncated) throw new Error('GitHub could not return the full file list. Download the repository and import its ZIP instead.');
  const entries = tree.filter(entry => entry.type === 'blob' && entry.mode !== '120000' && eligible(entry.path, entry.size));
  checkSourceBudget(entries.length, entries.reduce((sum, entry) => sum + entry.size, 0));
  const sources = new Array(entries.length);
  const pending = entries.entries();
  const controller = new AbortController();
  const download = async () => {
    for (const [position, entry] of pending) {
      const path = entry.path.split('/').map(encodeURIComponent).join('/');
      const response = await fetch(`https://raw.githubusercontent.com/${repo}/${commit.sha}/${path}`, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
      });
      if (!response.ok || !response.body) throw new Error(`GitHub could not download ${entry.path}. Try again or upload the repository ZIP.`);
      const data = new Uint8Array(entry.size);
      let offset = 0;
      for await (const chunk of response.body) {
        if (offset + chunk.byteLength > data.byteLength) throw new Error(`GitHub returned an unexpected size for ${entry.path}.`);
        data.set(chunk, offset);
        offset += chunk.byteLength;
      }
      if (offset !== data.byteLength) throw new Error(`GitHub returned an incomplete file for ${entry.path}.`);
      sources[position] = sourceFile(entry.path, data);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(8, entries.length) }, download));
  } finally {
    controller.abort();
  }
  return sources;
}

export async function sourceBackup(files) {
  const { BlobWriter, Uint8ArrayReader, ZipWriter } = await import('@zip.js/zip.js');
  const zip = new ZipWriter(new BlobWriter('application/zip'));
  for (const { path, data } of files) {
    await zip.add(path, new Uint8ArrayReader(data), { level: 1, useWebWorkers: false });
  }
  return zip.close();
}
