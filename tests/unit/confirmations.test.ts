import { afterEach, describe, expect, it, vi } from "vitest";
import {
  consumeConfirmation,
  createConfirmation,
} from "../../src/tools/confirmations.js";

const action = {
  operation: "remove_from_cart",
  targetId: "s123",
  quantity: 1,
  state: "cart-state",
};

describe("confirmation store", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("expires confirmations after five minutes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const { token } = createConfirmation(action);
    vi.advanceTimersByTime(5 * 60 * 1000 + 1);

    expect(() => consumeConfirmation(token, action)).toThrow(
      "invalid or expired",
    );
  });

  it("does not burn a token on argument mismatch", () => {
    const { token } = createConfirmation(action);

    expect(() =>
      consumeConfirmation(token, { ...action, quantity: 2 }),
    ).toThrow("does not match");
    expect(() => consumeConfirmation(token, action)).not.toThrow();
  });

  it("rejects replay after successful consumption", () => {
    const { token } = createConfirmation(action);
    consumeConfirmation(token, action);

    expect(() => consumeConfirmation(token, action)).toThrow(
      "invalid or expired",
    );
  });
});
