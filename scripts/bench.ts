import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const home = await mkdtemp(join(tmpdir(), 'vg-bench-'));
process.env['VIDGLEAN_HOME'] = home;
const store = await import(pathToFileURL(join(import.meta.dirname, '..', 'src', 'host', 'library', 'store.js')).href);
const kb = await import(pathToFileURL(join(import.meta.dirname, '..', 'src', 'host', 'library', 'knowledge.js')).href);
await store.ensureRoot();
const N = Number(process.argv[2] || 200);
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const id = `v${i}`;
  const dir = store.videoDir(id);
  await mkdir(dir, { recursive: true });
  const meta = {
    id,
    platform: i % 2 ? 'youtube' : 'bilibili',
    title: `测试视频 ${i}`,
    author: `作者${i}`,
    duration: 600,
    url: `https://example.com/${i}`,
    tags: [`tag${i % 7}`],
    collections: [],
    favorite: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    summary: { text: 'x' },
    notes: { x: 1 },
    cardCount: 10,
  };
  await writeFile(join(dir, 'meta.json'), JSON.stringify(meta));
  await writeFile(join(dir, 'summary.json'), JSON.stringify({ text: `这是第${i}${'个视频的摘要，关于机器学习和数据库优化的内容。'.repeat(20)}` }));
  await writeFile(join(dir, 'notes.json'), JSON.stringify({ chapters: [{ title: '章节', points: ['要点'.repeat(30)] }], concepts: ['概念'.repeat(20)] }));
  await writeFile(
    join(dir, 'transcript.json'),
    JSON.stringify({ text: '转写内容测试数据'.repeat(100), segments: Array.from({ length: 50 }, (_, j) => ({ t: j * 10, text: '讲的是算法和数据结构'.repeat(5) })) })
  );
}
console.log('seed', Date.now() - t0, 'N', N);
let t = Date.now();
const l = await store.listVideos();
console.log('listVideos', l.length, Date.now() - t);
t = Date.now();
const s = await kb.searchLibrary('算法');
console.log('search cold', s.length, Date.now() - t);
t = Date.now();
const s2 = await kb.searchLibrary('数据库');
console.log('search warm', s2.length, Date.now() - t);
t = Date.now();
for (let i = 0; i < 50; i++) await store.listVideos();
console.log('listVideos x50', Date.now() - t);
t = Date.now();
for (let i = 0; i < 20; i++) await kb.searchLibrary('算法');
console.log('search warm x20', Date.now() - t);
await rm(home, { recursive: true, force: true });
