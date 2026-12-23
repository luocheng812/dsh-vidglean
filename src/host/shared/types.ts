/** Shared JSDoc typedefs for the host (checked by `tsc -p tsconfig.json`, no runtime code). */

/** @typedef {{ id?: string, title?: string, author?: string, duration?: number, [k: string]: any }} VideoMeta */
/** @typedef {{ language?: string, duration?: number, segments?: Array<{ start: number, end: number, text: string }>, [k: string]: any }} Transcript */
/** @typedef {{ meta?: VideoMeta, transcript?: Transcript, notes?: any, [k: string]: any }} StudyBundle */
/** @typedef {{ meta?: VideoMeta, transcript?: Transcript, notes?: any, signal?: AbortSignal, sessionId?: string, [k: string]: any }} TaskOpts */

export {};
