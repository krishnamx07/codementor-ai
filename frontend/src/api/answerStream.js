/** Read newline-delimited records even when a UTF-8 character spans chunks. */
export async function* lines(body) {
  const decoder = new TextDecoder();
  let pending = '';
  for await (const bytes of body) {
    const parts = (pending + decoder.decode(bytes, { stream: true })).split('\n');
    pending = parts.pop();
    for (const line of parts) yield line.trimEnd();
  }
  pending += decoder.decode();
  if (pending) yield pending.trimEnd();
}

export async function* providerText(body) {
  for await (const line of lines(body)) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (data === '[DONE]') return;
    const event = JSON.parse(data);
    if (event.error) throw new Error('Provider stream failed');
    // Only forward the visible reply, never provider metadata or reasoning.
    const text = event.choices?.[0]?.delta?.content;
    if (typeof text === 'string' && text) yield text;
  }
  throw new Error('Incomplete provider stream');
}

export async function requestAnswer(remote, payload, onText) {
  if (!onText) return remote.post('/api/answer', payload);
  const response = await fetch(remote.getUri({ url: '/api/answer' }), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, stream: true }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(data.detail || 'Could not generate an answer.');
    error.response = { status: response.status, data, headers: Object.fromEntries(response.headers) };
    throw error;
  }
  if (response.headers.get('content-type')?.includes('application/json')) {
    return { data: await response.json() };
  }
  let answer = '';
  for await (const line of lines(response.body)) {
    if (!line) continue;
    const event = JSON.parse(line);
    if (event.done && answer) return { data: { answer, sources: event.sources } };
    if (event.text) {
      answer += event.text;
      onText(answer);
    }
  }
  throw new Error('The answer was interrupted. Please send your question again.');
}
