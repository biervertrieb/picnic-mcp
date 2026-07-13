import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  asMcpServer,
  createTestContext,
  createTestServer,
  structuredContent,
} from "../mocks/test-server.js";
import { formatPrice } from "../../src/tools/utility.js";

import { registerGetProductDetails } from "../../src/tools/get-product-details.js";
import { registerSearchProducts } from "../../src/tools/search-products.js";

function createMockClient() {
  return {
    catalog: {
      search: vi.fn(),
      getProductDetails: vi.fn(),
    },
  };
}

describe("catalog tools", () => {
  let server: ReturnType<typeof createTestServer>;
  let mockClient: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createTestServer();
    mockClient = createMockClient();
    const context = createTestContext(mockClient);
    registerSearchProducts(asMcpServer(server), context);
    registerGetProductDetails(asMcpServer(server), context);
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

  it("bounds product search responses", async () => {
    mockClient.catalog.search.mockResolvedValue(
      Array.from({ length: 3 }, (_, index) => ({
        id: `s${index}`,
        name: `Product ${index}`,
        display_price: 100 + index,
        unit_quantity: "1 item",
      })),
    );

    const result = await server.callTool("search_products", {
      query: "product",
      limit: 2,
    });

    const content = structuredContent(result);
    expect(content).toMatchObject({
      total: 3,
      truncated: true,
    });
    expect(content.results).toHaveLength(2);
  });

  it("rejects invalid input before calling the handler", async () => {
    await expect(
      server.callTool("search_products", { query: "milk", limit: 51 }),
    ).rejects.toThrow();
    expect(mockClient.catalog.search).not.toHaveBeenCalled();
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
