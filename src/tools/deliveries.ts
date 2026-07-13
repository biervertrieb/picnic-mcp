import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getPicnicClient, validateAuth } from "./client.js";
import {
  consumeConfirmation,
  createConfirmation,
} from "./confirmations.js";
import {
  formatDate,
  formatPrice,
  formatTime,
  logError,
  publicErrorMessage,
} from "./utility.js";

// Re-import SDK types for local annotations. These match the real API response shapes.
import type {
  Delivery,
  DeliveryDetail,
} from "picnic-api/lib/domains/delivery/types.js";
import { getArticleQuantity } from "./cart-state.js";
import { withDeliveryMutation } from "./mutation-coordinator.js";
import { destructiveAnnotations, readOnlyAnnotations } from "./annotations.js";
import { externalIdSchema } from "./schemas.js";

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
    throw new Error(`Delivery cannot be cancelled with status ${detail.status}.`);
  }
  const activeOrders = detail.orders.filter(
    (order) => order.status !== "CANCELLED" && !order.cancellation_time,
  );
  if (activeOrders.length === 0) {
    throw new Error("Delivery has no active orders to cancel.");
  }
  const blocked = activeOrders.filter((order) => !order.cancellable);
  if (blocked.length > 0) {
    throw new Error(
      `Orders are not cancellable: ${blocked.map((order) => order.id).join(", ")}.`,
    );
  }
  const cutoff = new Date(detail.slot?.cut_off_time);
  if (isNaN(cutoff.getTime()) || cutoff <= new Date()) {
    throw new Error("The cancellation deadline is unavailable or has passed.");
  }
}

export function registerGetDeliveries(server: McpServer) {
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
        await validateAuth();
        const client = getPicnicClient();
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
            if (isNaN(start.getTime()) || isNaN(end.getTime())) {
              start = null;
              end = null;
            }
          } else if (d.slot?.window_start && d.slot?.window_end) {
            start = new Date(d.slot.window_start);
            end = new Date(d.slot.window_end);
            if (isNaN(start.getTime()) || isNaN(end.getTime())) {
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
        logError("get_deliveries", err);
        const message = publicErrorMessage(err);
        return {
          content: [
            { type: "text", text: `Failed to get deliveries: ${message}` },
          ],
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
      description:
        "Get full details of a specific delivery including all order items, prices, deposits, and payment info.",
      annotations: readOnlyAnnotations,
      inputSchema: z.object({
        deliveryId: externalIdSchema.describe("Delivery ID from get_deliveries"),
      }),
      outputSchema: z.object({
        deliveryId: z.string(),
        status: z.string(),
        orders: z.array(
          z.object({ id: z.string(), totalPrice: z.number(), itemCount: z.number() }),
        ),
      }),
    },
    async ({ deliveryId }) => {
      try {
        await validateAuth();
        const client = getPicnicClient();
        const detail: DeliveryDetail =
          await client.delivery.getDelivery(deliveryId);
        let text = `Delivery ${deliveryId}\n`;
        text += `Status: ${detail.status}\n`;

        // Use slot.window_start/end for CURRENT deliveries, delivery_time for COMPLETED
        const dt = detail.delivery_time;
        if (dt?.start && dt?.end) {
          const start = new Date(dt.start);
          const end = new Date(dt.end);
          if (!isNaN(start.getTime()) && !isNaN(end.getTime())) {
            text += `Date: ${formatDate(start, { weekday: "long", day: "numeric", month: "long" })} ${formatTime(start)}-${formatTime(end)}\n\n`;
          } else {
            text += `\nDate unavailable (invalid date format).\n\n`;
          }
        } else if (detail.slot?.window_start && detail.slot?.window_end) {
          const start = new Date(detail.slot.window_start);
          const end = new Date(detail.slot.window_end);
          if (!isNaN(start.getTime()) && !isNaN(end.getTime())) {
            text += `Slot: ${formatDate(start, { weekday: "long", day: "numeric", month: "long" })} ${formatTime(start)}-${formatTime(end)}\n\n`;
          } else {
            text += `\nSlot date unavailable (invalid date format).\n\n`;
          }
        } else {
          text += `\nDate unavailable.\n\n`;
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
        logError("get_delivery_details", err);
        const message = publicErrorMessage(err);
        return {
          content: [
            {
              type: "text",
              text: `Failed to get delivery details: ${message}`,
            },
          ],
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
        await validateAuth();
        const client = getPicnicClient();

        if (!confirmationToken) {
          const detail: DeliveryDetail =
            await client.delivery.getDelivery(deliveryId);
          assertCancellationEligible(detail);

          let text = `Cancel delivery ${deliveryId}?\n`;
          text += `Status: ${detail.status}\n`;
          const dt = detail.delivery_time;
          if (dt?.start) {
            const start = new Date(dt.start);
            if (!isNaN(start.getTime())) {
              text += `Date: ${formatDate(start, { weekday: "long", day: "numeric", month: "long" })} ${formatTime(start)}`;
              if (dt.end) {
                const end = new Date(dt.end);
                if (!isNaN(end.getTime())) {
                  text += `-${formatTime(end)}`;
                }
              }
              text += "\n";
            } else {
              text += `Date unavailable (invalid date format)\n`;
            }
          } else if (detail.slot?.window_start) {
            const start = new Date(detail.slot.window_start);
            if (!isNaN(start.getTime())) {
              text += `Slot: ${formatDate(start, { weekday: "long", day: "numeric", month: "long" })} ${formatTime(start)}`;
              if (detail.slot?.window_end) {
                const end = new Date(detail.slot.window_end);
                if (!isNaN(end.getTime())) {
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

          const confirmation = createConfirmation({
            operation: "cancel_delivery",
            targetId: deliveryId,
            state: getDeliveryState(detail),
          });
          text += `\nConfirmation token: ${confirmation.token}\n`;
          text +=
            "Call cancel_delivery again with the same deliveryId and confirmationToken within 5 minutes.";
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

        await withDeliveryMutation(async () => {
          const current = await client.delivery.getDelivery(deliveryId);
          assertCancellationEligible(current);
          consumeConfirmation(confirmationToken, {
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
        logError("cancel_delivery", err);
        const message = publicErrorMessage(err);
        return {
          content: [
            { type: "text", text: `Failed to cancel delivery: ${message}` },
          ],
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
      description:
        "Get live tracking info for a delivery: driver name, ETA, and whether the driver is en route.",
      annotations: readOnlyAnnotations,
      inputSchema: z.object({
        deliveryId: externalIdSchema.describe("Delivery ID to track"),
      }),
      outputSchema: z.object({
        deliveryId: z.string(),
        eta: z.number().nullable(),
        driver: z.string().nullable(),
        enRoute: z.boolean().nullable(),
        partial: z.boolean(),
      }),
    },
    async ({ deliveryId }) => {
      try {
        await validateAuth();
        const client = getPicnicClient();

        // Fetch position and scenario in parallel
        const [position, scenario] = await Promise.allSettled([
          client.delivery.getDeliveryPosition(deliveryId),
          client.delivery.getDeliveryScenario(deliveryId),
        ]);

        const positionValue =
          position.status === "fulfilled" ? position.value : null;
        const positionComplete = Boolean(
          positionValue &&
            Number.isFinite(positionValue.eta) &&
            positionValue.eta_window?.start &&
            positionValue.eta_window.end &&
            !Number.isNaN(new Date(positionValue.eta).getTime()) &&
            !Number.isNaN(
              new Date(positionValue.eta_window.start).getTime(),
            ) &&
            !Number.isNaN(new Date(positionValue.eta_window.end).getTime()),
        );
        const driverName =
          scenario.status === "fulfilled"
            ? scenario.value?.driver?.name?.trim()
            : undefined;
        const scenarioComplete = Boolean(driverName);

        let text = `Tracking delivery ${deliveryId}\n\n`;

        // ETA from position
        if (position.status === "fulfilled" && positionValue) {
          const pos = positionValue;
          if (!pos.eta || !pos.eta_window?.start || !pos.eta_window.end) {
            text += `Position data incomplete.\n`;
          } else {
            try {
              const eta = new Date(pos.eta);
              const windowStart = new Date(pos.eta_window.start);
              const windowEnd = new Date(pos.eta_window.end);

              if (isNaN(eta.getTime()) || isNaN(windowStart.getTime()) || isNaN(windowEnd.getTime())) {
                text += `ETA: invalid date\n`;
              } else {
                text += `ETA: ${formatTime(eta)}\n`;
                text += `Window: ${formatTime(windowStart)}-${formatTime(windowEnd)}\n`;
              }
            } catch (err) {
              logError("track_delivery.position", err);
              text += `ETA: error parsing position data\n`;
            }
            text += `En route: ${pos.scenario_in_progress ? "Yes" : "No"}\n`;
          }
        } else if (position.status === "rejected") {
          const message = publicErrorMessage(position.reason);
          logError("track_delivery.position", position.reason);
          text += `Position data unavailable: ${message}\n`;
        } else {
          text += `Position data incomplete.\n`;
        }

        // Driver from scenario
        if (scenario.status === "fulfilled" && scenario.value?.driver) {
          const driver = scenario.value.driver;
          if (!driver.name) {
            text += `\nDriver info incomplete.\n`;
          } else {
            text += `\nDriver: ${driver.name}\n`;
          }
        } else if (scenario.status === "rejected") {
          const message = publicErrorMessage(scenario.reason);
          logError("track_delivery.scenario", scenario.reason);
          text += `Driver info unavailable: ${message}\n`;
        } else {
          text += `\nDriver info not available yet.\n`;
        }

        if (position.status === "rejected" && scenario.status === "rejected") {
          return {
            content: [
              {
                type: "text",
                text: `${text}\nCould not retrieve tracking data. The delivery may not be active or the ID is invalid.`,
              },
            ],
            isError: true,
          };
        }

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            deliveryId,
            eta: positionComplete ? positionValue!.eta : null,
            driver: driverName || null,
            enRoute:
              position.status === "fulfilled" && positionValue
                ? positionValue.scenario_in_progress
                : null,
            partial: !positionComplete || !scenarioComplete,
          },
        };
      } catch (err) {
        logError("track_delivery", err);
        const message = publicErrorMessage(err);
        return {
          content: [
            { type: "text", text: `Failed to track delivery: ${message}` },
          ],
          isError: true,
        };
      }
    },
  );
}
