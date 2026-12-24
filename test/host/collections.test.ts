/** Collection path helpers and topic tree (docs/ROADMAP.md P2-B). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { normCollectionPath, normCollectionPaths, buildCollectionTree, collectionMatches } from '../../src/host/library/collections.ts';

test('normCollectionPath trims, drops # and empty segments, keeps a/b nesting', () => {
  assert.equal(normCollectionPath('  AI / 检索 '), 'AI/检索');
  assert.equal(normCollectionPath('#论文精读'), '论文精读');
  assert.equal(normCollectionPath('A//B/'), 'A/B');
  assert.equal(normCollectionPath(''), '');
  assert.equal(normCollectionPath(null), '');
  assert.deepEqual(normCollectionPaths(['A', 'A/B', 'A', ' ', 'B']), ['A', 'A/B', 'B']);
  assert.deepEqual(normCollectionPaths('A, B/ C; D'), ['A', 'B/C', 'D']);
});

test('buildCollectionTree synthesizes intermediate nodes and sorts by name', () => {
  const tree = buildCollectionTree(['AI/检索/向量', 'AI/检索', '论文精读', 'AI/提示词']);
  assert.deepEqual(tree.map((n) => n.name).sort(), ['AI', '论文精读'].sort());
  const ai = tree.find((n) => n.name === 'AI')!;
  assert.equal(ai.path, 'AI');
  assert.deepEqual(ai.children.map((n) => n.name).sort(), ['提示词', '检索'].sort());
  const search = ai.children.find((n) => n.name === '检索')!;
  assert.equal(search.path, 'AI/检索');
  assert.deepEqual(
    search.children.map((n) => n.path),
    ['AI/检索/向量']
  );
  assert.deepEqual(buildCollectionTree([]), []);
});

test('collectionMatches filters by exact path or subtree, not by siblings or prefixes', () => {
  const cols = ['AI/检索', 'AI/检索/向量', '论文精读'];
  assert.equal(collectionMatches(cols, 'AI'), true);
  assert.equal(collectionMatches(cols, 'AI/检索'), true);
  assert.equal(collectionMatches(cols, 'AI/检索/向量'), true);
  assert.equal(collectionMatches(cols, 'AI/检'), false);
  assert.equal(collectionMatches(cols, '论文'), false);
  assert.equal(collectionMatches(cols, ''), true);
  assert.equal(collectionMatches(undefined, 'AI'), false);
});
