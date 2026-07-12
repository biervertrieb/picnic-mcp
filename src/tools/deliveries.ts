import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getPicnicClient } from "./client.js";

export function registerGetDeliveries(server: McpServer) {
  server.registerTool(
    "get_deliveries",
    {
      title: "Get Deliveries",
      description: "List recent deliveries sorted by date (most recent first). Active/current deliveries appear at the top.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(50).optional().default(5).describe("Number of recent deliveries to return (default: 5, max: 50)"),
        status: z.enum(["CURRENT", "COMPLETED", "CANCELLED"]).array().optional().describe("Filter by delivery statuses. Leave empty for all statuses."),
      }),
    },
    async ({ limit, status }) => {
      try {
        const client = getPicnicClient();
        const deliveries = await client.delivery.getDeliveries(status);

        if (deliveries.length === 0) {
          return { content: [{ type: "text", text: "No deliveries found." }] };
        }

        // Sort by date descending: CURRENT first, then by slot window_start or delivery_time
        const sorted = [...deliveries].sort((a, b) => {
          if (a.status === 'CURRENT' && b.status !== 'CURRENT') return -1;
          if (b.status === 'CURRENT' && a.status !== 'CURRENT') return 1;

          const getTimestamp = (d: any): number => {
            if (d.slot?.window_start) return new Date(d.slot.window_start).getTime();
            if (d.delivery_time?.start) return new Date(d.delivery_time.start).getTime();
            if (d.eta2?.end) return new Date(d.eta2.end).getTime();
            return 0;
          };

          return getTimestamp(b) - getTimestamp(a);
        });

        const shown = sorted.slice(0, limit);
        let text = `Recent deliveries (${shown.length}${deliveries.length > limit ? `, ${deliveries.length - limit} more available` : ""}):\n\n`;

        for (const d of shown) {
          // Use delivery_time if available (COMPLETED), otherwise slot window
          const dt = d.delivery_time;
          let start: Date, end: Date;

          if (dt?.start && dt?.end) {
            start = new Date(dt.start);
            end = new Date(dt.end);
          } else if (d.slot?.window_start && d.slot?.window_end) {
            start = new Date(d.slot.window_start);
            end = new Date(d.slot.window_end);
          } else {
            continue;
          }

          const dateStr = start.toLocaleDateString("nl-NL", { weekday: "short", day: "numeric", month: "short" });
          const timeStart = start.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
          const timeEnd = end.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });

          text += `${dateStr} ${timeStart}–${timeEnd}\n`;
          text += `  Status: ${d.status}\n`;
          text += `  Orders: ${d.orders.length}, Total: ${formatPrice(d.orders.reduce((sum: number, o: any) => sum + o.total_price, 0))}\n`;
          text += `  ID: ${d.delivery_id}\n\n`;
        }

        if (deliveries.length > limit) {
          text += `Tip: pass a higher limit or filter by status to see more.`;
        }

        return { content: [{ type: "text", text }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Failed to get deliveries: ${message}` }],
          isError: true,
        };
      }
    },
  );
}

export function registerGetDeliveryDetails(server: McpServer) {
  server.registerTool(
    "get_delivery_details",
    {
      title: "Get Delivery Details",
      description: "Get full details of a specific delivery including all order items, prices, deposits, and payment info.",
      inputSchema: z.object({
        deliveryId: z.string().describe("Delivery ID from get_deliveries"),
      }),
    },
    async ({ deliveryId }) => {
      try {
        const client = getPicnicClient();
        const detail = await client.delivery.getDelivery(deliveryId);

        let text = `Delivery ${deliveryId}\n`;
        text += `Status: ${detail.status}\n`;

        // Use slot.window_start/end for CURRENT deliveries, delivery_time for COMPLETED
        const dt = detail.delivery_time;
        if (dt?.start && dt?.end) {
          const start = new Date(dt.start);
          const end = new Date(dt.end);
          text += `Date: ${start.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" })} ${start.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}–${end.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}\n\n`;
        } else if (detail.slot?.window_start && detail.slot?.window_end) {
          const start = new Date(detail.slot.window_start);
          const end = new Date(detail.slot.window_end);
          text += `Slot: ${start.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" })} ${start.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}–${end.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}\n\n`;
        } else {
          text += `\nDate unavailable.\n\n`;
        }

        for (const order of detail.orders) {
          text += `Order ${order.id}\n`;
          text += `  Total: ${formatPrice(order.total_price)}\n`;
          if (order.checkout_total_price !== order.total_price) {
            text += `  Checkout total: ${formatPrice(order.checkout_total_price)}\n`;
          }
          if (order.total_savings > 0) {
            text += `  Savings: ${formatPrice(order.total_savings)}\n`;
          }
          if (order.deposit_breakdown && order.deposit_breakdown.length > 0) {
            const depositTotal = order.deposit_breakdown.reduce((sum: number, d: any) => sum + d.value * d.count, 0);
            text += `  Deposits: ${formatPrice(depositTotal)}\n`;
          }

          let totalItemCount = 0;
          for (const line of order.items) {
            const article = line.items[0];
            if (!article) continue;
            const name = article.name || "Unknown";
            const qty = article.unit_quantity ? ` ${article.unit_quantity}` : "";

            // Get quantity from decorators (QUANTITY decorator)
            let count = 1;
            const qtyDecorator = article.decorators?.find((d: any) => d.type === 'QUANTITY');
            if (qtyDecorator) {
              count = qtyDecorator.quantity;
            }
            totalItemCount += count;

            text += `  - ${name} x${count}${qty} — ${formatPrice(line.display_price)}\n`;
          }

          text += `  (${totalItemCount} items)\n`;

          if (order.transaction_info) {
            text += `  Payment: ${order.transaction_info.payment_type} (${order.transaction_info.redacted_iban})\n`;
          }
          text += `\n`;
        }

        if (detail.returned_containers && detail.returned_containers.length > 0) {
          text += `Returned containers:\n`;
          for (const rc of detail.returned_containers) {
            text += `  - ${rc.localized_name}: ${rc.quantity}x\n`;
          }
        }

        return { content: [{ type: "text", text }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Failed to get delivery details: ${message}` }],
          isError: true,
        };
      }
    },
  );
}

export function registerCancelDelivery(server: McpServer) {
  server.registerTool(
    "cancel_delivery",
    {
      title: "Cancel Delivery",
      description: "Cancel a placed order's delivery. Two-phase: first call shows summary and asks for confirmation, second call with confirm=true executes.",
      inputSchema: z.object({
        deliveryId: z.string().describe("Delivery ID to cancel"),
        confirm: z.boolean().optional().default(false).describe("Set to true to confirm cancellation (first call omits this)"),
      }),
    },
    async ({ deliveryId, confirm }) => {
      if (!confirm) {
        try {
          const client = getPicnicClient();
          const detail = await client.delivery.getDelivery(deliveryId);

          // Check if cancellation is possible
          const cutoffTime = detail.slot?.cut_off_time ? new Date(detail.slot.cut_off_time) : null;
          const now = new Date();
          const pastCutoff = cutoffTime && now > cutoffTime;

          let text = `Cancel delivery ${deliveryId}?\n`;
          text += `Status: ${detail.status}\n`;
          const dt = detail.delivery_time;
          if (dt?.start) {
            const start = new Date(dt.start);
            text += `Date: ${start.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" })} ${start.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}`;
            if (dt.end) {
              const end = new Date(dt.end);
              text += `–${end.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}`;
            }
            text += "\n";
          } else if (detail.slot?.window_start) {
            const start = new Date(detail.slot.window_start);
            text += `Slot: ${start.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" })} ${start.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}`;
            if (detail.slot?.window_end) {
              const end = new Date(detail.slot.window_end);
              text += `–${end.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}`;
            }
            text += "\n";
          }

          for (const order of detail.orders) {
            let totalItems = 0;
            for (const line of order.items) {
              const article = line.items[0];
              if (!article) continue;
              let count = 1;
              const qtyDecorator = article.decorators?.find((d: any) => d.type === 'QUANTITY');
              if (qtyDecorator) {
                count = qtyDecorator.quantity;
              }
              totalItems += count;
            }
            text += `Order ${order.id}: ${formatPrice(order.total_price)} (${totalItems} items)\n`;
          }

          if (pastCutoff) {
            text += `\n⚠️  Past the cancellation deadline. This delivery may already be out for delivery.\n`;
          }

          text += `\nReply 'confirm' to cancel this delivery.`;
          return { content: [{ type: "text", text }] };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return {
            content: [{ type: "text", text: `Failed to get delivery details for cancellation: ${message}` }],
            isError: true,
          };
        }
      }

      // confirm === true — execute the cancellation
      try {
        const client = getPicnicClient();
        await client.delivery.cancelDelivery(deliveryId);

        return {
          content: [{ type: "text", text: `Delivery ${deliveryId} has been cancelled.` }],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Failed to cancel delivery: ${message}` }],
          isError: true,
        };
      }
    },
  );
}

export function registerTrackDelivery(server: McpServer) {
  server.registerTool(
    "track_delivery",
    {
      title: "Track Delivery",
      description: "Get live tracking info for a delivery: driver name, ETA, and whether the driver is en route.",
      inputSchema: z.object({
        deliveryId: z.string().describe("Delivery ID to track"),
      }),
    },
    async ({ deliveryId }) => {
      try {
        const client = getPicnicClient();

        // Fetch position and scenario in parallel
        const [position, scenario] = await Promise.allSettled([
          client.delivery.getDeliveryPosition(deliveryId),
          client.delivery.getDeliveryScenario(deliveryId),
        ]);

        let text = `Tracking delivery ${deliveryId}\n\n`;

        // ETA from position
        if (position.status === "fulfilled" && position.value) {
          const eta = new Date(position.value.eta);
          const windowStart = new Date(position.value.eta_window.start);
          const windowEnd = new Date(position.value.eta_window.end);
          text += `ETA: ${eta.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}\n`;
          text += `Window: ${windowStart.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}–${windowEnd.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}\n`;
          text += `En route: ${position.value.scenario_in_progress ? "Yes" : "No"}\n`;
        } else if (position.status === "rejected") {
          text += `Position data unavailable.\n`;
        }

        // Driver from scenario
        if (scenario.status === "fulfilled" && scenario.value?.driver) {
          text += `\nDriver: ${scenario.value.driver.name}\n`;
        } else {
          text += `\nDriver info not available yet.\n`;
        }

        return { content: [{ type: "text", text }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Failed to track delivery: ${message}` }],
          isError: true,
        };
      }
    },
  );
}

function formatPrice(cents: number): string {
  return `\u20AC${(cents / 100).toFixed(2)}`;
}
