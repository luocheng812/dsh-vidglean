/** Domain error with a stable machine-readable code (moved out of pipeline.js so AI/library layers do not depend on media). */
export class StudyError extends Error {
  code: string;
  // Declared only for typing: must not emit a field, otherwise every StudyError gains an own
  // `detailCode: undefined` that was absent before the TS migration.
  declare detailCode?: string;
  constructor(code: any, message: any) {
    super(message);
    this.name = 'StudyError';
    this.code = code;
  }
}
