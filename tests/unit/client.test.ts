import { describe, expect, it } from "vitest";
import {
  withTimeout,
} from "../../src/tools/client.js";
import {
  AuthenticationError,
  RequestTimeoutError,
  UpstreamError,
  normalizeUpstreamError,
} from "../../src/errors.js";

describe("Picnic client utilities", () => {
  it("times out stalled requests", async () => {
    await expect(
      withTimeout(new Promise<never>(() => {}), 1),
    ).rejects.toThrow("timed out");
  });

  it("returns settled requests", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 100)).resolves.toBe("ok");
  });

  it("normalizes upstream failures without broad invalid matching", () => {
    expect(normalizeUpstreamError(new Error("401 unauthorized"))).toBeInstanceOf(
      AuthenticationError,
    );
    expect(normalizeUpstreamError(new Error("network timeout"))).toBeInstanceOf(
      RequestTimeoutError,
    );
    expect(normalizeUpstreamError(new Error("invalid product"))).toBeInstanceOf(
      UpstreamError,
    );
  });
});
