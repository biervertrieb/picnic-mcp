import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmationStore } from "../../src/tools/confirmations.js";

const action = {
  operation: "remove_from_cart",
  targetId: "s123",
  quantity: 1,
  state: "cart-state",
};

describe("confirmation store", () => {
  let store: ConfirmationStore;

  beforeEach(() => {
    store = new ConfirmationStore();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("expires confirmations after five minutes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const { token } = store.create(action);
    vi.advanceTimersByTime(5 * 60 * 1000 + 1);

    expect(() => store.consume(token, action)).toThrow(
      "invalid or expired",
    );
  });

  it("does not burn a token on argument mismatch", () => {
    const { token } = store.create(action);

    expect(() =>
      store.consume(token, { ...action, quantity: 2 }),
    ).toThrow("does not match");
    expect(() => store.consume(token, action)).not.toThrow();
  });

  it("rejects replay after successful consumption", () => {
    const { token } = store.create(action);
    store.consume(token, action);

    expect(() => store.consume(token, action)).toThrow(
      "invalid or expired",
    );
  });

  it("isolates confirmations between stores", () => {
    const otherStore = new ConfirmationStore();
    const { token } = store.create(action);

    expect(() => otherStore.consume(token, action)).toThrow(
      "invalid or expired",
    );
    expect(() => store.consume(token, action)).not.toThrow();
  });

  it("rejects new previews instead of evicting a valid token", () => {
    for (let index = 0; index < 1000; index += 1) {
      store.create({ ...action, targetId: `s${index}` });
    }

    expect(() => store.create(action)).toThrow("Too many pending");
  });
});
