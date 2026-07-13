import { describe, expect, it } from "vitest";
import { sellingUnitIdSchema } from "../../src/tools/schemas.js";

describe("sellingUnitIdSchema", () => {
  it("accepts canonical Picnic selling unit IDs", () => {
    expect(sellingUnitIdSchema.parse("s11295810")).toBe("s11295810");
  });

  it("trims surrounding whitespace", () => {
    expect(sellingUnitIdSchema.parse("  s11295810  ")).toBe("s11295810");
  });

  it.each(["", "s", "11295810", "ss11295810", "s12x"])(
    "rejects invalid product ID %j",
    (productId) => {
      expect(() => sellingUnitIdSchema.parse(productId)).toThrow();
    },
  );
});
