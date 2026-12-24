/**
 * Run an async mapper over items with bounded concurrency, preserving input order.
 * Thin wrapper around the mature `p-limit` package (MIT): the project's call sites need a
 * `mapLimit(items, limit, fn)` signature, while p-limit exposes a queue/limiter.
 */
import pLimit from 'p-limit';

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const n = items.length;
  if (!n) return [];
  const width = Math.max(1, Math.min(Math.trunc(limit) || 1, n));
  const run = pLimit(width);
  return Promise.all(items.map((item, index) => run(() => fn(item, index))));
}
