import { describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config.js";

describe("configuration", () => {
  it("applies regional defaults", () => {
    expect(parseConfig({})).toMatchObject({
      PICNIC_COUNTRY_CODE: "NL",
      PICNIC_API_VERSION: "15",
    });
  });

  it("rejects unsupported countries", () => {
    expect(() => parseConfig({ PICNIC_COUNTRY_CODE: "US" })).toThrow();
  });

  it("rejects malformed API versions", () => {
    expect(() => parseConfig({ PICNIC_API_VERSION: "latest" })).toThrow();
  });
});
