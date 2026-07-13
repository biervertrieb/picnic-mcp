import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createTestContext } from "../mocks/test-server.js";
import { createServer } from "../../src/server.js";

const mockClient = {
  catalog: {
    search: vi.fn().mockResolvedValue([
      {
        id: "s123",
        name: "Milk",
        display_price: 199,
        unit_quantity: "1 l",
      },
    ]),
  },
  delivery: {
    getDeliveries: vi.fn().mockResolvedValue([]),
  },
};

describe("MCP server", () => {
  let client: Client;
  let server: ReturnType<typeof createServer>;

  beforeEach(async () => {
    vi.clearAllMocks();
    server = createServer(createTestContext(mockClient));
    client = new Client({ name: "integration-test", version: "1.0.0" });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
  });

  it("registers all tools with schemas and annotations", async () => {
    const { tools } = await client.listTools();

    expect(tools).toHaveLength(14);
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        "search_products",
        "get_product_details",
        "get_cart",
        "add_to_cart",
        "remove_from_cart",
        "clear_cart",
        "get_delivery_slots",
        "set_delivery_slot",
        "place_order",
        "get_deliveries",
        "get_current_order_status",
        "get_delivery_details",
        "cancel_delivery",
        "track_delivery",
      ]),
    );
    for (const tool of tools) {
      expect(tool.inputSchema).toBeDefined();
      expect(tool.outputSchema).toBeDefined();
      expect(tool.annotations?.openWorldHint).toBe(true);
    }
    expect(
      tools.find((tool) => tool.name === "search_products")?.annotations
        ?.readOnlyHint,
    ).toBe(true);
    expect(
      tools.find((tool) => tool.name === "place_order")?.annotations
        ?.destructiveHint,
    ).toBe(true);
    const setSlot = tools.find((tool) => tool.name === "set_delivery_slot");
    expect(setSlot?.annotations?.destructiveHint).toBe(true);
    expect(setSlot?.annotations?.idempotentHint).toBe(true);
  });

  it("applies schemas and returns validated structured content", async () => {
    const result = await client.callTool({
      name: "search_products",
      arguments: { query: "  milk  " },
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({
      query: "milk",
      total: 1,
      truncated: false,
      results: [
        { id: "s123", name: "Milk", price: 199, unitQuantity: "1 l" },
      ],
    });
    expect(mockClient.catalog.search).toHaveBeenCalledWith("milk");
  });

  it("rejects invalid input before invoking a handler", async () => {
    const result = await client.callTool({
      name: "search_products",
      arguments: { query: "   " },
    });

    expect(result.isError).toBe(true);
    expect(mockClient.catalog.search).toHaveBeenCalledTimes(0);
  });

  it("applies input defaults through the MCP protocol", async () => {
    const result = await client.callTool({
      name: "get_deliveries",
      arguments: {},
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({ total: 0, deliveries: [] });
    expect(mockClient.delivery.getDeliveries).toHaveBeenCalledWith(undefined);
  });

  it("returns current order status through the MCP protocol", async () => {
    const result = await client.callTool({
      name: "get_current_order_status",
      arguments: {},
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({
      totalDeliveries: 0,
      totalOrders: 0,
      deliveries: [],
    });
    expect(mockClient.delivery.getDeliveries).toHaveBeenCalledWith([
      "CURRENT",
    ]);
  });
});
