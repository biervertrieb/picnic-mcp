import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getPicnicClient, validateAuth } from "./client.js";
import {
  consumeConfirmation,
  createConfirmation,
} from "./confirmations.js";
import { sellingUnitIdSchema } from "./schemas.js";
import { formatPrice, logError } from "./utility.js";

export function registerGetCart(server: McpServer) {
  server.registerTool(
    "get_cart",
    {
      title: "Get Cart",
      description:
        "View current shopping cart contents, total price, and selected delivery slot.",
      inputSchema: z.object({}),
    },
    async () => {
      try {
        await validateAuth();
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
          text += `${name} — ${price}\n`;
        }

        if (cart.deposit_breakdown.length > 0) {
          // TODO: Verify actual API response shape for deposit_breakdown.
          // SDK types say DepositBreakdown = { type: string; value: number },
          // but runtime may include a `count` field. Test against live data.
          const totalDeposit = cart.deposit_breakdown.reduce<number>(
            (sum, d) => sum + (d as any).value * ((d as any).count ?? 1),
            0,
          );
          text += `\nDeposit: ${formatPrice(totalDeposit)}\n`;
        }

        return { content: [{ type: "text", text }] };
      } catch (err) {
        logError("get_cart", err);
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
        productId: sellingUnitIdSchema.describe(
          "Product ID from search_products, e.g. 's11295810'",
        ),
        quantity: z
          .number()
          .int()
          .min(1)
          .max(99)
          .optional()
          .default(1)
          .describe("Quantity to add (default: 1)"),
      }),
    },
    async ({ productId, quantity }) => {
      try {
        await validateAuth();
        const client = getPicnicClient();
        await client.cart.addProductToCart(productId, quantity);

        return {
          content: [
            {
              type: "text",
              text: `Added ${quantity}x product ${productId} to cart.`,
            },
          ],
        };
      } catch (err) {
        logError("add_to_cart", err);
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [
            { type: "text", text: `Failed to add to cart: ${message}` },
          ],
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
      description:
        "Remove a product from your shopping cart. First call returns a state-bound confirmation token; repeat with that token to execute.",
      inputSchema: z.object({
        productId: sellingUnitIdSchema.describe(
          "Product ID from search_products, e.g. 's11295810'",
        ),
        quantity: z
          .number()
          .int()
          .min(1)
          .max(99)
          .optional()
          .default(1)
          .describe("Quantity to remove (default: 1)"),
        confirmationToken: z
          .string()
          .uuid()
          .optional()
          .describe("Token returned by the preview call"),
      }),
    },
    async ({ productId, quantity, confirmationToken }) => {
      try {
        await validateAuth();
        const client = getPicnicClient();

        const cart = await client.cart.getCart();
        if (!cart.state_token) {
          throw new Error("Picnic did not return a cart state token.");
        }

        if (!confirmationToken) {
          const article = cart.items
            .flatMap((line) => line.items)
            .find((item) => item.id === productId);
          if (!article) {
            throw new Error(`Product ${productId} is not in the cart.`);
          }

          const token = createConfirmation({
            operation: "remove_from_cart",
            targetId: productId,
            quantity,
            state: cart.state_token,
          });
          return {
            content: [
              {
                type: "text",
                text:
                  `Remove ${quantity}x ${article.name} (${productId}) from the cart?\n` +
                  `Confirmation token: ${token}\n` +
                  "Call remove_from_cart again with the same productId, quantity, and confirmationToken within 5 minutes.",
              },
            ],
          };
        }

        consumeConfirmation(confirmationToken, {
          operation: "remove_from_cart",
          targetId: productId,
          quantity,
          state: cart.state_token,
        });
        await client.cart.removeProductFromCart(productId, quantity);

        return {
          content: [
            {
              type: "text",
              text: `Removed ${quantity}x product ${productId} from cart.`,
            },
          ],
        };
      } catch (err) {
        logError("remove_from_cart", err);
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [
            { type: "text", text: `Failed to remove from cart: ${message}` },
          ],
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
      description:
        "Remove all items from your shopping cart. First call returns a state-bound confirmation token; repeat with that token to execute.",
      inputSchema: z.object({
        confirmationToken: z
          .string()
          .uuid()
          .optional()
          .describe("Token returned by the preview call"),
      }),
    },
    async ({ confirmationToken }) => {
      try {
        await validateAuth();
        const client = getPicnicClient();

        const cart = await client.cart.getCart();
        if (!cart.state_token) {
          throw new Error("Picnic did not return a cart state token.");
        }

        if (!confirmationToken) {
          if (cart.total_count === 0) {
            return { content: [{ type: "text", text: "Your cart is already empty." }] };
          }

          const token = createConfirmation({
            operation: "clear_cart",
            targetId: cart.id,
            state: cart.state_token,
          });
          return {
            content: [
              {
                type: "text",
                text:
                  `Clear all ${cart.total_count} items from cart ${cart.id}?\n` +
                  `Confirmation token: ${token}\n` +
                  "Call clear_cart again with the confirmationToken within 5 minutes.",
              },
            ],
          };
        }

        consumeConfirmation(confirmationToken, {
          operation: "clear_cart",
          targetId: cart.id,
          state: cart.state_token,
        });
        await client.cart.clearCart();

        return { content: [{ type: "text", text: "Cart cleared." }] };
      } catch (err) {
        logError("clear_cart", err);
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Failed to clear cart: ${message}` }],
          isError: true,
        };
      }
    },
  );
}
