import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../../context.js";
import { ActionError } from "../../errors.js";
import { CONFIRMATION_TTL_MINUTES } from "../../constants.js";
import { getCartProductQuantity } from "../cart-state.js";
import { sellingUnitIdSchema } from "../schemas.js";
import { destructiveAnnotations } from "../annotations.js";
import { toolError } from "../utility.js";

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
          const cart = await context.mutations.withCart(() =>
            client.cart.getCart(),
          );
          if (!cart.state_token) {
            throw new ActionError("Picnic did not return a cart state token.");
          }
          const article = cart.items
            .flatMap((line) => line.items)
            .find((item) => item.id === productId);
          if (!article) {
            throw new ActionError(`Product ${productId} is not in the cart.`);
          }
          const availableQuantity = getCartProductQuantity(cart, productId);
          if (quantity > availableQuantity) {
            throw new ActionError(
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
                  `Call remove_from_cart again with the same productId, quantity, and confirmationToken within ${CONFIRMATION_TTL_MINUTES} minutes.`,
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
            throw new ActionError(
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
        return toolError(
          "remove_from_cart",
          "Failed to remove from cart",
          err,
        );
      }
    },
  );
}
