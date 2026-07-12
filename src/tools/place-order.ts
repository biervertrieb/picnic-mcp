import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getPicnicClient } from "./client.js";
import { formatPrice } from "./utility.js";

export function registerPlaceOrder(server: McpServer) {
  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description: "Confirm and place the current order. Two-phase: first call shows summary and asks for confirmation, second call with confirm=true executes.",
      inputSchema: z.object({
        orderId: z.string().describe("Order ID to confirm"),
        confirm: z.boolean().optional().default(false).describe("Set to true to confirm placement (first call omits this)"),
      }),
    },
    async ({ orderId, confirm }) => {
      if (!confirm) {
        try {
          const client = getPicnicClient();

          // Get delivery slot info from the confirmation response
          let slotInfo = "";
          try {
            const confirmation = await client.cart.confirmOrder(orderId);
            if (confirmation.delivery_slot) {
              const slot = confirmation.delivery_slot;
              const start = new Date(slot.window_start);
              const end = new Date(slot.window_end);
              slotInfo = `\nDelivery: ${start.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" })} ${start.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}–${end.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}`;
            }
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            text += `\n⚠️  Could not fetch delivery slot info: ${message}\n\n`;
          }

          // Fetch cart for item count and total (errors propagate if cart unavailable)
          let itemCount = 0;
          let totalPrice = "";
          try {
            const cart = await client.cart.getCart();
            itemCount = cart.total_count;
            totalPrice = formatPrice(cart.checkout_total_price || cart.total_price);
          } catch (err) {
            console.error(`Could not fetch cart for summary: ${err instanceof Error ? err.message : String(err)}`);
          }

          let text = `Place order ${orderId}?\n`;
          if (itemCount > 0 || totalPrice) {
            text += `Items: ${itemCount}\n`;
            text += `Total: ${totalPrice}${slotInfo}\n\n`;
          } else {
            text += `\n${slotInfo}\n\n`;
          }
          text += `Reply 'confirm' to place this order.`;

          return { content: [{ type: "text", text }] };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return {
            content: [{ type: "text", text: `Failed to get order summary: ${message}` }],
            isError: true,
          };
        }
      }

      // confirm === true — execute the placement
      try {
        const client = getPicnicClient();
        const confirmation = await client.cart.confirmOrder(orderId);

        let text = `Order confirmed!\n`;
        text += `Order ID: ${confirmation.order_id}\n`;

        if (confirmation.delivery_slot) {
          const slot = confirmation.delivery_slot;
          const date = new Date(slot.window_start);
          text += `Delivery: ${date.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" })} ${date.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}\n`;
        }

        return { content: [{ type: "text", text }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Failed to place order: ${message}` }],
          isError: true,
        };
      }
    },
  );
}
