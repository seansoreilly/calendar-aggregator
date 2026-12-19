import { ValidationError } from './errors'

/**
 * Parse a JSON request body, mapping malformed JSON to a 400 ValidationError.
 * Without this, `request.json()` throws a SyntaxError that the route's catch
 * block would report as a 503 "Database operation failed".
 */
export async function parseJsonBody<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T
  } catch {
    throw new ValidationError('Request body must be valid JSON', 'body')
  }
}
