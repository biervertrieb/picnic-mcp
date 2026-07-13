import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../../context.js";
import { ActionError } from "../../errors.js";
import { getCartProductQuantity } from "../cart-state.js";
import { sellingUnitIdSchema } from "../schemas.js";
import { additiveAnnotations } from "../annotations.js";
import { toolError } from "../utility.js";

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
          throw new ActionError(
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
        return toolError("add_to_cart", "Failed to add to cart", err);
      }
    },
  );
}
