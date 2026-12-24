import test from 'node:test';
import assert from 'node:assert/strict';
import { parseJsonLoose, normalizeNotes } from '../../src/host/ai/json.ts';

test('parseJsonLoose: parses plain JSON objects, arrays and scalars', () => {
  assert.deepEqual(parseJsonLoose('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonLoose('  [1,2,3]  '), [1, 2, 3]);
  assert.equal(parseJsonLoose('42'), 42);
  assert.equal(parseJsonLoose('"hello"'), 'hello');
  assert.equal(parseJsonLoose('true'), true);
});

test('parseJsonLoose: strips ```json / ``` fences (with or without a language tag)', () => {
  assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonLoose('```\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonLoose('```JSON\n[1,2]\n```'), [1, 2]);
  // A fence whose body is followed by prose still recovers via the first-{...-last-} slice.
  assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```\n以上。'), { a: 1 });
});

test('parseJsonLoose: recovers JSON embedded in prose (object and array)', () => {
  assert.deepEqual(parseJsonLoose('Here is the JSON:\n{"a":1}\nDone.'), { a: 1 });
  assert.deepEqual(parseJsonLoose('Here you go: [1, 2, 3] thanks'), [1, 2, 3]);
  assert.deepEqual(parseJsonLoose('{"a":{"b":[1,2]}}'), { a: { b: [1, 2] } });
  // Prose with a broken brace first still finds the array later (object slice fails, array slice succeeds).
  assert.deepEqual(parseJsonLoose('see {not json} then [1,2,3]'), [1, 2, 3]);
});

test('parseJsonLoose: repairs trailing commas in objects and arrays', () => {
  assert.deepEqual(parseJsonLoose('{"a":1,}'), { a: 1 });
  assert.deepEqual(parseJsonLoose('[1,2,3,]'), [1, 2, 3]);
  assert.deepEqual(parseJsonLoose('{"a":[1,2,],"b":{"c":3,},}'), { a: [1, 2], b: { c: 3 } });
  assert.deepEqual(parseJsonLoose('说明 {\n  "a": 1,\n  "b": [1, 2,],\n}\n完'), { a: 1, b: [1, 2] });
});

test('parseJsonLoose: returns null for garbage, empty or non-JSON input', () => {
  assert.equal(parseJsonLoose('not json at all'), null);
  assert.equal(parseJsonLoose(''), null);
  assert.equal(parseJsonLoose('   '), null);
  assert.equal(parseJsonLoose(null), null);
  assert.equal(parseJsonLoose(undefined), null);
  assert.equal(parseJsonLoose('```\n```'), null);
  assert.equal(parseJsonLoose('prefix {oops} suffix'), null);
  assert.equal(parseJsonLoose('{'), null);
  assert.equal(parseJsonLoose('}'), null);
});

test('parseJsonLoose: empty object / array literals are valid JSON, not null', () => {
  assert.deepEqual(parseJsonLoose('{}'), {});
  assert.deepEqual(parseJsonLoose('[]'), []);
  assert.deepEqual(parseJsonLoose('说明：{}'), {});
  assert.deepEqual(parseJsonLoose('说明：[ ]'), []);
  // String values containing braces must not confuse plain JSON.parse.
  assert.deepEqual(parseJsonLoose('{"text":"a } b"}'), { text: 'a } b' });
});

test('normalizeNotes: trims and truncates fields to their documented limits', () => {
  const n = normalizeNotes({
    title: `  ${'t'.repeat(100)}  `,
    overview: '  overview  ',
    chapters: [{ start: '5', title: ` ${'c'.repeat(80)} `, summary: ' s ', points: [{ title: 'p'.repeat(100), detail: '  d  ', evidence: [{ t: '7', quote: 'q'.repeat(200) }] }] }],
    concepts: [{ term: 'x'.repeat(80), meaning: ' m ', t: '3' }],
    formulas: [{ name: 'n'.repeat(100), value: ' v ', note: 'n', t: 1 }],
  });
  assert.ok(n);
  assert.equal(n.title.length, 80);
  assert.equal(n.title, 't'.repeat(80));
  assert.equal(n.overview, 'overview');
  assert.equal(n.chapters[0]!.title.length, 60);
  assert.equal(n.chapters[0]!.start, 5);
  assert.equal(n.chapters[0]!.summary, 's');
  assert.equal(n.chapters[0]!.points[0]!.title.length, 80);
  assert.equal(n.chapters[0]!.points[0]!.detail, 'd');
  assert.equal(n.chapters[0]!.points[0]!.evidence[0]!.quote.length, 120);
  assert.equal(n.chapters[0]!.points[0]!.evidence[0]!.t, 7);
  assert.equal(n.concepts[0]!.term.length, 60);
  assert.equal(n.concepts[0]!.t, 3);
  assert.equal(n.formulas[0]!.name.length, 80);
  assert.equal(n.formulas[0]!.value, 'v');
  assert.equal(n.formulas[0]!.t, 1);
});

test('normalizeNotes: coerces numbers, defaults missing numeric fields to 0, drops empty entries', () => {
  const n = normalizeNotes({
    title: 'T',
    chapters: [
      { start: 'abc', title: 'ok', points: [] },
      { start: 1, title: '', points: [] },
      { start: 2, title: '', points: [{ title: 'p', detail: '', evidence: [] }] },
    ],
    concepts: [
      { term: '', meaning: 'drop' },
      { term: 'keep', meaning: 'm', t: 'nope' },
    ],
    formulas: [
      { name: '', value: '' },
      { name: 'F', value: '' },
    ],
    tips: ['a', '', '  ', 'b'],
    takeaways: ['x', null, ' y '],
  });
  assert.ok(n);
  assert.equal(n.chapters.length, 2, 'a chapter with a title or points survives; empty chapter is dropped');
  assert.equal(n.chapters[0]!.start, 0);
  assert.equal(n.chapters[0]!.title, 'ok');
  assert.equal(n.chapters[1]!.points.length, 1);
  assert.deepEqual(n.concepts, [{ term: 'keep', meaning: 'm', t: 0 }]);
  assert.equal(n.formulas.length, 1);
  assert.equal(n.formulas[0]!.name, 'F');
  assert.deepEqual(n.tips, ['a', 'b']);
  assert.deepEqual(n.takeaways, ['x', 'y']);
});

test('normalizeNotes: non-array tips/takeaways become [], non-object raw yields null', () => {
  const n = normalizeNotes({ title: 'T', tips: 'not-array', takeaways: 'also-not-array' });
  assert.ok(n);
  assert.deepEqual(n.tips, []);
  assert.deepEqual(n.takeaways, []);
  assert.equal(normalizeNotes('string'), null);
  assert.equal(normalizeNotes(42), null);
  assert.equal(normalizeNotes(undefined), null);
  assert.equal(normalizeNotes({ chapters: [], concepts: [], formulas: [], tips: ['x'] }), null, 'no title/overview/chapters -> null');
});
