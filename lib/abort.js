/** Cooperative cancellation helpers for host operations and the media pipeline. */

/** Build the error DSH classifies as ABORTED (an Error named AbortError). */
export function abortError() {
  const e = new Error('操作已取消');
  e.name = 'AbortError';
  e.code = 'ABORTED';
  return e;
}

/** Throw abortError() when the caller-owned signal has been aborted. */
export function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError();
}
