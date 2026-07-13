import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../../context.js";
import type { Delivery } from "../client.js";
import { readOnlyAnnotations } from "../annotations.js";
import { formatDate, formatPrice, formatTime, toolError } from "../utility.js";

export function registerGetDeliveries(server: McpServer, context: AppContext) {
  server.registerTool(
    "get_deliveries",
    {
      title: "Get Deliveries",
      description:
        "List recent deliveries sorted by date (most recent first). Active/current deliveries appear at the top.",
      annotations: readOnlyAnnotations,
      inputSchema: z.object({
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .default(5)
          .describe(
            "Number of recent deliveries to return (default: 5, max: 50)",
          ),
        status: z
          .enum(["CURRENT", "COMPLETED", "CANCELLED"])
          .array()
          .optional()
          .describe(
            "Filter by delivery statuses. Leave empty for all statuses.",
          ),
      }),
      outputSchema: z.object({
        total: z.number().int(),
        deliveries: z.array(
          z.object({
            deliveryId: z.string(),
            status: z.string(),
            totalPrice: z.number(),
          }),
        ),
      }),
    },
    async ({ limit, status }) => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();
        const deliveries: Delivery[] =
          await client.delivery.getDeliveries(status);

        if (deliveries.length === 0) {
          return {
            content: [{ type: "text", text: "No deliveries found." }],
            structuredContent: { total: 0, deliveries: [] },
          };
        }

        // Sort by date descending: CURRENT first, then by slot window_start or delivery_time
        const sorted = [...deliveries].sort((a, b) => {
          if (a.status === "CURRENT" && b.status !== "CURRENT") return -1;
          if (b.status === "CURRENT" && a.status !== "CURRENT") return 1;

          const getTimestamp = (d: Delivery): number | null => {
            const raw =
              d.delivery_time?.start ?? d.slot?.window_start ?? d.eta2?.end;
            if (!raw) return null;
            const timestamp = new Date(raw).getTime();
            return Number.isNaN(timestamp) ? null : timestamp;
          };

          const tsA = getTimestamp(a);
          const tsB = getTimestamp(b);
          if (tsA === null && tsB === null) return 0;
          if (tsA === null) return 1;
          if (tsB === null) return -1;
          return tsB - tsA;
        });

        const shown = sorted.slice(0, limit);
        let text = `Recent deliveries (${shown.length}${deliveries.length > limit ? `, ${deliveries.length - limit} more available` : ""}):\n\n`;

        for (const d of shown) {
          // Use delivery_time if available (COMPLETED), otherwise slot window.
          const dt = d.delivery_time;
          let start: Date | null = null;
          let end: Date | null = null;

          if (dt?.start && dt?.end) {
            start = new Date(dt.start);
            end = new Date(dt.end);
            if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
              start = null;
              end = null;
            }
          } else if (d.slot?.window_start && d.slot?.window_end) {
            start = new Date(d.slot.window_start);
            end = new Date(d.slot.window_end);
            if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
              start = null;
              end = null;
            }
          }

          if (start && end) {
            const dateStr = formatDate(start, {
              weekday: "short",
              day: "numeric",
              month: "short",
            });
            const timeStart = formatTime(start);
            const timeEnd = formatTime(end);
            text += `${dateStr} ${timeStart}–${timeEnd}\n`;
          } else {
            text += "Date unavailable\n";
          }
          text += `  Status: ${d.status}\n`;
          const totalOrderPrice = d.orders.reduce(
            (sum, o) => sum + o.total_price,
            0,
          );
          text += `  Orders: ${d.orders.length}, Total: ${formatPrice(totalOrderPrice)}\n`;
          text += `  ID: ${d.delivery_id}\n\n`;
        }

        if (deliveries.length > limit) {
          text += `Tip: pass a higher limit or filter by status to see more.`;
        }

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            total: shown.length,
            deliveries: shown.map((delivery) => ({
              deliveryId: delivery.delivery_id,
              status: delivery.status,
              totalPrice: delivery.orders.reduce(
                (sum, order) => sum + order.total_price,
                0,
              ),
            })),
          },
        };
      } catch (err) {
        return toolError("get_deliveries", "Failed to get deliveries", err);
      }
    },
  );
}
