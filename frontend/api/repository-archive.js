const MAX_BYTES = 4 * 1024 * 1024;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ detail: 'Use POST.' });
  const url = typeof req.body?.repo_url === 'string' && req.body.repo_url.trim();
  const match = url && /^https:\/\/github\.com\/([\w-]+)\/([\w.-]+)\/?$/i.exec(url);
  if (!match || /^\.+$/.test(match[2])) return res.status(400).json({ detail: 'Enter a public GitHub repository URL.' });

  const owner = match[1];
  const repository = match[2].replace(/\.git$/i, '');
  try {
    const upstream = await fetch(`https://codeload.github.com/${owner}/${repository}/zip/HEAD`, {
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!upstream.ok) return res.status(400).json({ detail: 'GitHub could not open that public repository.' });
    const parts = [];
    let size = 0;
    for await (const part of upstream.body) {
      size += part.byteLength;
      if (size > MAX_BYTES) return res.status(413).json({ detail: 'This repository is too large for direct import. Upload a smaller ZIP of its source files.' });
      parts.push(part);
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(Buffer.concat(parts, size));
  } catch {
    return res.status(502).json({ detail: 'GitHub import could not be completed. Try again or upload a ZIP.' });
  }
}
