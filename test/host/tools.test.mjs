import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOME = await mkdtemp(join(tmpdir(), 'vg-tools-'));
process.env.VIDGLEAN_HOME = HOME;
after(async () => {
  await rm(HOME, { recursive: true, force: true });
});
const { toolsFor } = await import('../../src/host/tools.js');

function harness(overrides = {}) {
  const calls = [];
  const meta = { id: 'yt-abc', title: 'T', author: 'A', duration: 65, url: 'https://example.test/v', transcriptSource: 'youtube-auto:en', transcriptChars: 10, files: {} };
  const deps = {
    opIngest: async (p, o) => {
      calls.push(['ingest', p]);
      return { id: 'yt-abc', meta };
    },
    opLearn: async (p, o) => {
      calls.push(['learn', p]);
      return {
        id: 'yt-abc',
        meta,
        summary: { text: 'S' },
        notes: { notes: { title: 'N', chapters: [] } },
        cards: { cards: [{ q: 'Q', a: 'A' }] },
        quiz: { quiz: [{ q: 'Q', options: ['a'], answer: 'A', explain: 'E' }] },
      };
    },
    opSummary: async (p, o) => {
      calls.push(['summary', p]);
      return { text: 'S' };
    },
    opNotes: async (p, o) => {
      calls.push(['notes', p]);
      return { notes: { title: 'N', chapters: [] } };
    },
    opCards: async (p, o) => {
      calls.push(['cards', p]);
      return { cards: [] };
    },
    opQuiz: async (p, o) => {
      calls.push(['quiz', p]);
      return { quiz: [] };
    },
    opAsk: async (p, o) => {
      calls.push(['ask', p]);
      return { text: 'A', citations: [] };
    },
    opExport: async (p, o) => {
      calls.push(['export', p]);
      return { path: '/tmp/notes.md', chars: 1 };
    },
    opDelete: async (p, o) => {
      calls.push(['delete', p]);
      return { deleted: true };
    },
    ...overrides,
  };
  // The tool surface is typed by defineTool for real DSH contexts; this lightweight harness passes a partial context.
  return { tool: /** @type {any} */ (toolsFor({ current: null }, deps)[0]), calls, meta };
}

test('tool schema declares ids array for pack', () => {
  const { tool } = harness();
  const ids = tool.parameters.properties.ids;
  assert.equal(ids.type, 'array');
  assert.equal(ids.items.type, 'string');
  assert.deepEqual(tool.parameters.required, ['action'], 'action stays required');
});

test('ingest dispatches to opIngest only (never summary/notes/cards/quiz)', async () => {
  const { tool, calls } = harness();
  const out = await tool.execute({ action: 'ingest', url: 'https://example.test/v' });
  assert.deepEqual(
    calls.map(([name]) => name),
    ['ingest']
  );
  assert.match(out, /已转写/);
});

test('learn routes to opLearn (which orchestrates ingest and the AI steps)', async () => {
  const { tool, calls } = harness();
  const out = await tool.execute({ action: 'learn', url: 'https://example.test/v' });
  assert.deepEqual(
    calls.map(([name]) => name),
    ['learn']
  );
  assert.match(out, /已处理/);
  assert.match(out, /AI 总结/);
});

test('learn keeps other results when one step fails', async () => {
  const { tool, calls } = harness({
    opLearn: async (p, o) => {
      calls.push(['learn', p]);
      const meta = { id: 'yt-abc', title: 'T', author: 'A', duration: 65, url: 'u', transcriptSource: 'x', transcriptChars: 1 };
      return { id: 'yt-abc', meta, summary: { text: 'S' }, notesError: 'notes failed' };
    },
  });
  const out = await tool.execute({ action: 'learn', url: 'https://example.test/v' });
  assert.deepEqual(
    calls.map(([name]) => name),
    ['learn']
  );
  assert.match(out, /知识点笔记未生成/);
});

test('ask, export, delete route to their own ops', async () => {
  const { tool, calls } = harness();
  await tool.execute({ action: 'ask', id: 'yt-abc', question: 'why' });
  await tool.execute({ action: 'export', id: 'yt-abc' });
  await tool.execute({ action: 'delete', id: 'yt-abc' });
  assert.deepEqual(
    calls.map(([name]) => name),
    ['ask', 'export', 'delete']
  );
  assert.equal(calls[0][1].question, 'why');
});

test('pack passes ids through and defaults to null', async () => {
  const seen = [];
  const { tool } = harness({
    buildKnowledgePack: async (ids, opts) => {
      seen.push([ids, opts]);
      return { dir: '/tmp/pack', manifest: { count: 1 } };
    },
  });
  await tool.execute({ action: 'pack', ids: ['a', 'b'], includeTranscript: true });
  await tool.execute({ action: 'pack' });
  assert.deepEqual(seen[0][0], ['a', 'b']);
  assert.equal(seen[0][1].includeTranscript, true);
  assert.equal(seen[1][0], null);
});

test('validation rejects a non-string action and accepts an unknown action gracefully', async () => {
  const { tool, calls } = harness();
  await assert.rejects(tool.execute({ action: 42 }), /must be/);
  assert.match(await tool.execute({ action: 'nope' }), /未知 action/);
  assert.equal(calls.length, 0);
});

test('unknown action and missing url return friendly errors', async () => {
  const { tool, calls } = harness();
  assert.match(await tool.execute({ action: 'learn' }), /缺少 url/);
  assert.match((await tool.execute({ action: 'doctor', url: 'x' })) ?? '', /.*/);
  assert.equal(calls.length, 0);
});

test('execute forwards the caller-owned AbortSignal to operations and rethrows AbortError', async () => {
  const seen = [];
  const { tool } = harness({
    opAsk: async (p, o) => {
      seen.push(o.signal);
      return { text: 'A', citations: [] };
    },
  });
  const ac = new AbortController();
  await tool.execute({ action: 'ask', id: 'yt-abc', question: 'why' }, { signal: ac.signal });
  assert.equal(seen.length, 1);
  assert.equal(seen[0], ac.signal, 'the exact signal object is forwarded');

  const { tool: t2 } = harness({
    opAsk: async () => {
      const e = new Error('cancelled');
      e.name = 'AbortError';
      throw e;
    },
  });
  await assert.rejects(t2.execute({ action: 'ask', id: 'yt-abc', question: 'why' }, { signal: new AbortController().signal }), (e) => /** @type {any} */ (e).name === 'AbortError');
});

test('execute turns a pre-aborted signal into a rejected AbortError, not an error string', async () => {
  const ac = new AbortController();
  ac.abort();
  const { tool } = harness({
    opIngest: async (_p, o) => {
      if (o.signal?.aborted) {
        const e = new Error('cancelled');
        e.name = 'AbortError';
        throw e;
      }
      return { id: 'x', meta: {} };
    },
  });
  await assert.rejects(tool.execute({ action: 'ingest', url: 'https://example.test/v' }, { signal: ac.signal }), (e) => /** @type {any} */ (e).name === 'AbortError');
});
