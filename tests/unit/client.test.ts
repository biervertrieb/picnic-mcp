import { describe, expect, it } from "vitest";
import {
  shouldTimeoutRequest,
  withTimeout,
} from "../../src/tools/client.js";

describe("Picnic client utilities", () => {
  it("times out stalled requests", async () => {
    await expect(
      withTimeout(new Promise<never>(() => {}), 1),
    ).rejects.toThrow("timed out");
  });

  it("returns settled requests", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 100)).resolves.toBe("ok");
  });

  it("does not apply response deadlines to non-cancellable mutations", () => {
    expect(shouldTimeoutRequest("getCart")).toBe(true);
    expect(shouldTimeoutRequest("addProductToCart")).toBe(false);
    expect(shouldTimeoutRequest("clearCart")).toBe(false);
    expect(shouldTimeoutRequest("setDeliverySlot")).toBe(false);
    expect(shouldTimeoutRequest("confirmOrder")).toBe(false);
    expect(shouldTimeoutRequest("cancelDelivery")).toBe(false);
  });
});
