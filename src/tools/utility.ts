import { config } from "../config.js";

export function formatPrice(cents: number): string {
  return new Intl.NumberFormat(config.locale, {
    style: "currency",
    currency: "EUR",
  }).format(cents / 100);
}

export function formatDate(
  date: Date,
  options: Intl.DateTimeFormatOptions,
): string {
  return date.toLocaleDateString(config.locale, {
    ...options,
    timeZone: config.timeZone,
  });
}

export function formatTime(date: Date): string {
  return date.toLocaleTimeString(config.locale, {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: config.timeZone,
  });
}

export function publicErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/401|403|unauthorized|invalid token|expired token/i.test(raw)) {
    return "Picnic authentication failed. Refresh the auth key with 'npm run get-auth-key'.";
  }
  if (/timeout|timed out|abort/i.test(raw)) {
    return "The Picnic request timed out.";
  }
  if (/<html|<!doctype|stack trace/i.test(raw)) {
    return "The Picnic API returned an unexpected error.";
  }
  return raw.replace(/[\r\n\t]+/g, " ").slice(0, 300);
}

/**
 * Structured error logger for stderr.
 * Format: {timestamp} [{context}] {message}
 */
export function logError(context: string, err: unknown): void {
  const message = publicErrorMessage(err);
  const timestamp = new Date().toISOString();
  console.error(`${timestamp} [${context}] ${message}`);
}
