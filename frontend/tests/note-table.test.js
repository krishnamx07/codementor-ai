import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import noteTableLabels from '../src/noteTableLabels.js';

test('Studio repeats formatted column names and preserves paths and emphasis', () => {
  const text = '| Layer | **Technology** | Evidence |\n|---|---|---|\n| Android app | Kotlin | `launcher/build.gradle` |\n| Build system | Gradle | **plugins** |';
  const html = renderToStaticMarkup(createElement(Markdown, {
    remarkPlugins: [gfm], rehypePlugins: [noteTableLabels],
  }, text));
  assert.equal(html.match(/class="note-field"/g)?.length, 6);
  assert.ok(html.includes('aria-hidden="true">Technology</span>Kotlin'));
  assert.ok(html.includes('Evidence</span><code>launcher/build.gradle</code>'));
  assert.ok(html.includes('Evidence</span><strong>plugins</strong>'));
});
