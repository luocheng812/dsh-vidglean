/**
 * Run an async mapper over items with bounded concurrency, preserving input order.
 * Small dependency-free helper for the fan-out reads in store.js / knowledge.js
 * (listVideos scans every meta.json; search stats every index file per video).
 * @template T, R
 * @param {T[]} items
 * @param {number} limit max in-flight promises
 * @param {(item: T, index: number) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const n = items.length;
  if (!n) return [];
  const width = Math.max(1, Math.min(Math.trunc(limit) || 1, n));
  const out = new Array<R>(n);
  let next = 0;
  async function worker() {
    while (true) {
      const i = next++;
      if (i >= n) return;
      const item = items[i];
      if (item === undefined) continue;
      out[i] = await fn(item, i);
    }
  }
  await Promise.all(Array.from({ length: width }, worker));
  return out;
}
