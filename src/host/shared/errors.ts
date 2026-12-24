/** Domain error with a stable machine-readable code (moved out of pipeline.js so AI/library layers do not depend on media). */
export class StudyError extends Error {
  code: string;
  // Declared only for typing: must not emit a field, otherwise every StudyError gains an own
  // `detailCode: undefined` that was absent before the TS migration.
  declare detailCode?: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'StudyError';
    this.code = code;
  }
}

/** The properties read off a caught value; catch variables are unknown and normalized with errorLike(). */
export interface ErrorLike {
  name?: string;
  message?: string;
  code?: string | number | null;
  detailCode?: string;
  retryable?: boolean;
  stack?: string;
  cause?: ErrorLike;
}

/** Normalize a caught value for reading name/message/code (throws nothing; null/undefined read as empty). */
export function errorLike(e: unknown): ErrorLike {
  return (e ?? {}) as ErrorLike;
}

/** The errno code of a caught filesystem/network error, or an empty string. */
export function errorCode(e: unknown): string {
  return String(errorLike(e).code ?? '');
}
