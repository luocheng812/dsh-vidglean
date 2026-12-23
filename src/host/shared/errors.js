/** Domain error with a stable machine-readable code (moved out of pipeline.js so AI/library layers do not depend on media). */
export class StudyError extends Error {
  code;
  detailCode;
  constructor(code, message) {
    super(message);
    this.name = 'StudyError';
    this.code = code;
  }
}
