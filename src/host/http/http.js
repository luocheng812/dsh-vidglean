export function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}
export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export class BodyTooLargeError extends Error {
  status;
  constructor() {
    super('请求体过大');
    this.name = 'BodyTooLargeError';
    this.status = 413;
  }
}
export async function readBody(req) {
  const chunks = [];
  let bytes = 0;
  for await (const c of req) {
    const chunk = Buffer.isBuffer(c) ? c : Buffer.from(c);
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
