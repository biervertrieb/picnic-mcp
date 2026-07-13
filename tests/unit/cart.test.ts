import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  asMcpServer,
  createTestContext,
  createTestServer,
  structuredContent,
} from "../mocks/test-server.js";
import { formatPrice } from "../../src/tools/utility.js";

import { registerAddToCart, registerRemoveFromCart, registerGetCart, registerClearCart } from "../../src/tools/cart.js";

function createMockClient() {
  const client = {
    cart: {
      getCart: vi.fn(),
      addProductToCart: vi.fn(),
      removeProductFromCart: vi.fn(),
      clearCart: vi.fn(),
    },
  };
  client.cart.getCart.mockResolvedValue({
    items: [],
    analytics_context_data: { items_list: [] },
  });
  client.cart.addProductToCart.mockImplementation(
    (productId: string, quantity: number) =>
      Promise.resolve({
        items: [],
        analytics_context_data: {
          items_list: [{ product_id: productId, quantity }],
        },
      }),
  );
  return client;
}

describe("cart tools", () => {
  let server: ReturnType<typeof createTestServer>;
  let mockClient: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createTestServer();
    mockClient = createMockClient();
    const context = createTestContext(mockClient);

    // Register all cart tools
    registerGetCart(asMcpServer(server), context);
    registerAddToCart(asMcpServer(server), context);
    registerRemoveFromCart(asMcpServer(server), context);
    registerClearCart(asMcpServer(server), context);
  });

  describe("add_to_cart", () => {
    it("passes the selling unit ID unchanged to the SDK", async () => {
      await server.callTool("add_to_cart", { productId: "s11295810", quantity: 2 });

      expect(mockClient.cart.addProductToCart).toHaveBeenCalledWith("s11295810", 2);
    });

    it("passes through whatever quantity is provided", async () => {
      await server.callTool("add_to_cart", { productId: "s11295810", quantity: 5 });

      expect(mockClient.cart.addProductToCart).toHaveBeenCalledWith("s11295810", 5);
    });

    it("returns success message with original product ID (including prefix)", async () => {
      const result = await server.callTool("add_to_cart", { productId: "s11295810", quantity: 3 });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("3x");
      expect(result.content[0].text).toContain("s11295810"); // shows original ID to user
    });

    it("returns error when SDK throws", async () => {
      mockClient.cart.addProductToCart.mockRejectedValue(new Error("product not found"));

      const result = await server.callTool("add_to_cart", { productId: "s99999999" });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Failed to add to cart");
    });
  });

  describe("remove_from_cart", () => {
    const cart = {
      state_token: "cart-state-1",
      items: [
        {
          items: [{ id: "s11295810", name: "Water" }],
        },
      ],
    };

    function getConfirmationToken(text: string): string {
      const token = text.match(/Confirmation token: ([0-9a-f-]+)/)?.[1];
      if (!token) throw new Error("Confirmation token missing from response");
      return token;
    }

    it("previews removal without changing the cart", async () => {
      mockClient.cart.getCart.mockResolvedValue(cart);
      mockClient.cart.removeProductFromCart.mockResolvedValue({
        items: [],
        analytics_context_data: { items_list: [] },
      });

      const result = await server.callTool("remove_from_cart", {
        productId: "s11295810",
        quantity: 1,
      });

      expect(result.content[0].text).toContain("Remove 1 of 1x Water");
      expect(result.content[0].text).toContain("Confirmation token:");
      expect(mockClient.cart.removeProductFromCart).not.toHaveBeenCalled();
    });

    it("removes the product when the token and cart state match", async () => {
      mockClient.cart.getCart.mockResolvedValue(cart);
      mockClient.cart.removeProductFromCart.mockResolvedValue({
        items: [],
        analytics_context_data: { items_list: [] },
      });

      const preview = await server.callTool("remove_from_cart", {
        productId: "s11295810",
        quantity: 1,
      });
      const confirmationToken = getConfirmationToken(preview.content[0].text);
      const result = await server.callTool("remove_from_cart", {
        productId: "s11295810",
        quantity: 1,
        confirmationToken,
      });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Removed 1x product s11295810");
      expect(mockClient.cart.removeProductFromCart).toHaveBeenCalledWith(
        "s11295810",
        1,
      );
    });

    it("rejects removal when the cart changed after preview", async () => {
      mockClient.cart.getCart
        .mockResolvedValueOnce(cart)
        .mockResolvedValueOnce({ ...cart, state_token: "cart-state-2" });

      const preview = await server.callTool("remove_from_cart", {
        productId: "s11295810",
        quantity: 1,
      });
      const confirmationToken = getConfirmationToken(preview.content[0].text);
      const result = await server.callTool("remove_from_cart", {
        productId: "s11295810",
        quantity: 1,
        confirmationToken,
      });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("state changed");
      expect(mockClient.cart.removeProductFromCart).not.toHaveBeenCalled();
    });

    it("rejects removal above the available quantity", async () => {
      mockClient.cart.getCart.mockResolvedValue(cart);

      const result = await server.callTool("remove_from_cart", {
        productId: "s11295810",
        quantity: 2,
      });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("only 1");
      expect(mockClient.cart.removeProductFromCart).not.toHaveBeenCalled();
    });
  });

  describe("get_cart", () => {
    it("returns empty cart message when cart is empty", async () => {
      mockClient.cart.getCart.mockResolvedValue({
        id: "cart_1",
        total_count: 0,
        items: [],
        total_price: 0,
        deposit_breakdown: [],
        delivery_slots: [],
        selected_slot: null,
      });

      const result = await server.callTool("get_cart", {});

      expect(result.content[0].text).toContain("Cart ID: cart_1");
      expect(result.content[0].text).toContain("Your cart is empty.");
    });

    it("lists items with prices when cart has items", async () => {
      mockClient.cart.getCart.mockResolvedValue({
        id: "cart_1",
        total_count: 2,
        items: [
          {
            type: "ORDER_LINE" as const,
            id: "line1",
            items: [{ type: "ORDER_ARTICLE" as const, id: "s1", name: "Water", unit_quantity: "6 x 500 ml", price: 150, decorators: [{ type: "QUANTITY", quantity: 2 }] }],
            display_price: 250,
          },
        ],
        total_price: 250,
        deposit_breakdown: [],
        delivery_slots: [],
        selected_slot: null,
      });

      const result = await server.callTool("get_cart", {});

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Water");
      expect(result.content[0].text).toContain("x2");
      expect(result.content[0].text).toContain("ID: s1");
      expect(result.content[0].text).toContain(formatPrice(250));
      const items = structuredContent(result).items as Array<
        Record<string, unknown>
      >;
      expect(items[0]).toMatchObject({
        productId: "s1",
        unitPrice: 150,
      });
      expect(items[0].linePrice).toBeUndefined();
    });

    it("returns error when SDK throws", async () => {
      mockClient.cart.getCart.mockRejectedValue(new Error("auth expired"));

      const result = await server.callTool("get_cart", {});

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Failed to get cart");
    });
  });

  describe("clear_cart", () => {
    const cart = {
      id: "cart_1",
      state_token: "cart-state-1",
      total_count: 2,
    };

    function getConfirmationToken(text: string): string {
      const token = text.match(/Confirmation token: ([0-9a-f-]+)/)?.[1];
      if (!token) throw new Error("Confirmation token missing from response");
      return token;
    }

    it("previews clearing without changing the cart", async () => {
      mockClient.cart.getCart.mockResolvedValue(cart);
      mockClient.cart.clearCart.mockResolvedValue({ total_count: 0, items: [] });

      const result = await server.callTool("clear_cart", {});

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Clear all 2 items");
      expect(result.content[0].text).toContain("Confirmation token:");
      expect(mockClient.cart.clearCart).not.toHaveBeenCalled();
    });

    it("clears the cart when the token and cart state match", async () => {
      mockClient.cart.getCart.mockResolvedValue(cart);
      mockClient.cart.clearCart.mockResolvedValue({ total_count: 0, items: [] });

      const preview = await server.callTool("clear_cart", {});
      const confirmationToken = getConfirmationToken(preview.content[0].text);
      const result = await server.callTool("clear_cart", { confirmationToken });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toBe("Cart cleared.");
      expect(mockClient.cart.clearCart).toHaveBeenCalledOnce();
    });

    it("returns error when SDK throws", async () => {
      mockClient.cart.getCart.mockResolvedValue(cart);
      mockClient.cart.clearCart.mockRejectedValue(new Error("cart locked"));

      const preview = await server.callTool("clear_cart", {});
      const confirmationToken = getConfirmationToken(preview.content[0].text);
      const result = await server.callTool("clear_cart", { confirmationToken });

      expect(result.isError).toBe(true);
    });
  });
});
