import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../context.js";
import { ActionError } from "../errors.js";
import { CONFIRMATION_TTL_MINUTES } from "../constants.js";
import {
  formatDate,
  formatPrice,
  formatTime,
  toolError,
} from "./utility.js";
import { destructiveAnnotations } from "./annotations.js";
import { externalIdSchema } from "./schemas.js";

export function registerPlaceOrder(server: McpServer, context: AppContext) {
  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Place the current order. First call returns a state-bound confirmation token; repeat with that token to execute.",
      annotations: destructiveAnnotations,
      inputSchema: z.object({
        orderId: externalIdSchema.describe("Order ID to confirm"),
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
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();

        if (!confirmationToken) {
          const cart = await context.mutations.withCart(() =>
            client.cart.getCart(),
          );
          if (cart.id !== orderId) {
            throw new ActionError(
              `Order ID ${orderId} does not match the current cart ${cart.id}.`,
            );
          }
          if (!cart.state_token) {
            throw new ActionError("Picnic did not return a cart state token.");
          }
          const selectedSlot = cart.delivery_slots.find(
            (slot) => slot.slot_id === cart.selected_slot?.slot_id,
          );
          if (cart.total_count === 0) {
            throw new ActionError("Cannot place an empty cart.");
          }
          if (!selectedSlot) {
            throw new ActionError("Select a delivery slot before placing the order.");
          }
          if (!selectedSlot.is_available && !selectedSlot.reserved) {
            throw new ActionError("The selected delivery slot is not available.");
          }
          const minimum = await client.cart.getMinimumOrderValue();
          if (minimum.slot_id !== selectedSlot.slot_id) {
            throw new ActionError("The minimum order value belongs to another slot.");
          }
          const total = cart.checkout_total_price ?? cart.total_price;
          if (total < minimum.minimum_order_value) {
            throw new ActionError(
              `Cart total is ${formatPrice(minimum.minimum_order_value - total)} below the minimum order value.`,
            );
          }
          let text = `Place order ${orderId}?\n`;
          text += `Items: ${cart.total_count}\n`;
          text += `Total: ${formatPrice(total)}\n`;

          if (selectedSlot?.window_start && selectedSlot.window_end) {
            const start = new Date(selectedSlot.window_start);
            const end = new Date(selectedSlot.window_end);
            if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
              text += `Delivery: ${formatDate(start, { weekday: "long", day: "numeric", month: "long" })} ${formatTime(start)}-${formatTime(end)}\n`;
            }
          }

          const confirmation = context.confirmations.create({
            operation: "place_order",
            targetId: orderId,
            state: cart.state_token,
          });
          text += `Confirmation token: ${confirmation.token}\n`;
          text +=
            `Call place_order again with the same orderId and confirmationToken within ${CONFIRMATION_TTL_MINUTES} minutes.`;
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

        const confirmation = await context.mutations.withCart(async () => {
          const current = await client.cart.getCart();
          if (current.id !== orderId) {
            throw new ActionError(
              `Order ID ${orderId} does not match the current cart ${current.id}.`,
            );
          }
          context.confirmations.consume(confirmationToken, {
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
          if (!Number.isNaN(date.getTime())) {
            text += `Delivery: ${formatDate(date, { weekday: "long", day: "numeric", month: "long" })} ${formatTime(date)}\n`;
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
        return toolError(
          "place_order",
          "Failed to place or preview order",
          err,
        );
      }
    },
  );
}
