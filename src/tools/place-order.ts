import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getPicnicClient, validateAuth } from "./client.js";
import {
  consumeConfirmation,
  createConfirmation,
} from "./confirmations.js";
import { formatPrice, logError } from "./utility.js";
import { withCartMutation } from "./mutation-coordinator.js";
import { destructiveAnnotations } from "./annotations.js";

export function registerPlaceOrder(server: McpServer) {
  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Place the current order. First call returns a state-bound confirmation token; repeat with that token to execute.",
      annotations: destructiveAnnotations,
      inputSchema: z.object({
        orderId: z.string().trim().min(1).max(200).describe("Order ID to confirm"),
        confirmationToken: z
          .string()
          .uuid()
          .optional()
          .describe("Token returned by the preview call"),
      }),
      outputSchema: z.object({
        status: z.enum(["preview", "confirmed"]),
        orderId: z.string(),
        confirmationToken: z.string().optional(),
        expiresAt: z.string().optional(),
      }),
    },
    async ({ orderId, confirmationToken }) => {
      try {
        await validateAuth();
        const client = getPicnicClient();

        if (!confirmationToken) {
          const cart = await client.cart.getCart();
          if (cart.id !== orderId) {
            throw new Error(
              `Order ID ${orderId} does not match the current cart ${cart.id}.`,
            );
          }
          if (!cart.state_token) {
            throw new Error("Picnic did not return a cart state token.");
          }
          const selectedSlot = cart.delivery_slots.find(
            (slot) => slot.slot_id === cart.selected_slot?.slot_id,
          );
          if (cart.total_count === 0) {
            throw new Error("Cannot place an empty cart.");
          }
          if (!selectedSlot) {
            throw new Error("Select a delivery slot before placing the order.");
          }
          if (!selectedSlot.is_available && !selectedSlot.reserved) {
            throw new Error("The selected delivery slot is not available.");
          }
          const minimum = await client.cart.getMinimumOrderValue();
          if (minimum.slot_id !== selectedSlot.slot_id) {
            throw new Error("The minimum order value belongs to another slot.");
          }
          const total = cart.checkout_total_price || cart.total_price;
          if (total < minimum.minimum_order_value) {
            throw new Error(
              `Cart total is ${formatPrice(minimum.minimum_order_value - total)} below the minimum order value.`,
            );
          }
          let text = `Place order ${orderId}?\n`;
          text += `Items: ${cart.total_count}\n`;
          text += `Total: ${formatPrice(cart.checkout_total_price || cart.total_price)}\n`;

          if (selectedSlot?.window_start && selectedSlot.window_end) {
            const start = new Date(selectedSlot.window_start);
            const end = new Date(selectedSlot.window_end);
            if (!isNaN(start.getTime()) && !isNaN(end.getTime())) {
              text += `Delivery: ${start.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" })} ${start.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}–${end.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}\n`;
            }
          }

          const confirmation = createConfirmation({
            operation: "place_order",
            targetId: orderId,
            state: cart.state_token,
          });
          text += `Confirmation token: ${confirmation.token}\n`;
          text +=
            "Call place_order again with the same orderId and confirmationToken within 5 minutes.";
          return {
            content: [{ type: "text", text }],
            structuredContent: {
              status: "preview" as const,
              orderId,
              confirmationToken: confirmation.token,
              expiresAt: confirmation.expiresAt,
            },
          };
        }

        const confirmation = await withCartMutation(async () => {
          const current = await client.cart.getCart();
          if (current.id !== orderId) {
            throw new Error(
              `Order ID ${orderId} does not match the current cart ${current.id}.`,
            );
          }
          consumeConfirmation(confirmationToken, {
            operation: "place_order",
            targetId: orderId,
            state: current.state_token,
          });
          try {
            return await client.cart.confirmOrder(orderId);
          } catch (error) {
            try {
              const status = await client.cart.getOrderStatus(orderId);
              if (status.checkout_status === "FINISHED") {
                return { order_id: orderId, delivery_slot: undefined };
              }
            } catch {
              // Preserve the original checkout failure when reconciliation fails.
            }
            throw error;
          }
        });

        let text = `Order confirmed!\n`;
        text += `Order ID: ${confirmation.order_id}\n`;

        if (confirmation.delivery_slot?.window_start) {
          const slot = confirmation.delivery_slot;
          const date = new Date(slot.window_start);
          if (!isNaN(date.getTime())) {
            text += `Delivery: ${date.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" })} ${date.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}\n`;
          } else {
            text += "Delivery: invalid date\n";
          }
        }

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            status: "confirmed" as const,
            orderId: confirmation.order_id,
          },
        };
      } catch (err) {
        logError("place_order", err);
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [
            { type: "text", text: `Failed to place or preview order: ${message}` },
          ],
          isError: true,
        };
      }
    },
  );
}
