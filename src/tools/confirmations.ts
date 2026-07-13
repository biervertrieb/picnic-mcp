import { randomUUID } from "node:crypto";
import { ActionError } from "../errors.js";
import { CONFIRMATION_TTL_MS } from "../constants.js";

const MAX_CONFIRMATIONS = 1000;

type Confirmation = {
  operation: string;
  targetId: string;
  quantity?: number;
  state: string;
  expiresAt: number;
};

export class ConfirmationStore {
  private readonly confirmations = new Map<string, Confirmation>();

  create(
    confirmation: Omit<Confirmation, "expiresAt">,
  ): { token: string; expiresAt: string } {
    const now = Date.now();
    for (const [token, pending] of this.confirmations) {
      if (pending.expiresAt <= now) this.confirmations.delete(token);
    }
    if (this.confirmations.size >= MAX_CONFIRMATIONS) {
      throw new ActionError("Too many pending confirmations. Try again later.");
    }

    const token = randomUUID();
    const expiresAt = now + CONFIRMATION_TTL_MS;
    this.confirmations.set(token, {
      ...confirmation,
      expiresAt,
    });
    return { token, expiresAt: new Date(expiresAt).toISOString() };
  }

  consume(
    token: string,
    expected: Omit<Confirmation, "expiresAt">,
  ): void {
    const pending = this.confirmations.get(token);

    if (!pending || pending.expiresAt <= Date.now()) {
      this.confirmations.delete(token);
      throw new ActionError(
        "Confirmation token is invalid or expired. Request a new preview.",
      );
    }

    if (
      pending.operation !== expected.operation ||
      pending.targetId !== expected.targetId ||
      pending.quantity !== expected.quantity
    ) {
      throw new ActionError(
        "Confirmation token does not match this action. Request a new preview.",
      );
    }

    if (pending.state !== expected.state) {
      this.confirmations.delete(token);
      throw new ActionError(
        "The underlying state changed after the preview. Review the action again.",
      );
    }

    this.confirmations.delete(token);
  }
}
