export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function validFile(file: unknown): file is Record<string, unknown> & { size: number; sha256: string } {
  return record(file) && positiveInteger(file.size) &&
    typeof file.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(file.sha256);
}

export function validBuild(value: unknown): value is string {
  return typeof value === 'string' && /^\d+(?:\.\d+){0,2}$/.test(value) &&
    value.split('.').every((part) => Number.isSafeInteger(Number(part))) && /[1-9]/.test(value);
}
