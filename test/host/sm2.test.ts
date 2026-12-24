/** SM-2 scheduler + grade-aware review route tests (docs/ROADMAP.md P1-A). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOME = await mkdtemp(join(tmpdir(), 'vg-sm2-'));
process.env['VIDGLEAN_HOME'] = HOME;

const sm2 = await import('../../src/host/library/sm2.ts');
const store = await import('../../src/host/library/store.ts');
const { knowledgeHome } = await import('../../src/host/library/home.ts');

const NOW = new Date('2026-06-01T00:00:00.000Z');
const base = { state: 'new', count: 0, lastReviewedAt: null };

test('scheduleReview: first three passes give 1d, 6d, then round(interval*ease) and raise the state', () => {
  const a = sm2.scheduleReview(base, 5, NOW);
  assert.equal(a.reps, 1);
  assert.equal(a.intervalDays, 1);
  assert.equal(a.state, 'reviewed');
  assert.equal(a.dueAt, '2026-06-02T00:00:00.000Z');
  const b = sm2.scheduleReview(a, 5, NOW);
  assert.equal(b.reps, 2);
  assert.equal(b.intervalDays, 6);
  assert.equal(b.dueAt, '2026-06-07T00:00:00.000Z');
  const c = sm2.scheduleReview(b, 5, NOW);
  assert.equal(c.reps, 3);
  assert.equal(c.intervalDays, 15); // round(6 * 2.5) — ease is capped at 2.5
  assert.equal(c.ease, 2.5);
  assert.equal(c.count, 3);
});

test('scheduleReview: a failing grade resets reps/interval and counts a lapse; ease is clamped to 1.3', () => {
  const passed = sm2.scheduleReview(sm2.scheduleReview(base, 5, NOW), 5, NOW);
  const failed = sm2.scheduleReview(passed, 1, NOW);
  assert.equal(failed.reps, 0);
  assert.equal(failed.intervalDays, 1);
  assert.equal(failed.lapses, 1);
  assert.equal(failed.state, 'learning');
  assert.equal(failed.dueAt, '2026-06-02T00:00:00.000Z');
  let s = sm2.sm2State(base);
  for (let i = 0; i < 30; i++) s = sm2.scheduleReview(s, 0, NOW);
  assert.equal(s.ease, sm2.SM2_MIN_EASE);
});

test('scheduleReview: interval is capped at 365 days, ease at 2.5, and invalid grades reject', () => {
  let s = sm2.sm2State(base);
  for (let i = 0; i < 50; i++) s = sm2.scheduleReview(s, 5, NOW);
  assert.equal(s.intervalDays, sm2.SM2_MAX_INTERVAL_DAYS);
  assert.equal(s.ease, sm2.SM2_DEFAULT_EASE);
  assert.equal(s.state, 'mastered');
  assert.throws(() => sm2.scheduleReview(base, 6, NOW), /无效的复习评分/);
  assert.throws(() => sm2.scheduleReview(base, -1, NOW), /无效的复习评分/);
  assert.throws(() => sm2.scheduleReview(base, 2.5, NOW) && sm2.scheduleReview(base, NaN, NOW), /无效的复习评分/);
});

test('gradeQuality maps the three UI grades and numeric 0-5; sm2State tolerates legacy and dirty records', () => {
  assert.equal(sm2.gradeQuality('again'), 1);
  assert.equal(sm2.gradeQuality('hard'), 3);
  assert.equal(sm2.gradeQuality('good'), 5);
  assert.equal(sm2.gradeQuality(4), 4);
  assert.equal(sm2.gradeQuality('toString'), null);
  assert.equal(sm2.gradeQuality(9), null);
  assert.deepEqual(sm2.sm2State(null), { state: 'new', count: 0, lastReviewedAt: null, ease: 2.5, intervalDays: 0, reps: 0, dueAt: null, lapses: 0 });
  const dirty = sm2.sm2State({ state: 'reviewed', count: -1, ease: 99, intervalDays: 9999, reps: -2, dueAt: 'nope', lapses: 1.9 });
  assert.equal(dirty.ease, 2.5);
  assert.equal(dirty.intervalDays, 365);
  assert.equal(dirty.dueAt, null);
  assert.equal(dirty.reps, 0);
});

test('isDue and gradeQuality-driven order: due items come before future ones', () => {
  assert.equal(sm2.isDue(base, NOW), true);
  assert.equal(sm2.isDue({ ...base, dueAt: '2026-05-31T00:00:00.000Z' }, NOW), true);
  assert.equal(sm2.isDue({ ...base, dueAt: '2026-06-02T00:00:00.000Z' }, NOW), false);
  assert.equal(sm2.isDue({ ...base, dueAt: 'garbage' }, NOW), true);
});

test('store.setReview with a grade schedules SM-2 fields; without a grade keeps the legacy state path', async () => {
  const id = 'sm2-1';
  await mkdir(join(store.LIB_DIR, id), { recursive: true });
  await writeFile(join(store.LIB_DIR, id, 'meta.json'), JSON.stringify({ id, title: 'S', createdAt: '2026-01-01T00:00:00.000Z' }));
  const r = await store.setReview(id, '', 'again');
  assert.equal(r!.state, 'learning');
  assert.equal(r!.intervalDays, 1);
  assert.equal(r!.lapses, 1);
  assert.equal(r!.reps, 0);
  assert.ok(r!.dueAt);
  await assert.rejects(() => store.setReview(id, 'learning', 'bogus'), /无效的复习评分/);
  const good = await store.setReview(id, '', 'good');
  assert.equal(good!.state, 'reviewed');
  assert.equal(good!.reps, 1);
  assert.equal(good!.intervalDays, 1);
  const legacy = await store.setReview(id, 'reviewed');
  assert.equal(legacy!.intervalDays, 7);
  assert.equal(legacy!.ease, good!.ease, 'state-only review leaves the ease factor alone');
  assert.equal(legacy!.reps, good!.reps, 'a state-only review does not bump reps');
});

test('knowledgeHome: dueToday/overdue/nextDueAt count SM-2 dueAt and sort overdue first', async () => {
  const seed = async (id: string, review: Record<string, unknown>) => {
    const dir = store.videoDir(id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'meta.json'), JSON.stringify({ id, title: id, cardCount: 2, review }));
  };
  await seed('h-overdue', { ...base, state: 'learning', dueAt: '2026-05-20T00:00:00.000Z', ease: 1.3 });
  await seed('h-today', { ...base, state: 'reviewed', dueAt: '2026-06-01T00:00:00.000Z', ease: 2.5 });
  await seed('h-future', { ...base, state: 'mastered', dueAt: '2026-06-10T00:00:00.000Z', ease: 2.5 });
  const out = await knowledgeHome({ now: NOW });
  assert.equal(out.stats.dueToday, 2);
  assert.equal(out.stats.overdue, 1);
  assert.equal((out.stats as unknown as { nextDueAt?: string }).nextDueAt, '2026-06-10T00:00:00.000Z');
  assert.equal(out.queue[0]!.id, 'h-overdue');
  assert.equal(out.queue[1]!.id, 'h-today');
  assert.equal(out.queue[2]!.id, 'h-future');
  assert.equal(out.queue[0]!.dueAt, '2026-05-20T00:00:00.000Z');
});
