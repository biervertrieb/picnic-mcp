import { randomUUID } from "node:crypto";

const CONFIRMATION_TTL_MS = 5 * 60 * 1000;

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
): string {
  const now = Date.now();
  for (const [token, pending] of confirmations) {
    if (pending.expiresAt <= now) confirmations.delete(token);
  }

  const token = randomUUID();
  confirmations.set(token, {
    ...confirmation,
    expiresAt: now + CONFIRMATION_TTL_MS,
  });
  return token;
}

export function consumeConfirmation(
  token: string,
  expected: Omit<Confirmation, "expiresAt">,
): void {
  const pending = confirmations.get(token);
  confirmations.delete(token);

  if (!pending || pending.expiresAt <= Date.now()) {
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
    throw new Error(
      "The underlying state changed after the preview. Review the action again.",
    );
  }
}
