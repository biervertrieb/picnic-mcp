import { randomUUID } from "node:crypto";

const CONFIRMATION_TTL_MS = 5 * 60 * 1000;
const MAX_CONFIRMATIONS = 1000;

type Confirmation = {
  operation: string;
  targetId: string;
  quantity?: number;
  state: string;
  expiresAt: number;
};

const confirmations = new Map<string, Confirmation>();

export function createConfirmation(
  confirmation: Omit<Confirmation, "expiresAt">,
): { token: string; expiresAt: string } {
  const now = Date.now();
  for (const [token, pending] of confirmations) {
    if (pending.expiresAt <= now) confirmations.delete(token);
  }
  if (confirmations.size >= MAX_CONFIRMATIONS) {
    const oldestToken = confirmations.keys().next().value;
    if (oldestToken) confirmations.delete(oldestToken);
  }

  const token = randomUUID();
  const expiresAt = now + CONFIRMATION_TTL_MS;
  confirmations.set(token, {
    ...confirmation,
    expiresAt,
  });
  return { token, expiresAt: new Date(expiresAt).toISOString() };
}

export function consumeConfirmation(
  token: string,
  expected: Omit<Confirmation, "expiresAt">,
): void {
  const pending = confirmations.get(token);

  if (!pending || pending.expiresAt <= Date.now()) {
    confirmations.delete(token);
    throw new Error(
      "Confirmation token is invalid or expired. Request a new preview.",
    );
  }

  if (
    pending.operation !== expected.operation ||
    pending.targetId !== expected.targetId ||
    pending.quantity !== expected.quantity
  ) {
    throw new Error(
      "Confirmation token does not match this action. Request a new preview.",
    );
  }

  if (pending.state !== expected.state) {
    confirmations.delete(token);
    throw new Error(
      "The underlying state changed after the preview. Review the action again.",
    );
  }

  confirmations.delete(token);
}
