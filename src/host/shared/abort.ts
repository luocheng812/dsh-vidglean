/** Cooperative cancellation helpers for host operations and the media pipeline. */

/** Build the error DSH classifies as ABORTED (an Error named AbortError). */
export function abortError() {
  /** @type {Error & { code: string }} */
  const e = Object.assign(new Error('操作已取消'), { name: 'AbortError', code: 'ABORTED' });
  return e;
}

/** Throw abortError() when the caller-owned signal has been aborted. */
export function throwIfAborted(signal: AbortSignal | null | undefined) {
  if (signal?.aborted) throw abortError();
}
