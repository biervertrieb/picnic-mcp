import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getPicnicClient, validateAuth } from "./client.js";
import {
  consumeConfirmation,
  createConfirmation,
} from "./confirmations.js";
import { getArticleQuantity, getCartProductQuantity } from "./cart-state.js";
import { withCartMutation } from "./mutation-coordinator.js";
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

        let text = `Cart ID: ${cart.id}\n`;
        text += `Items: ${cart.total_count}, Total: ${formatPrice(cart.total_price)}\n`;

        const selectedSlot = cart.delivery_slots.find(
          (slot) => slot.slot_id === cart.selected_slot?.slot_id,
        );
        if (selectedSlot) {
          text += `Selected slot: ${selectedSlot.slot_id} (${selectedSlot.window_start} - ${selectedSlot.window_end})\n`;
        } else {
          text += "Selected slot: none\n";
        }

        if (cart.items.length === 0) {
          text += "\nYour cart is empty.";
          return { content: [{ type: "text", text }] };
        }

        text += "\n";
        for (const line of cart.items) {
          for (const article of line.items) {
            const count = getArticleQuantity(article);
            text += `${article.name || "Unknown"} x${count}`;
            if (article.unit_quantity) text += ` (${article.unit_quantity})`;
            text += ` — ${formatPrice(line.display_price)} · ID: ${article.id}\n`;
          }
        }

        if (cart.deposit_breakdown.length > 0) {
          const totalDeposit = cart.deposit_breakdown.reduce<number>(
            (sum, deposit) => sum + deposit.value * deposit.count,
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
        const applied = await withCartMutation(async () => {
          const before = await client.cart.getCart();
          const beforeQuantity = getCartProductQuantity(before, productId);
          let after;
          try {
            after = await client.cart.addProductToCart(productId, quantity);
          } catch (error) {
            after = await client.cart.getCart();
            if (
              getCartProductQuantity(after, productId) - beforeQuantity !==
              quantity
            ) {
              throw error;
            }
          }
          return getCartProductQuantity(after, productId) - beforeQuantity;
        });
        if (applied !== quantity) {
          throw new Error(
            `Picnic applied ${applied} instead of the requested ${quantity}.`,
          );
        }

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

        if (!confirmationToken) {
          const cart = await client.cart.getCart();
          if (!cart.state_token) {
            throw new Error("Picnic did not return a cart state token.");
          }
          const article = cart.items
            .flatMap((line) => line.items)
            .find((item) => item.id === productId);
          if (!article) {
            throw new Error(`Product ${productId} is not in the cart.`);
          }
          const availableQuantity = getCartProductQuantity(cart, productId);
          if (quantity > availableQuantity) {
            throw new Error(
              `Cannot remove ${quantity}; only ${availableQuantity} of ${productId} are in the cart.`,
            );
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
                  `Remove ${quantity} of ${availableQuantity}x ${article.name} (${productId}) from the cart?\n` +
                  `Confirmation token: ${token}\n` +
                  "Call remove_from_cart again with the same productId, quantity, and confirmationToken within 5 minutes.",
              },
            ],
          };
        }

        await withCartMutation(async () => {
          const current = await client.cart.getCart();
          consumeConfirmation(confirmationToken, {
            operation: "remove_from_cart",
            targetId: productId,
            quantity,
            state: current.state_token,
          });
          const beforeQuantity = getCartProductQuantity(current, productId);
          let after;
          try {
            after = await client.cart.removeProductFromCart(
              productId,
              quantity,
            );
          } catch (error) {
            after = await client.cart.getCart();
            if (
              beforeQuantity - getCartProductQuantity(after, productId) !==
              quantity
            ) {
              throw error;
            }
          }
          const removed = beforeQuantity - getCartProductQuantity(after, productId);
          if (removed !== quantity) {
            throw new Error(
              `Picnic removed ${removed} instead of the requested ${quantity}.`,
            );
          }
        });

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

        if (!confirmationToken) {
          const cart = await client.cart.getCart();
          if (!cart.state_token) {
            throw new Error("Picnic did not return a cart state token.");
          }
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

        await withCartMutation(async () => {
          const current = await client.cart.getCart();
          consumeConfirmation(confirmationToken, {
            operation: "clear_cart",
            targetId: current.id,
            state: current.state_token,
          });
          let cleared;
          try {
            cleared = await client.cart.clearCart();
          } catch (error) {
            cleared = await client.cart.getCart();
            if (cleared.total_count !== 0 || cleared.items.length !== 0) {
              throw error;
            }
          }
          if (cleared.total_count !== 0 || cleared.items.length !== 0) {
            throw new Error("Picnic did not return an empty cart after clearing.");
          }
        });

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
