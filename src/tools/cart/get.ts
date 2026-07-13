import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../../context.js";
import { getArticleQuantity } from "../cart-state.js";
import { readOnlyAnnotations } from "../annotations.js";
import { formatPrice, toolError } from "../utility.js";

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
        return toolError("get_cart", "Failed to get cart", err);
      }
    },
  );
}
