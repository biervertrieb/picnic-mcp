import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../../context.js";
import { readOnlyAnnotations } from "../annotations.js";
import { formatDate, formatPrice, formatTime, toolError } from "../utility.js";

export function registerGetCurrentOrderStatus(
  server: McpServer,
  context: AppContext,
) {
  server.registerTool(
    "get_current_order_status",
    {
      title: "Get Current Order Status",
      description:
        "Get the status of all current placed orders, grouped by delivery.",
      annotations: readOnlyAnnotations,
      inputSchema: z.object({}),
      outputSchema: z.object({
        totalDeliveries: z.number().int(),
        totalOrders: z.number().int(),
        deliveries: z.array(
          z.object({
            deliveryId: z.string(),
            status: z.string(),
            windowStart: z.string().nullable(),
            windowEnd: z.string().nullable(),
            estimatedWindowStart: z.string().nullable(),
            estimatedWindowEnd: z.string().nullable(),
            orders: z.array(
              z.object({
                orderId: z.string(),
                status: z.string(),
                totalPrice: z.number(),
                cancellationTime: z.string().nullable(),
              }),
            ),
          }),
        ),
      }),
    },
    async () => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();
        const deliveries = await client.delivery.getDeliveries(["CURRENT"]);

        if (deliveries.length === 0) {
          return {
            content: [{ type: "text", text: "No current placed orders." }],
            structuredContent: {
              totalDeliveries: 0,
              totalOrders: 0,
              deliveries: [],
            },
          };
        }

        let text = "Current placed orders:\n\n";
        for (const delivery of deliveries) {
          text += `Delivery ${delivery.delivery_id}: ${delivery.status}\n`;
          const startValue = delivery.slot?.window_start;
          const endValue = delivery.slot?.window_end;
          if (startValue && endValue) {
            const start = new Date(startValue);
            const end = new Date(endValue);
            if (
              !Number.isNaN(start.getTime()) &&
              !Number.isNaN(end.getTime())
            ) {
              text += `  Window: ${formatDate(start, { weekday: "short", day: "numeric", month: "short" })} ${formatTime(start)}-${formatTime(end)}\n`;
            }
          }
          const estimatedStart = delivery.eta2?.start
            ? new Date(delivery.eta2.start)
            : null;
          const estimatedEnd = delivery.eta2?.end
            ? new Date(delivery.eta2.end)
            : null;
          if (
            estimatedStart &&
            estimatedEnd &&
            !Number.isNaN(estimatedStart.getTime()) &&
            !Number.isNaN(estimatedEnd.getTime())
          ) {
            text += `  Updated estimate: ${formatTime(estimatedStart)}-${formatTime(estimatedEnd)}\n`;
          }
          for (const order of delivery.orders) {
            text += `  Order ${order.id}: ${order.status}, ${formatPrice(order.total_price)}\n`;
          }
          text += "\n";
        }

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            totalDeliveries: deliveries.length,
            totalOrders: deliveries.reduce(
              (total, delivery) => total + delivery.orders.length,
              0,
            ),
            deliveries: deliveries.map((delivery) => ({
              deliveryId: delivery.delivery_id,
              status: delivery.status,
              windowStart: delivery.slot?.window_start ?? null,
              windowEnd: delivery.slot?.window_end ?? null,
              estimatedWindowStart: delivery.eta2?.start ?? null,
              estimatedWindowEnd: delivery.eta2?.end ?? null,
              orders: delivery.orders.map((order) => ({
                orderId: order.id,
                status: order.status,
                totalPrice: order.total_price,
                cancellationTime: order.cancellation_time ?? null,
              })),
            })),
          },
        };
      } catch (error) {
        return toolError(
          "get_current_order_status",
          "Failed to get current order status",
          error,
        );
      }
    },
  );
}
