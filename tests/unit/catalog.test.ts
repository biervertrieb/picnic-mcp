import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestServer } from "../mocks/test-server.js";
import { formatPrice } from "../../src/tools/utility.js";

vi.mock("../../src/tools/client.js", () => ({
  getPicnicClient: vi.fn(),
  validateAuth: vi.fn().mockResolvedValue(undefined),
}));

const { getPicnicClient } = await import("../../src/tools/client.js");
import { registerGetProductDetails } from "../../src/tools/get-product-details.js";
import { registerSearchProducts } from "../../src/tools/search-products.js";

describe("catalog tools", () => {
  let server: ReturnType<typeof createTestServer>;
  let mockClient: any;

  beforeEach(() => {
    server = createTestServer();
    mockClient = {
      catalog: {
        search: vi.fn(),
        getProductDetails: vi.fn(),
      },
    };
    (getPicnicClient as any).mockReturnValue(mockClient);
    registerSearchProducts(server as any);
    registerGetProductDetails(server as any);
  });

  it("returns actionable product IDs from search", async () => {
    mockClient.catalog.search.mockResolvedValue([
      {
        id: "s123",
        name: "Milk",
        display_price: 199,
        unit_quantity: "1 l",
      },
    ]);

    const result = await server.callTool("search_products", { query: "milk" });

    expect(result.content[0].text).toContain("ID: s123");
  });

  it("cleans product markup, deduplicates details, and shows bundle IDs", async () => {
    mockClient.catalog.getProductDetails.mockResolvedValue({
      name: "Bananas",
      displayPrice: 169,
      unitPrice: "€2.45/kg",
      unitQuantity: "690g",
      brand: null,
      allergens: [],
      description: "#(GREEN1)**Fresh** bananas",
      highlights: [],
      bundles: [{ id: "s123", quantity: 3, pricePerUnit: 150 }],
      similarProducts: [],
      infoSections: [
        { title: "Repeated", content: "**Fresh** bananas" },
        { title: "Origin", content: "Colombia" },
      ],
    });

    const result = await server.callTool("get_product_details", {
      productId: "s123",
    });
    const text = result.content[0].text;

    expect(text).toContain("ID: s123");
    expect(text).toContain(`3x at ${formatPrice(150)} per unit · ID: s123`);
    expect(text).not.toContain("#(GREEN1)");
    expect(text.match(/\*\*Fresh\*\* bananas/g)).toHaveLength(1);
    expect(text).toContain("Origin:\nColombia");
  });
});
