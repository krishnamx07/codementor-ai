import test from 'node:test';
import assert from 'node:assert/strict';
import { providerText, requestAnswer } from '../src/api/answerStream.js';
import { createPlayback } from '../src/api/playback.js';

async function* bytes(text) {
  for (const byte of new TextEncoder().encode(text)) yield Uint8Array.of(byte);
}

test('provider stream exposes only answer text and preserves split UTF-8', async () => {
  const events = [{ reasoning: 'internal' }, { content: 'Café ' }, { content: 'works' }];
  const body = events.map(delta => 'data: ' + JSON.stringify({ choices: [{ delta }] }) + '\r\n\r\n').join('');
  assert.deepEqual(await Array.fromAsync(providerText(bytes(body + 'data: [DONE]'))), ['Café ', 'works']);
  await assert.rejects(Array.fromAsync(providerText(bytes(body))), /Incomplete/);
});

const remote = { getUri: () => '/api/answer' };
test('partial updates arrive before the complete reply and citations', async t => {
  const updates = [];
  const body = '{"text":"First "}\n{"text":"word"}\n';
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(body + '{"done":true,"sources":["app.js"]}\n'));
  const result = await requestAnswer(remote, {}, value => updates.push(value));
  assert.deepEqual(updates, ['First ', 'First word']);
  assert.deepEqual(result.data, { answer: 'First word', sources: ['app.js'] });
  mock.mock.mockImplementation(async () => new Response(body));
  await assert.rejects(requestAnswer(remote, {}, () => {}), /interrupted/);
});

test('rate-limit response retains the retry countdown', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({detail:'Busy'}, {status:429,headers:{'Retry-After':'12'}}));
  await assert.rejects(requestAnswer(remote, {}, () => {}), e =>
    e.response.status === 429 && e.response.headers['retry-after'] === '12');
});

test('playback holds incomplete words and keeps markdown whitespace', async () => {
  const reply = createPlayback();
  const updates = [];
  reply.subscribe(() => updates.push(reply.snapshot()));
  reply.update('One tw');
  reply.update('One two\n\n**thr');
  await reply.complete('One two\n\n**three**');
  assert.deepEqual(updates, ['One ', 'One two\n\n', 'One two\n\n**three**']);
  reply.dispose();
});

test('skip drains queued words without revealing diagram JSON', async () => {
  const reply = createPlayback();
  const text = 'Here it is\n```architecture\n{"components": []}';
  reply.update(text);
  reply.skip();
  await reply.complete(text);
  assert.equal(reply.snapshot(), 'Here it is\n');
  reply.dispose();
});
