export type ErrorCode =
  | "AUTHENTICATION_FAILED"
  | "REQUEST_TIMEOUT"
  | "ACTION_REJECTED"
  | "UPSTREAM_FAILED";

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class AuthenticationError extends AppError {
  constructor(options?: ErrorOptions) {
    super(
      "AUTHENTICATION_FAILED",
      "Picnic authentication failed. Refresh the auth key with 'npm run get-auth-key'.",
      options,
    );
  }
}

export class RequestTimeoutError extends AppError {
  constructor(options?: ErrorOptions) {
    super("REQUEST_TIMEOUT", "The Picnic request timed out.", options);
  }
}

export class ActionError extends AppError {
  constructor(message: string, options?: ErrorOptions) {
    super("ACTION_REJECTED", message, options);
  }
}

export class UpstreamError extends AppError {
  constructor(options?: ErrorOptions) {
    super(
      "UPSTREAM_FAILED",
      "The Picnic API request failed.",
      options,
    );
  }
}

export function normalizeUpstreamError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (/\b(?:401|403)\b|unauthorized|invalid token|expired token/i.test(message)) {
    return new AuthenticationError({ cause: error });
  }
  if (/timeout|timed out|abort/i.test(message)) {
    return new RequestTimeoutError({ cause: error });
  }
  return new UpstreamError({ cause: error });
}
