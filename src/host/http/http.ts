/** Tiny HTTP helpers shared by the VidGlean API routes. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Settings, TaskContext } from '../shared/types.ts';

/** Everything a route handler receives from the router. */
export interface RouteContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  settings: Settings;
  ctx: TaskContext | null | undefined;
}

/** Decoded JSON body: keys are whatever the caller sent, so values stay unknown until guarded. */
export type RequestBody = Record<string, unknown>;

export function json(res: ServerResponse, status: number, obj: unknown): void {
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
export async function readBody(req: IncomingMessage): Promise<RequestBody> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const c of req as AsyncIterable<Buffer | string>) {
    const chunk = Buffer.isBuffer(c) ? c : Buffer.from(c);
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    const v: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    return v && typeof v === 'object' ? (v as RequestBody) : {};
  } catch {
    return {};
  }
}
