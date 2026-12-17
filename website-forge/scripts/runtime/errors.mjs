export class SiteError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export function requireCondition(condition, code = 'INVALID_CONFIG') {
  if (!condition) throw new SiteError(code);
}
