import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestServer } from "../mocks/test-server.js";
import { formatPrice } from "../../src/tools/utility.js";

vi.mock("../../src/tools/client.js", () => ({
  getPicnicClient: vi.fn(),
  validateAuth: vi.fn().mockResolvedValue(undefined),
}));

const { getPicnicClient } = await import("../../src/tools/client.js");
import { registerPlaceOrder } from "../../src/tools/place-order.js";

function getConfirmationToken(text: string): string {
  const token = text.match(/Confirmation token: ([0-9a-f-]+)/)?.[1];
  if (!token) throw new Error("Confirmation token missing from response");
  return token;
}

function createCart(stateToken = "cart-state-1") {
  const start = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const end = new Date(Date.now() + 26 * 60 * 60 * 1000).toISOString();
  return {
    id: "o_abc123",
    state_token: stateToken,
    total_count: 5,
    total_price: 2500,
    checkout_total_price: 2500,
    selected_slot: { slot_id: "slot_1" },
    delivery_slots: [
      {
        slot_id: "slot_1",
        window_start: start,
        window_end: end,
        is_available: true,
        reserved: false,
      },
    ],
  };
}

describe("place_order", () => {
  let server: ReturnType<typeof createTestServer>;
  let mockClient: any;

  beforeEach(() => {
    server = createTestServer();
    mockClient = {
      cart: {
        confirmOrder: vi.fn(),
        getCart: vi.fn(),
        getMinimumOrderValue: vi.fn().mockResolvedValue({
          slot_id: "slot_1",
          minimum_order_value: 2000,
        }),
        getOrderStatus: vi.fn(),
      },
    };
    (getPicnicClient as any).mockReturnValue(mockClient);
    registerPlaceOrder(server as any);
  });

  it("returns a state-bound preview without placing the order", async () => {
    mockClient.cart.getCart.mockResolvedValue(createCart());

    const result = await server.callTool("place_order", {
      orderId: "o_abc123",
    });

    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain("Place order o_abc123?");
    expect(result.content[0].text).toContain("Items: 5");
    expect(result.content[0].text).toContain(formatPrice(2500));
    expect(result.content[0].text).toContain("Confirmation token:");
    expect(mockClient.cart.confirmOrder).not.toHaveBeenCalled();
  });

  it("preserves a zero checkout total", async () => {
    mockClient.cart.getCart.mockResolvedValue({
      ...createCart(),
      checkout_total_price: 0,
    });
    mockClient.cart.getMinimumOrderValue.mockResolvedValue({
      slot_id: "slot_1",
      minimum_order_value: 0,
    });

    const result = await server.callTool("place_order", {
      orderId: "o_abc123",
    });

    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain(`Total: ${formatPrice(0)}`);
  });

  it("places the order with a matching confirmation token and unchanged state", async () => {
    mockClient.cart.getCart.mockResolvedValue(createCart());
    mockClient.cart.confirmOrder.mockResolvedValue({
      order_id: "o_abc123",
      delivery_slot: {},
    });

    const preview = await server.callTool("place_order", {
      orderId: "o_abc123",
    });
    const confirmationToken = getConfirmationToken(preview.content[0].text);
    const result = await server.callTool("place_order", {
      orderId: "o_abc123",
      confirmationToken,
    });

    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain("Order confirmed!");
    expect(mockClient.cart.confirmOrder).toHaveBeenCalledOnce();
    expect(mockClient.cart.confirmOrder).toHaveBeenCalledWith("o_abc123");
  });

  it("rejects confirmation when the cart changed after preview", async () => {
    mockClient.cart.getCart
      .mockResolvedValueOnce(createCart("cart-state-1"))
      .mockResolvedValueOnce(createCart("cart-state-2"));

    const preview = await server.callTool("place_order", {
      orderId: "o_abc123",
    });
    const confirmationToken = getConfirmationToken(preview.content[0].text);
    const result = await server.callTool("place_order", {
      orderId: "o_abc123",
      confirmationToken,
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("state changed");
    expect(mockClient.cart.confirmOrder).not.toHaveBeenCalled();
  });

  it("rejects a confirmation token after it has been used", async () => {
    mockClient.cart.getCart.mockResolvedValue(createCart());
    mockClient.cart.confirmOrder.mockResolvedValue({
      order_id: "o_abc123",
      delivery_slot: {},
    });

    const preview = await server.callTool("place_order", {
      orderId: "o_abc123",
    });
    const confirmationToken = getConfirmationToken(preview.content[0].text);
    await server.callTool("place_order", {
      orderId: "o_abc123",
      confirmationToken,
    });
    const replay = await server.callTool("place_order", {
      orderId: "o_abc123",
      confirmationToken,
    });

    expect(replay.isError).toBe(true);
    expect(replay.content[0].text).toContain("invalid or expired");
    expect(mockClient.cart.confirmOrder).toHaveBeenCalledOnce();
  });

  it("rejects an order ID that does not match the current cart", async () => {
    mockClient.cart.getCart.mockResolvedValue(createCart());

    const result = await server.callTool("place_order", {
      orderId: "o_other",
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("does not match the current cart");
    expect(mockClient.cart.confirmOrder).not.toHaveBeenCalled();
  });

  it("rejects an empty cart before issuing a token", async () => {
    mockClient.cart.getCart.mockResolvedValue({
      ...createCart(),
      total_count: 0,
    });

    const result = await server.callTool("place_order", {
      orderId: "o_abc123",
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("empty cart");
    expect(result.content[0].text).not.toContain("Confirmation token:");
  });

  it("rejects a cart below the selected slot minimum", async () => {
    mockClient.cart.getCart.mockResolvedValue(createCart());
    mockClient.cart.getMinimumOrderValue.mockResolvedValue({
      slot_id: "slot_1",
      minimum_order_value: 3000,
    });

    const result = await server.callTool("place_order", {
      orderId: "o_abc123",
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("below the minimum");
  });

  it("reconciles an ambiguous checkout response using order status", async () => {
    mockClient.cart.getCart.mockResolvedValue(createCart());
    mockClient.cart.confirmOrder.mockRejectedValue(new Error("timeout"));
    mockClient.cart.getOrderStatus.mockResolvedValue({
      checkout_status: "FINISHED",
    });

    const preview = await server.callTool("place_order", {
      orderId: "o_abc123",
    });
    const confirmationToken = getConfirmationToken(preview.content[0].text);
    const result = await server.callTool("place_order", {
      orderId: "o_abc123",
      confirmationToken,
    });

    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain("Order confirmed!");
    expect(mockClient.cart.confirmOrder).toHaveBeenCalledOnce();
    expect(mockClient.cart.getOrderStatus).toHaveBeenCalledWith("o_abc123");
  });
});
