import { describe, expect, it } from "vitest";
import { withTimeout } from "../../src/tools/client.js";

describe("Picnic client utilities", () => {
  it("times out stalled requests", async () => {
    await expect(
      withTimeout(new Promise<never>(() => {}), 1),
    ).rejects.toThrow("timed out");
  });

  it("returns settled requests", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 100)).resolves.toBe("ok");
  });
});
