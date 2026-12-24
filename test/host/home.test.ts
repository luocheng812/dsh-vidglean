/** knowledge-home aggregation tests: stats, review queue, concepts, recent videos and bad-JSON tolerance. */
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Hermetic: point VIDGLEAN_HOME at a temp dir before importing any host module.
const HOME = await mkdtemp(join(tmpdir(), 'vg-home-'));
process.env['VIDGLEAN_HOME'] = HOME;
const { knowledgeHome, QUEUE_LIMIT, RECENT_LIMIT, CONCEPT_LIMIT } = await import('../../src/host/library/home.ts');

const LIB = join(HOME, 'library');
const NOW = new Date('2026-06-01T00:00:00.000Z');

after(async () => {
  await rm(HOME, { recursive: true, force: true });
});

beforeEach(async () => {
  await rm(LIB, { recursive: true, force: true });
});

/** Write one video dir: meta.json (merged with the id) plus optional artifact files. */
async function seedVideo(id: string, meta: Record<string, unknown> = {}, files: Record<string, unknown> = {}) {
  const dir = join(LIB, id);
  await mkdir(dir, { recursive: true });
  const doc = { id, title: `Title ${id}`, platform: 'bilibili', duration: 60, ...meta };
  await writeFile(join(dir, 'meta.json'), JSON.stringify(doc, null, 2));
  for (const [name, value] of Object.entries(files)) {
    if (value === undefined) continue;
    await writeFile(join(dir, name), typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
  }
  return dir;
}

const reviewOf = (state: string, lastReviewedAt: string | null, count = 1) => ({ review: { state, count, lastReviewedAt } });

test('empty library returns zeroed stats and empty queue/concepts/recent', async () => {
  const out = await knowledgeHome({ now: NOW });
  assert.deepEqual(out, {
    stats: {
      videos: 0,
      reviewed: 0,
      learning: 0,
      mastered: 0,
      reviewCount: 0,
      cards: 0,
      quiz: 0,
      chapters: 0,
      concepts: 0,
      chat: 0,
      favorites: 0,
      collections: 0,
      lastStudiedAt: null,
      lastReviewedAt: null,
      dueToday: 0,
      overdue: 0,
      reviewsToday: 0,
      reviewsLast7Days: 0,
    },
    queue: [],
    concepts: [],
    recent: [],
    reviewHistory: Array.from({ length: 14 }, (_, i) => ({
      date: new Date(NOW.getTime() - (13 - i) * 86400000).toISOString().slice(0, 10),
      count: 0,
    })),
  });
});

test('stats aggregates states, counts, favorites, unique collections and latest timestamps', async () => {
  await seedVideo(
    's1',
    {
      title: 'Stats One',
      platform: 'youtube',
      duration: 99,
      cardCount: 5,
      favorite: true,
      collections: ['AI', ' 论文 ', 'AI'],
      studiedAt: '2026-01-03T00:00:00.000Z',
      ...reviewOf('reviewed', '2026-01-02T00:00:00.000Z', 3),
    },
    {
      'quiz.json': [{ q: 'q1' }, { q: 'q2' }],
      'chat.json': [{ q: 'c1', a: 'a1' }],
      'notes.json': {
        chapters: [{}, {}],
        concepts: [
          { term: 'A', t: 0 },
          { term: 'B', t: 2 },
        ],
      },
    }
  );
  await seedVideo(
    's2',
    {
      cardCount: 3,
      favorite: false,
      collections: ['论文', '工具'],
      studiedAt: '2026-01-06T00:00:00.000Z',
      ...reviewOf('learning', '2026-01-05T00:00:00.000Z', 2),
    },
    {
      'quiz.json': [{ q: 'q' }],
      'notes.json': { chapters: [{}, {}, {}], concepts: [{ term: 'C', t: 3 }] },
    }
  );
  await seedVideo('s3', { cardCount: 0, collections: 'not-an-array', ...reviewOf('mastered', '2026-01-01T00:00:00.000Z', 1) });
  await seedVideo('s4', { cardCount: 1, favorite: true, collections: ['工具'], ...reviewOf('new', null, 0) });

  const out = await knowledgeHome({ now: NOW });
  assert.deepEqual(out.stats, {
    videos: 4,
    reviewed: 1,
    learning: 1,
    mastered: 1,
    reviewCount: 6,
    cards: 9,
    quiz: 3,
    chapters: 5,
    concepts: 3,
    chat: 1,
    favorites: 2,
    collections: 3,
    lastStudiedAt: '2026-01-06T00:00:00.000Z',
    lastReviewedAt: '2026-01-05T00:00:00.000Z',
    dueToday: 0,
    overdue: 0,
    reviewsToday: 0,
    reviewsLast7Days: 0,
  });
});

test('queue reason: learning=due, new=new, reviewed older than 7d=stale, otherwise due', async () => {
  // NOW - 7d is exactly 2026-05-25T00:00:00.000Z; only strictly earlier is stale.
  await seedVideo('q-learning', { cardCount: 2, ...reviewOf('learning', '2026-05-20T00:00:00.000Z') });
  await seedVideo('q-new', { cardCount: 2, ...reviewOf('new', null) });
  await seedVideo('q-stale', { cardCount: 2, ...reviewOf('reviewed', '2026-05-24T23:59:59.000Z') });
  await seedVideo('q-recent', { cardCount: 2, ...reviewOf('reviewed', '2026-05-25T00:00:00.000Z') });
  await seedVideo('q-mastered', { cardCount: 2, ...reviewOf('mastered', '2025-01-01T00:00:00.000Z') });

  const out = await knowledgeHome({ now: NOW });
  const reasons = Object.fromEntries(out.queue.map((x) => [x.id, x.reason]));
  assert.deepEqual(reasons, {
    'q-new': 'new',
    'q-learning': 'due',
    'q-mastered': 'due',
    'q-recent': 'due',
    'q-stale': 'stale',
  });
  // A moving `now` reclassifies a reviewed item between due and stale (injectable clock).
  const later = await knowledgeHome({ now: new Date('2026-06-10T00:00:00.000Z') });
  const laterReasons = Object.fromEntries(later.queue.map((x) => [x.id, x.reason]));
  assert.equal(laterReasons['q-recent'], 'stale');
  assert.equal(laterReasons['q-stale'], 'stale');
});

test('queue orders learning/new first, then never-reviewed then oldest review, then cardCount desc and id asc; caps at 8', async () => {
  const seed = (id: string, state: string, lastReviewedAt: string | null, cardCount: number) => seedVideo(id, { cardCount, ...reviewOf(state, lastReviewedAt) });
  // Deliberately seeded out of order. Group 0 (learning/new): 5 never-reviewed + 3 with dates.
  await seed('v-new-null-high', 'new', null, 8);
  await seed('v-learning-null', 'learning', null, 5);
  await seed('v-new-null-b', 'new', null, 2);
  await seed('v-new-null-a', 'new', null, 2);
  await seed('v-new-null-c', 'new', null, 2);
  await seed('v-new-old', 'new', '2026-03-01T00:00:00.000Z', 3);
  await seed('v-learning-old', 'learning', '2026-02-01T00:00:00.000Z', 1);
  await seed('v-learning-new', 'learning', '2026-05-20T00:00:00.000Z', 2);
  await seed('v-learning-newest', 'learning', '2026-05-28T00:00:00.000Z', 30);
  // Group 1 (reviewed/mastered): nulls first (cardCount desc), then oldest review.
  await seed('v-mastered-null', 'mastered', null, 9);
  await seed('v-reviewed-null', 'reviewed', null, 1);
  await seed('v-mastered-old', 'mastered', '2026-01-01T00:00:00.000Z', 5);
  await seed('v-reviewed-stale', 'reviewed', '2026-01-15T00:00:00.000Z', 10);
  await seed('v-reviewed-recent', 'reviewed', '2026-05-30T00:00:00.000Z', 20);

  const out = await knowledgeHome({ now: NOW });
  assert.equal(QUEUE_LIMIT, 8);
  assert.equal(out.queue.length, 8, 'queue is capped at QUEUE_LIMIT');
  assert.deepEqual(
    out.queue.map((x) => x.id),
    ['v-new-null-high', 'v-learning-null', 'v-new-null-a', 'v-new-null-b', 'v-new-null-c', 'v-learning-old', 'v-new-old', 'v-learning-new']
  );
  assert.deepEqual(
    out.queue.map((x) => x.reason),
    ['new', 'due', 'new', 'new', 'new', 'due', 'new', 'due']
  );
  // A capped-out group-0 item with the newest review loses to the never-reviewed ones.
  assert.equal(
    out.queue.some((x) => x.id === 'v-learning-newest'),
    false
  );
});

test('queue places reviewed/mastered after learning/new and orders that group by null, date, cardCount, id', async () => {
  const seed = (id: string, state: string, lastReviewedAt: string | null, cardCount: number) => seedVideo(id, { cardCount, ...reviewOf(state, lastReviewedAt) });
  await seed('r-reviewed-null', 'reviewed', null, 1);
  await seed('r-mastered-null', 'mastered', null, 9);
  await seed('r-reviewed-tie-b', 'reviewed', null, 1);
  await seed('r-reviewed-tie-a', 'reviewed', null, 1);
  await seed('r-reviewed-stale', 'reviewed', '2026-01-15T00:00:00.000Z', 10);
  await seed('r-mastered-old', 'mastered', '2026-01-01T00:00:00.000Z', 5);
  await seed('r-reviewed-recent', 'reviewed', '2026-05-30T00:00:00.000Z', 20);
  await seed('r-new-null', 'new', null, 1);

  const out = await knowledgeHome({ now: NOW });
  assert.deepEqual(
    out.queue.map((x) => x.id),
    ['r-new-null', 'r-mastered-null', 'r-reviewed-null', 'r-reviewed-tie-a', 'r-reviewed-tie-b', 'r-mastered-old', 'r-reviewed-stale', 'r-reviewed-recent']
  );
  assert.equal(out.queue[0]!.reason, 'new');
  assert.equal(out.queue.find((x) => x.id === 'r-reviewed-stale')!.reason, 'stale');
  assert.equal(out.queue.find((x) => x.id === 'r-mastered-old')!.reason, 'due');
  assert.equal(out.queue.find((x) => x.id === 'r-reviewed-recent')!.reason, 'due');
});

test('queue excludes videos without cards/quiz, error entries and invalid meta; quiz-only stays eligible', async () => {
  await seedVideo('x-no-value', { cardCount: 0 }, { 'quiz.json': [], 'chat.json': [] });
  await seedVideo('x-quiz-only', { cardCount: 0 }, { 'quiz.json': [{ q: 'q' }] });
  await seedVideo('x-error', { cardCount: 5, error: 'download exploded' });
  await seedVideo('x-cards', { cardCount: 1 });
  await mkdir(join(LIB, 'x-invalid'), { recursive: true });
  await writeFile(join(LIB, 'x-invalid', 'meta.json'), '{broken json');
  // A stray directory without meta.json is not a video at all.
  await mkdir(join(LIB, 'x-stray'), { recursive: true });
  await writeFile(join(LIB, 'x-stray', 'notes.json'), JSON.stringify({ concepts: [{ term: 'Ghost', t: 1 }] }));

  const out = await knowledgeHome({ now: NOW });
  assert.equal(out.stats.videos, 5, 'listVideos() length: 4 seeded + 1 invalid meta; stray dir skipped');
  assert.deepEqual(
    out.queue.map((x) => x.id),
    ['x-cards', 'x-quiz-only']
  );
  assert.deepEqual(out.queue[0], {
    id: 'x-cards',
    title: 'Title x-cards',
    platform: 'bilibili',
    duration: 60,
    state: 'new',
    reviewCount: 0,
    lastReviewedAt: null,
    cardCount: 1,
    quiz: 0,
    reason: 'new',
    dueAt: null,
    intervalDays: 0,
    ease: 2.5,
  });
  assert.equal(out.queue[1]!.cardCount, 0);
  assert.equal(out.queue[1]!.quiz, 1);
  assert.equal(
    out.concepts.some((c) => c.term === 'Ghost'),
    false
  );
});

test('concepts merge across videos: trimmed case-insensitive dedupe, credits, first occurrence, credits/term sort', async () => {
  await seedVideo(
    'c1',
    { title: 'Concept One', platform: 'youtube', updatedAt: '2026-03-03T00:00:00.000Z' },
    {
      'notes.json': {
        concepts: [
          { term: 'Alpha', meaning: 'first alpha', t: 0 },
          { term: ' alpha ', meaning: 'duplicate inside same video', t: 5 },
          { term: 'Beta', meaning: 'beta', t: 10 },
          { term: 'Gamma', meaning: 'gamma c1', t: 20 },
          { meaning: 'no term is dropped', t: 1 },
          null,
          { term: '   ', meaning: 'blank term is dropped' },
        ],
      },
    }
  );
  await seedVideo(
    'c2',
    { title: 'Concept Two', platform: 'bilibili', updatedAt: '2026-03-02T00:00:00.000Z' },
    {
      'notes.json': {
        concepts: [
          { term: 'ALPHA', meaning: 'second alpha', t: 30 },
          { term: 'Gamma', meaning: 'gamma c2', t: 25 },
        ],
      },
    }
  );
  await seedVideo(
    'c3',
    { title: 'Concept Three', platform: 'bilibili', updatedAt: '2026-03-01T00:00:00.000Z' },
    {
      'notes.json': {
        concepts: [
          { term: 'alpha', meaning: 'third alpha', t: 40 },
          { term: 'Gamma', meaning: 'gamma c3', t: 35 },
        ],
      },
    }
  );

  const out = await knowledgeHome({ now: NOW });
  // credits: Alpha 3, Gamma 3, Beta 1. Equal credits sort by term asc.
  assert.deepEqual(out.concepts, [
    { term: 'Alpha', meaning: 'first alpha', t: 0, id: 'c1', title: 'Concept One', platform: 'youtube', credits: 3 },
    { term: 'Gamma', meaning: 'gamma c1', t: 20, id: 'c1', title: 'Concept One', platform: 'youtube', credits: 3 },
    { term: 'Beta', meaning: 'beta', t: 10, id: 'c1', title: 'Concept One', platform: 'youtube', credits: 1 },
  ]);
  assert.equal(out.stats.concepts, 11, 'stats.concepts sums raw notes.concepts array lengths across videos');
});

test('concepts cap at 60 after sorting by credits desc, then term asc', async () => {
  const concepts = Array.from({ length: 70 }, (_, i) => ({ term: `term-${String(i).padStart(2, '0')}`, meaning: `m${i}`, t: i }));
  await seedVideo('m1', { updatedAt: '2026-02-02T00:00:00.000Z' }, { 'notes.json': { concepts } });
  // Repeat the last 10 terms in a second video so they earn credits=2 and sort first.
  await seedVideo('m2', { updatedAt: '2026-02-01T00:00:00.000Z' }, { 'notes.json': { concepts: concepts.slice(60) } });

  const out = await knowledgeHome({ now: NOW });
  assert.equal(CONCEPT_LIMIT, 60);
  assert.equal(out.concepts.length, 60);
  assert.deepEqual(
    out.concepts.slice(0, 10).map((c) => c.term),
    concepts.slice(60).map((c) => c.term)
  );
  assert.ok(out.concepts.slice(0, 10).every((c) => c.credits === 2));
  assert.deepEqual(
    out.concepts.slice(10).map((c) => c.term),
    concepts.slice(0, 50).map((c) => c.term)
  );
  assert.ok(out.concepts.slice(10).every((c) => c.credits === 1));
  assert.ok(out.concepts.every((c) => c.id === 'm1' || c.id === 'm2'));
});

test('malformed quiz/chat/notes JSON degrades to zero counts without failing the endpoint', async () => {
  await seedVideo('bad-files', { cardCount: 2, updatedAt: '2026-04-04T00:00:00.000Z' }, { 'quiz.json': '{not json', 'chat.json': 'not json', 'notes.json': '[broken' });
  await seedVideo('wrong-shape', { cardCount: 0, updatedAt: '2026-04-03T00:00:00.000Z' }, { 'quiz.json': '{"not":"array"}', 'chat.json': '5', 'notes.json': '"string"' });
  await seedVideo(
    'good',
    { cardCount: 1, updatedAt: '2026-04-02T00:00:00.000Z' },
    {
      'quiz.json': [{ q: 1 }, { q: 2 }],
      'chat.json': [{ q: 1, a: 2 }],
      'notes.json': { chapters: [{}], concepts: [{ term: 'Ok', t: 1 }] },
    }
  );
  await seedVideo('no-files', { cardCount: 0, updatedAt: '2026-04-01T00:00:00.000Z' });

  const out = await knowledgeHome({ now: NOW });
  assert.equal(out.stats.quiz, 2);
  assert.equal(out.stats.chat, 1);
  assert.equal(out.stats.chapters, 1);
  assert.equal(out.stats.concepts, 1);
  assert.deepEqual(
    out.concepts.map((c) => c.term),
    ['Ok']
  );
  assert.equal(out.queue.length, 2, 'bad files still leave meta-based eligibility intact');
  assert.deepEqual(
    out.recent.map((r) => r.id),
    ['bad-files', 'wrong-shape', 'good', 'no-files']
  );
});

test('recent lists the five most recently updated videos with quiz counts and summary/notes flags', async () => {
  for (let i = 0; i < 7; i++) {
    await seedVideo(
      `r${i}`,
      {
        title: `Recent ${i}`,
        platform: i % 2 ? 'youtube' : 'bilibili',
        duration: 10 + i,
        cardCount: i,
        updatedAt: `2026-05-0${i + 1}T00:00:00.000Z`,
        createdAt: '2026-01-01T00:00:00.000Z',
        summary: i % 2 ? { chars: 1 } : null,
        notes: i % 2 ? { chapters: 1 } : null,
        ...reviewOf(i === 6 ? 'learning' : 'new', i === 6 ? '2026-05-30T00:00:00.000Z' : null, i === 6 ? 2 : 0),
      },
      { 'quiz.json': Array.from({ length: i }, (_, k) => ({ q: `q${k}` })) }
    );
  }

  const out = await knowledgeHome({ now: NOW });
  assert.equal(RECENT_LIMIT, 5);
  assert.deepEqual(
    out.recent.map((r) => r.id),
    ['r6', 'r5', 'r4', 'r3', 'r2']
  );
  assert.deepEqual(out.recent[0], {
    id: 'r6',
    title: 'Recent 6',
    platform: 'bilibili',
    duration: 16,
    state: 'learning',
    reviewCount: 2,
    lastReviewedAt: '2026-05-30T00:00:00.000Z',
    cardCount: 6,
    quiz: 6,
    hasSummary: false,
    hasNotes: false,
  });
  const r5 = out.recent[1]!;
  assert.equal(r5.hasSummary, true);
  assert.equal(r5.hasNotes, true);
  assert.equal(r5.quiz, 5);
  assert.equal(r5.platform, 'youtube');
  assert.equal(r5.state, 'new');
  assert.equal(out.recent[2]!.hasSummary, false);
  assert.equal(out.recent[2]!.hasNotes, false);
});
