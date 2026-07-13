import { describe, expect, it } from "vitest";
import {
  externalIdSchema,
  searchQuerySchema,
  sellingUnitIdSchema,
} from "../../src/tools/schemas.js";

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

describe("shared input schemas", () => {
  it("trims bounded search queries", () => {
    expect(searchQuerySchema.parse("  milk  ")).toBe("milk");
    expect(() => searchQuerySchema.parse(" ")).toThrow();
  });

  it("rejects path-like external IDs", () => {
    expect(externalIdSchema.parse("delivery_123")).toBe("delivery_123");
    expect(() => externalIdSchema.parse("../cart")).toThrow();
  });
});
