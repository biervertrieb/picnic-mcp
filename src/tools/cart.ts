import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../context.js";
import { getArticleQuantity, getCartProductQuantity } from "./cart-state.js";
import { sellingUnitIdSchema } from "./schemas.js";
import { formatPrice, logError, publicErrorMessage } from "./utility.js";
import {
  additiveAnnotations,
  destructiveAnnotations,
  readOnlyAnnotations,
} from "./annotations.js";

export function registerGetCart(server: McpServer, context: AppContext) {
  server.registerTool(
    "get_cart",
    {
      title: "Get Cart",
      description:
        "View current shopping cart contents, total price, and selected delivery slot.",
      annotations: readOnlyAnnotations,
      inputSchema: z.object({}),
      outputSchema: z.object({
        cartId: z.string(),
        totalCount: z.number().int(),
        totalPrice: z.number(),
        items: z.array(
          z.object({
            productId: z.string(),
            name: z.string(),
            count: z.number().int(),
            unitQuantity: z.string(),
            unitPrice: z.number(),
          }),
        ),
        selectedSlot: z
          .object({
            slotId: z.string(),
            windowStart: z.string(),
            windowEnd: z.string(),
          })
          .nullable(),
      }),
    },
    async () => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();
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
          return {
            content: [{ type: "text", text }],
            structuredContent: {
              cartId: cart.id,
              totalCount: cart.total_count,
              totalPrice: cart.total_price,
              items: [],
              selectedSlot: selectedSlot
                ? {
                    slotId: selectedSlot.slot_id,
                    windowStart: selectedSlot.window_start,
                    windowEnd: selectedSlot.window_end,
                  }
                : null,
            },
          };
        }

        text += "\n";
        for (const line of cart.items) {
          for (const article of line.items) {
            const count = getArticleQuantity(article);
            text += `${article.name || "Unknown"} x${count}`;
            if (article.unit_quantity) text += ` (${article.unit_quantity})`;
            text += ` — ${formatPrice(article.price)} each · ID: ${article.id}\n`;
          }
          text += `Line total: ${formatPrice(line.display_price)}\n`;
        }

        if (cart.deposit_breakdown.length > 0) {
          const totalDeposit = cart.deposit_breakdown.reduce<number>(
            (sum, deposit) => sum + deposit.value * deposit.count,
            0,
          );
          text += `\nDeposit: ${formatPrice(totalDeposit)}\n`;
        }

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            cartId: cart.id,
            totalCount: cart.total_count,
            totalPrice: cart.total_price,
            items: cart.items.flatMap((line) =>
              line.items.map((article) => ({
                productId: article.id,
                name: article.name || "Unknown",
                count: getArticleQuantity(article),
                unitQuantity: article.unit_quantity || "",
                unitPrice: article.price,
              })),
            ),
            selectedSlot: selectedSlot
              ? {
                  slotId: selectedSlot.slot_id,
                  windowStart: selectedSlot.window_start,
                  windowEnd: selectedSlot.window_end,
                }
              : null,
          },
        };
      } catch (err) {
        logError("get_cart", err);
        const message = publicErrorMessage(err);
        return {
          content: [{ type: "text", text: `Failed to get cart: ${message}` }],
          isError: true,
        };
      }
    },
  );
}

export function registerAddToCart(server: McpServer, context: AppContext) {
  server.registerTool(
    "add_to_cart",
    {
      title: "Add to Cart",
      description: "Add a product to your shopping cart by ID.",
      annotations: additiveAnnotations,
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
      outputSchema: z.object({
        productId: z.string(),
        quantity: z.number().int(),
        status: z.literal("added"),
      }),
    },
    async ({ productId, quantity }) => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();
        const applied = await context.mutations.withCart(async () => {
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
          structuredContent: { productId, quantity, status: "added" as const },
        };
      } catch (err) {
        logError("add_to_cart", err);
        const message = publicErrorMessage(err);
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

export function registerRemoveFromCart(server: McpServer, context: AppContext) {
  server.registerTool(
    "remove_from_cart",
    {
      title: "Remove from Cart",
      description:
        "Remove a product from your shopping cart. First call returns a state-bound confirmation token; repeat with that token to execute.",
      annotations: destructiveAnnotations,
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
      outputSchema: z.object({
        status: z.enum(["preview", "removed"]),
        productId: z.string(),
        quantity: z.number().int(),
        confirmationToken: z.string().optional(),
        expiresAt: z.string().optional(),
      }),
    },
    async ({ productId, quantity, confirmationToken }) => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();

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

          const confirmation = context.confirmations.create({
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
                  `Confirmation token: ${confirmation.token}\n` +
                  "Call remove_from_cart again with the same productId, quantity, and confirmationToken within 5 minutes.",
              },
            ],
            structuredContent: {
              status: "preview" as const,
              productId,
              quantity,
              confirmationToken: confirmation.token,
              expiresAt: confirmation.expiresAt,
            },
          };
        }

        await context.mutations.withCart(async () => {
          const current = await client.cart.getCart();
          context.confirmations.consume(confirmationToken, {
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
          structuredContent: {
            status: "removed" as const,
            productId,
            quantity,
          },
        };
      } catch (err) {
        logError("remove_from_cart", err);
        const message = publicErrorMessage(err);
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

export function registerClearCart(server: McpServer, context: AppContext) {
  server.registerTool(
    "clear_cart",
    {
      title: "Clear Cart",
      description:
        "Remove all items from your shopping cart. First call returns a state-bound confirmation token; repeat with that token to execute.",
      annotations: destructiveAnnotations,
      inputSchema: z.object({
        confirmationToken: z
          .string()
          .uuid()
          .optional()
          .describe("Token returned by the preview call"),
      }),
      outputSchema: z.object({
        status: z.enum(["already_empty", "preview", "cleared"]),
        cartId: z.string(),
        itemCount: z.number().int(),
        confirmationToken: z.string().optional(),
        expiresAt: z.string().optional(),
      }),
    },
    async ({ confirmationToken }) => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();

        if (!confirmationToken) {
          const cart = await client.cart.getCart();
          if (!cart.state_token) {
            throw new Error("Picnic did not return a cart state token.");
          }
          if (cart.total_count === 0) {
            return {
              content: [{ type: "text", text: "Your cart is already empty." }],
              structuredContent: {
                status: "already_empty" as const,
                cartId: cart.id,
                itemCount: 0,
              },
            };
          }

          const confirmation = context.confirmations.create({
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
                  `Confirmation token: ${confirmation.token}\n` +
                  "Call clear_cart again with the confirmationToken within 5 minutes.",
              },
            ],
            structuredContent: {
              status: "preview" as const,
              cartId: cart.id,
              itemCount: cart.total_count,
              confirmationToken: confirmation.token,
              expiresAt: confirmation.expiresAt,
            },
          };
        }

        let clearedCartId = "";
        await context.mutations.withCart(async () => {
          const current = await client.cart.getCart();
          clearedCartId = current.id;
          context.confirmations.consume(confirmationToken, {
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

        return {
          content: [{ type: "text", text: "Cart cleared." }],
          structuredContent: {
            status: "cleared" as const,
            cartId: clearedCartId,
            itemCount: 0,
          },
        };
      } catch (err) {
        logError("clear_cart", err);
        const message = publicErrorMessage(err);
        return {
          content: [{ type: "text", text: `Failed to clear cart: ${message}` }],
          isError: true,
        };
      }
    },
  );
}
