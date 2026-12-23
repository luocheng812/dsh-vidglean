/** Tiny HTTP helpers shared by the VidGlean API routes. */

export function json(res: any, status: any, obj: any) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export class BodyTooLargeError extends Error {
  status: number;
  constructor() {
    super('请求体过大');
    this.name = 'BodyTooLargeError';
    this.status = 413;
  }
}
export async function readBody(req: any) {
  const chunks: any[] = [];
  let bytes = 0;
  for await (const c of req) {
    bytes += c.length;
    if (bytes > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
