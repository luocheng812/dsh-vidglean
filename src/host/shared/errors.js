/** Domain error with a stable machine-readable code (moved out of pipeline.js so AI/library layers do not depend on media). */
export class StudyError extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.name = 'StudyError';
    this.code = code;
  }
}
/** Normalize a caught value for reading name/message/code (throws nothing; null/undefined read as empty). */
export function errorLike(e) {
  return e ?? {};
}
/** The errno code of a caught filesystem/network error, or an empty string. */
export function errorCode(e) {
  return String(errorLike(e).code ?? '');
}
