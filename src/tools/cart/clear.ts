import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../../context.js";
import { ActionError } from "../../errors.js";
import { CONFIRMATION_TTL_MINUTES } from "../../constants.js";
import { destructiveAnnotations } from "../annotations.js";
import { toolError } from "../utility.js";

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
          const cart = await context.mutations.withCart(() =>
            client.cart.getCart(),
          );
          if (!cart.state_token) {
            throw new ActionError("Picnic did not return a cart state token.");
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
                  `Call clear_cart again with the confirmationToken within ${CONFIRMATION_TTL_MINUTES} minutes.`,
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
            throw new ActionError("Picnic did not return an empty cart after clearing.");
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
        return toolError("clear_cart", "Failed to clear cart", err);
      }
    },
  );
}
