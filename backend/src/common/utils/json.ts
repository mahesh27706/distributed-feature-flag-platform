/**
 * Safely parses a MySQL JSON column value that may be returned as a string or already-parsed object.
 */
export function parseJsonColumn<T>(value: unknown): T {
  if (typeof value === 'string') {
    return JSON.parse(value) as T;
  }
  return value as T;
}
