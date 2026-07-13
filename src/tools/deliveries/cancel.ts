import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../../context.js";
import { ActionError } from "../../errors.js";
import { CONFIRMATION_TTL_MINUTES } from "../../constants.js";
import type { DeliveryDetail } from "../client.js";
import { getArticleQuantity } from "../cart-state.js";
import { destructiveAnnotations } from "../annotations.js";
import { externalIdSchema } from "../schemas.js";
import { formatDate, formatPrice, formatTime, toolError } from "../utility.js";

function getDeliveryState(detail: DeliveryDetail): string {
  return JSON.stringify({
    status: detail.status,
    deliveryTime: detail.delivery_time
      ? {
          start: detail.delivery_time.start,
          end: detail.delivery_time.end,
        }
      : null,
    slot: detail.slot
      ? {
          slotId: detail.slot.slot_id,
          windowStart: detail.slot.window_start,
          windowEnd: detail.slot.window_end,
          cutOffTime: detail.slot.cut_off_time,
        }
      : null,
    orders: detail.orders
      .map((order) => ({
        id: order.id,
        status: order.status,
        cancellable: order.cancellable,
        cancellationTime: order.cancellation_time,
        totalPrice: order.total_price,
        checkoutTotalPrice: order.checkout_total_price,
        totalSavings: order.total_savings,
        depositBreakdown: order.deposit_breakdown,
        items: order.items
          .flatMap((line) =>
            line.items.map((article) => ({
              id: article.id,
              quantity: getArticleQuantity(article),
              unitPrice: article.price,
              linePrice: line.display_price,
            })),
          )
          .sort((a, b) => a.id.localeCompare(b.id)),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  });
}

function assertCancellationEligible(detail: DeliveryDetail): void {
  if (detail.status !== "CURRENT") {
    throw new ActionError(`Delivery cannot be cancelled with status ${detail.status}.`);
  }
  const activeOrders = detail.orders.filter(
    (order) => order.status !== "CANCELLED" && !order.cancellation_time,
  );
  if (activeOrders.length === 0) {
    throw new ActionError("Delivery has no active orders to cancel.");
  }
  const blocked = activeOrders.filter((order) => !order.cancellable);
  if (blocked.length > 0) {
    throw new ActionError(
      `Orders are not cancellable: ${blocked.map((order) => order.id).join(", ")}.`,
    );
  }
  const cutoff = new Date(detail.slot?.cut_off_time);
  if (Number.isNaN(cutoff.getTime()) || cutoff <= new Date()) {
    throw new ActionError("The cancellation deadline is unavailable or has passed.");
  }
}

export function registerCancelDelivery(server: McpServer, context: AppContext) {
  server.registerTool(
    "cancel_delivery",
    {
      title: "Cancel Delivery",
      description:
        "Cancel a placed order's delivery. First call returns a state-bound confirmation token; repeat with that token to execute.",
      annotations: destructiveAnnotations,
      inputSchema: z.object({
        deliveryId: externalIdSchema.describe("Delivery ID to cancel"),
        confirmationToken: z
          .string()
          .uuid()
          .optional()
          .describe("Token returned by the preview call"),
      }),
      outputSchema: z.object({
        status: z.enum(["preview", "cancelled"]),
        deliveryId: z.string(),
        confirmationToken: z.string().optional(),
        expiresAt: z.string().optional(),
      }),
    },
    async ({ deliveryId, confirmationToken }) => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();

        if (!confirmationToken) {
          const detail: DeliveryDetail = await context.mutations.withDelivery(
            () => client.delivery.getDelivery(deliveryId),
          );
          assertCancellationEligible(detail);

          let text = `Cancel delivery ${deliveryId}?\n`;
          text += `Status: ${detail.status}\n`;
          const dt = detail.delivery_time;
          if (dt?.start) {
            const start = new Date(dt.start);
            if (!Number.isNaN(start.getTime())) {
              text += `Date: ${formatDate(start, { weekday: "long", day: "numeric", month: "long" })} ${formatTime(start)}`;
              if (dt.end) {
                const end = new Date(dt.end);
                if (!Number.isNaN(end.getTime())) {
                  text += `-${formatTime(end)}`;
                }
              }
              text += "\n";
            } else {
              text += `Date unavailable (invalid date format)\n`;
            }
          } else if (detail.slot?.window_start) {
            const start = new Date(detail.slot.window_start);
            if (!Number.isNaN(start.getTime())) {
              text += `Slot: ${formatDate(start, { weekday: "long", day: "numeric", month: "long" })} ${formatTime(start)}`;
              if (detail.slot?.window_end) {
                const end = new Date(detail.slot.window_end);
                if (!Number.isNaN(end.getTime())) {
                  text += `-${formatTime(end)}`;
                }
              }
              text += "\n";
            } else {
              text += `Slot date unavailable (invalid date format)\n`;
            }
          }

          for (const order of detail.orders) {
            let totalItems = 0;
            for (const line of order.items) {
              for (const article of line.items) {
                totalItems += getArticleQuantity(article);
              }
            }
            text += `Order ${order.id}: ${formatPrice(order.total_price)} (${totalItems} items)\n`;
          }

          const confirmation = context.confirmations.create({
            operation: "cancel_delivery",
            targetId: deliveryId,
            state: getDeliveryState(detail),
          });
          text += `\nConfirmation token: ${confirmation.token}\n`;
          text +=
            `Call cancel_delivery again with the same deliveryId and confirmationToken within ${CONFIRMATION_TTL_MINUTES} minutes.`;
          return {
            content: [{ type: "text", text }],
            structuredContent: {
              status: "preview" as const,
              deliveryId,
              confirmationToken: confirmation.token,
              expiresAt: confirmation.expiresAt,
            },
          };
        }

        await context.mutations.withDelivery(async () => {
          const current = await client.delivery.getDelivery(deliveryId);
          assertCancellationEligible(current);
          context.confirmations.consume(confirmationToken, {
            operation: "cancel_delivery",
            targetId: deliveryId,
            state: getDeliveryState(current),
          });
          try {
            await client.delivery.cancelDelivery(deliveryId);
          } catch (error) {
            try {
              const reconciled = await client.delivery.getDelivery(deliveryId);
              const cancelled =
                reconciled.status === "CANCELLED" ||
                reconciled.orders.every(
                  (order) =>
                    order.status === "CANCELLED" ||
                    Boolean(order.cancellation_time),
                );
              if (cancelled) return;
            } catch {
              // Preserve the original cancellation failure when reconciliation fails.
            }
            throw error;
          }
        });

        return {
          content: [
            {
              type: "text",
              text: `Delivery ${deliveryId} has been cancelled.`,
            },
          ],
          structuredContent: {
            status: "cancelled" as const,
            deliveryId,
          },
        };
      } catch (err) {
        return toolError(
          "cancel_delivery",
          "Failed to cancel delivery",
          err,
        );
      }
    },
  );
}
