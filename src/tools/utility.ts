import { config } from "../config.js";
import { AppError } from "../errors.js";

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
  if (err instanceof AppError) return err.message;
  return "The Picnic API request failed.";
}

/**
 * Structured error logger for stderr.
 * Format: {timestamp} [{context}] {message}
 */
export function logError(context: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  const safeMessage = message.replace(/[\r\n\t]+/g, " ").slice(0, 1000);
  const timestamp = new Date().toISOString();
  console.error(`${timestamp} [${context}] ${safeMessage}`);
}

export function toolError(context: string, prefix: string, err: unknown) {
  logError(context, err);
  return {
    content: [
      { type: "text" as const, text: `${prefix}: ${publicErrorMessage(err)}` },
    ],
    isError: true as const,
  };
}
