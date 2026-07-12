import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getPicnicClient } from "./client.js";

export function registerGetCart(server: McpServer) {
  server.registerTool(
    "get_cart",
    {
      title: "Get Cart",
      description: "View current shopping cart contents, total price, and selected delivery slot.",
      inputSchema: z.object({}),
    },
    async () => {
      try {
        const client = getPicnicClient();
        const cart = await client.cart.getCart();

        let text = `Cart: ${cart.total_count} item${cart.total_count === 1 ? "" : "s"}, Total: ${formatPrice(cart.total_price)}\n\n`;

        if (cart.items.length === 0) {
          return { content: [{ type: "text", text: "Your cart is empty." }] };
        }

        for (const item of cart.items) {
          const name = item.items[0]?.name || "Unknown";
          const qty = item.items[0]?.unit_quantity || "";
          const price = formatPrice(item.display_price);
          const unitQty = item.items[0]?.unit_quantity;
          const qtyNum = unitQty ? parseInt(unitQty.match(/\d+/)?.[0] || "1", 10) : 1;
          text += `${name} x${qtyNum} — ${price}\n`;
        }

        if (cart.deposit_breakdown.length > 0) {
          const totalDeposit = cart.deposit_breakdown.reduce((sum: number, d: any) => sum + d.value * d.count, 0);
          text += `\nDeposit: ${formatPrice(totalDeposit)}\n`;
        }

        return { content: [{ type: "text", text }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Failed to get cart: ${message}` }],
          isError: true,
        };
      }
    },
  );
}

export function registerAddToCart(server: McpServer) {
  server.registerTool(
    "add_to_cart",
    {
      title: "Add to Cart",
      description: "Add a product to your shopping cart by ID.",
      inputSchema: z.object({
        productId: z.string().describe("Product ID, e.g. 's11295810'"),
        quantity: z.number().int().min(1).max(99).optional().default(1).describe("Quantity to add (default: 1)"),
      }),
    },
    async ({ productId, quantity }) => {
      try {
        const client = getPicnicClient();
        await client.cart.addProductToCart(productId, quantity);

        return {
          content: [{ type: "text", text: `Added ${quantity}x product ${productId} to cart.` }],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Failed to add to cart: ${message}` }],
          isError: true,
        };
      }
    },
  );
}

export function registerRemoveFromCart(server: McpServer) {
  server.registerTool(
    "remove_from_cart",
    {
      title: "Remove from Cart",
      description: "Remove a product from your shopping cart by ID.",
      inputSchema: z.object({
        productId: z.string().describe("Product ID to remove"),
        quantity: z.number().int().min(1).max(99).optional().default(1).describe("Quantity to remove (default: 1)"),
      }),
    },
    async ({ productId, quantity }) => {
      try {
        const client = getPicnicClient();
        await client.cart.removeProductFromCart(productId, quantity);

        return {
          content: [{ type: "text", text: `Removed ${quantity}x product ${productId} from cart.` }],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Failed to remove from cart: ${message}` }],
          isError: true,
        };
      }
    },
  );
}

export function registerClearCart(server: McpServer) {
  server.registerTool(
    "clear_cart",
    {
      title: "Clear Cart",
      description: "Remove all items from your shopping cart.",
      inputSchema: z.object({}),
    },
    async () => {
      try {
        const client = getPicnicClient();
        await client.cart.clearCart();

        return {
          content: [{ type: "text", text: "Cart cleared." }],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Failed to clear cart: ${message}` }],
          isError: true,
        };
      }
    },
  );
}

function formatPrice(cents: number): string {
  return `\u20AC${(cents / 100).toFixed(2)}`;
}
