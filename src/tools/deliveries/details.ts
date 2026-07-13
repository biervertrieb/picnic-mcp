import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../../context.js";
import type { DeliveryDetail } from "../client.js";
import { getArticleQuantity } from "../cart-state.js";
import { readOnlyAnnotations } from "../annotations.js";
import { externalIdSchema } from "../schemas.js";
import { formatDate, formatPrice, formatTime, toolError } from "../utility.js";

export function registerGetDeliveryDetails(server: McpServer, context: AppContext) {
  server.registerTool(
    "get_delivery_details",
    {
      title: "Get Delivery Details",
      description:
        "Get full details of a specific delivery including all order items, prices, deposits, and payment info.",
      annotations: readOnlyAnnotations,
      inputSchema: z.object({
        deliveryId: externalIdSchema.describe("Delivery ID from get_deliveries"),
      }),
      outputSchema: z.object({
        deliveryId: z.string(),
        status: z.string(),
        estimatedWindow: z
          .object({ start: z.string(), end: z.string() })
          .nullable(),
        orders: z.array(
          z.object({ id: z.string(), totalPrice: z.number(), itemCount: z.number() }),
        ),
      }),
    },
    async ({ deliveryId }) => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();
        const detail: DeliveryDetail =
          await client.delivery.getDelivery(deliveryId);
        let text = `Delivery ${deliveryId}\n`;
        text += `Status: ${detail.status}\n`;

        // Use slot.window_start/end for CURRENT deliveries, delivery_time for COMPLETED
        const dt = detail.delivery_time;
        if (dt?.start && dt?.end) {
          const start = new Date(dt.start);
          const end = new Date(dt.end);
          if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
            text += `Date: ${formatDate(start, { weekday: "long", day: "numeric", month: "long" })} ${formatTime(start)}-${formatTime(end)}\n\n`;
          } else {
            text += `\nDate unavailable (invalid date format).\n\n`;
          }
        } else if (detail.slot?.window_start && detail.slot?.window_end) {
          const start = new Date(detail.slot.window_start);
          const end = new Date(detail.slot.window_end);
          if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
            text += `Slot: ${formatDate(start, { weekday: "long", day: "numeric", month: "long" })} ${formatTime(start)}-${formatTime(end)}\n\n`;
          } else {
            text += `\nSlot date unavailable (invalid date format).\n\n`;
          }
        } else {
          text += `\nDate unavailable.\n\n`;
        }

        if (detail.eta2?.start && detail.eta2?.end) {
          const estimatedStart = new Date(detail.eta2.start);
          const estimatedEnd = new Date(detail.eta2.end);
          if (
            !Number.isNaN(estimatedStart.getTime()) &&
            !Number.isNaN(estimatedEnd.getTime())
          ) {
            text += `Updated estimate: ${formatTime(estimatedStart)}-${formatTime(estimatedEnd)}\n\n`;
          }
        }

        for (const order of detail.orders) {
          text += `Order ${order.id}\n`;
          text += `  Total: ${formatPrice(order.total_price)}\n`;
          if (
            order.checkout_total_price !== undefined &&
            order.checkout_total_price !== order.total_price
          ) {
            text += `  Checkout total: ${formatPrice(order.checkout_total_price)}\n`;
          }
          if (order.total_savings > 0) {
            text += `  Savings: ${formatPrice(order.total_savings)}\n`;
          }
          if (order.deposit_breakdown && order.deposit_breakdown.length > 0) {
            const depositTotal = order.deposit_breakdown.reduce(
              (sum, d) => sum + d.value * d.count,
              0,
            );
            text += `  Deposits: ${formatPrice(depositTotal)}\n`;
          }

          let totalItemCount = 0;
          for (const line of order.items) {
            for (const article of line.items) {
              const name = article.name || "Unknown";
              const qty = article.unit_quantity
                ? ` ${article.unit_quantity}`
                : "";
              const count = getArticleQuantity(article);
              totalItemCount += count;
              text += `  - ${name} x${count}${qty}\n`;
            }
            text += `    Line total: ${formatPrice(line.display_price)}\n`;
          }

          text += `  (${totalItemCount} items)\n`;

          if (order.transaction_info) {
            text += `  Payment: ${order.transaction_info.payment_type} (${order.transaction_info.redacted_iban})\n`;
          }
          text += `\n`;
        }

        if (
          detail.returned_containers &&
          detail.returned_containers.length > 0
        ) {
          text += `Returned containers:\n`;
          for (const rc of detail.returned_containers) {
            text += `  - ${rc.localized_name}: ${rc.quantity}x\n`;
          }
        }

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            deliveryId,
            status: detail.status,
            estimatedWindow:
              detail.eta2?.start && detail.eta2?.end
                ? { start: detail.eta2.start, end: detail.eta2.end }
                : null,
            orders: detail.orders.map((order) => ({
              id: order.id,
              totalPrice: order.total_price,
              itemCount: order.items.reduce(
                (total, line) =>
                  total +
                  line.items.reduce(
                    (sum, article) => sum + getArticleQuantity(article),
                    0,
                  ),
                0,
              ),
            })),
          },
        };
      } catch (err) {
        return toolError(
          "get_delivery_details",
          "Failed to get delivery details",
          err,
        );
      }
    },
  );
}
