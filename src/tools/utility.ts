export function formatPrice(cents: number): string {
  return `\u20AC${(cents / 100).toFixed(2)}`;
}

/**
 * Structured error logger for stderr.
 * Format: {timestamp} [{context}] {message}
 */
export function logError(context: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  const timestamp = new Date().toISOString();
  console.error(`${timestamp} [${context}] ${message}`);
}
