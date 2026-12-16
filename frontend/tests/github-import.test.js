import test from 'node:test';
import assert from 'node:assert/strict';
import { readGitHub, sourceBackup } from '../src/api/projectSources.js';

const url = 'https://github.com/example/test';
async function archive() {
  const zip = await sourceBackup([{ path: 'test-HEAD/example.js', data: new TextEncoder().encode('hello') }]);
  return new Response(zip);
}

test('a stalled ZIP retries once without switching to individual downloads', async t => {
  let tick;
  t.mock.method(globalThis, 'setInterval', fn => { tick = fn; return 1; });
  t.mock.method(globalThis, 'clearInterval', () => {});
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (path, {signal}) => {
    assert.equal(path, '/github-archive/example/test');
    if (++calls === 1) {
      now += 31000;
      tick();
      signal.throwIfAborted();
    }
    return archive();
  });
  assert.equal((await readGitHub(url))[0].content, 'hello');
  assert.equal(calls, 2);
});

test('active transfer continues beyond 60 seconds', async t => {
  const bytes = new Uint8Array(await (await archive()).arrayBuffer());
  let now = 0, tick, offset = 0;
  t.mock.method(globalThis, 'setInterval', fn => { tick = fn; return 1; });
  t.mock.method(globalThis, 'clearInterval', () => {});
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async (_, {signal}) => new Response(new ReadableStream({
    pull(controller) {
      now += 15000;
      tick();
      signal.throwIfAborted();
      controller.enqueue(bytes.slice(offset, offset + 20));
      offset += 20;
      if (offset >= bytes.length) controller.close();
    }
  }, { highWaterMark: 0 }), { headers: { 'Content-Type': 'application/zip' } }));
  assert.equal((await readGitHub(url))[0].content, 'hello');
  assert.ok(now > 60000);
});

test('cancel stops retries and fallback', async t => {
  const controller = new AbortController();
  const request = t.mock.method(globalThis, 'fetch', async () => {
    controller.abort();
    controller.signal.throwIfAborted();
  });
  await assert.rejects(readGitHub(url, {signal:controller.signal}), { name: 'AbortError' });
  assert.equal(request.mock.callCount(), 1);
});

test('two temporary failures still allow individual file downloads', async t => {
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async path => {
    if (path.startsWith('/github-archive/')) {
      attempts++;
      return new Response(null, { status: 503 });
    }
    if (path.endsWith('/commits/HEAD')) return Response.json({sha:'abc', commit:{tree:{sha:'def'}}});
    if (path.endsWith('/trees/def?recursive=1')) return Response.json({tree:[{path:'test.js',type:'blob',size:2}]});
    assert.equal(path, 'https://raw.githubusercontent.com/example/test/abc/test.js');
    return new Response('ok');
  });
  const files = await readGitHub(url);
  assert.equal(attempts, 2);
  assert.equal(files[0].content, 'ok');
});

test('entry tracking handles split ZIP headers and excludes the unfinished entry', async () => {
  const { entryCounter } = await import('../src/api/progress.js');
  const count = entryCounter();
  assert.equal(count([80, 75]), 0);
  assert.equal(count([3, 4, 0, 80, 75, 3]), 0);
  assert.equal(count([4, 80, 75, 1, 2]), 1);
});

test('time estimates use measured throughput and restart for each stage', async t => {
  const { stageProgress } = await import('../src/api/progress.js');
  let now = 100;
  t.mock.method(performance, 'now', () => now);
  const updates = [];
  const report = stageProgress('Download', p => updates.push(p));
  now += 1000;
  report(25, null);
  assert.equal(updates.at(-1).seconds, null);
  now += 1000;
  report(50, 200);
  assert.equal(updates.at(-1).seconds, 6);
  const index = stageProgress('Index', p => updates.push(p));
  now += 1000;
  index(50, 100);
  assert.equal(updates.at(-1).seconds, 1);
  index(100, 100);
  assert.equal(updates.at(-1).seconds, 0);
});
