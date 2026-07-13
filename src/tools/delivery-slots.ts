import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../context.js";
import {
  formatDate,
  formatPrice,
  formatTime,
  logError,
  publicErrorMessage,
} from "./utility.js";
import {
  destructiveIdempotentAnnotations,
  readOnlyAnnotations,
} from "./annotations.js";
import { externalIdSchema } from "./schemas.js";

export function registerGetDeliverySlots(server: McpServer, context: AppContext) {
  server.registerTool(
    "get_delivery_slots",
    {
      title: "Get Delivery Slots",
      description:
        "List available delivery time slots with availability and minimum order values.",
      annotations: readOnlyAnnotations,
      inputSchema: z.object({}),
      outputSchema: z.object({
        total: z.number().int(),
        truncated: z.boolean(),
        slots: z.array(
          z.object({
            slotId: z.string(),
            windowStart: z.string(),
            windowEnd: z.string(),
            available: z.boolean(),
            selected: z.boolean(),
            reserved: z.boolean(),
            minimumOrderValue: z.number().optional(),
          }),
        ),
      }),
    },
    async () => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();
        const result = await client.cart.getDeliverySlots();

        let text = `Available delivery slots:\n\n`;

        if (result.delivery_slots.length === 0) {
          return {
            content: [{ type: "text", text: "No delivery slots available." }],
            structuredContent: { total: 0, truncated: false, slots: [] },
          };
        }

        for (const slot of result.delivery_slots.slice(0, 10)) {
          const start = new Date(slot.window_start);
          const end = new Date(slot.window_end);
          const status = slot.is_available ? "Available" : "Unavailable";
          const minOrder =
            slot.minimum_order_value !== undefined
              ? ` (min. order: ${formatPrice(slot.minimum_order_value)})`
              : "";

          const flags = [
            slot.selected ? "selected" : "",
            slot.reserved ? "reserved" : "",
            slot.unavailability_reason || "",
          ].filter(Boolean);

          if (isNaN(start.getTime()) || isNaN(end.getTime())) {
            text += `Invalid date — ${status}${minOrder}\n`;
            text += `  ID: ${slot.slot_id}${flags.length ? ` (${flags.join(", ")})` : ""}\n`;
            continue;
          }
          const day = formatDate(start, {
            weekday: "short",
            day: "numeric",
            month: "short",
          });
          const startTime = formatTime(start);
          const endTime = formatTime(end);

          text += `${day} ${startTime}-${endTime} — ${status}${minOrder}\n`;
          text += `  ID: ${slot.slot_id}${flags.length ? ` (${flags.join(", ")})` : ""}\n`;
        }

        if (result.delivery_slots.length > 10) {
          text += `\n... and ${result.delivery_slots.length - 10} more slots.`;
        }

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            total: result.delivery_slots.length,
            truncated: result.delivery_slots.length > 10,
            slots: result.delivery_slots.slice(0, 10).map((slot) => ({
              slotId: slot.slot_id,
              windowStart: slot.window_start,
              windowEnd: slot.window_end,
              available: slot.is_available,
              selected: slot.selected,
              reserved: slot.reserved,
              minimumOrderValue: slot.minimum_order_value,
            })),
          },
        };
      } catch (err) {
        logError("get_delivery_slots", err);
        const message = publicErrorMessage(err);
        return {
          content: [
            { type: "text", text: `Failed to get delivery slots: ${message}` },
          ],
          isError: true,
        };
      }
    },
  );
}

export function registerSetDeliverySlot(server: McpServer, context: AppContext) {
  server.registerTool(
    "set_delivery_slot",
    {
      title: "Set Delivery Slot",
      description:
        "Select a delivery slot by its ID. Use get_delivery_slots to find available slot IDs.",
      annotations: destructiveIdempotentAnnotations,
      inputSchema: z.object({
        slotId: externalIdSchema.describe(
          "Delivery slot ID from get_delivery_slots",
        ),
      }),
      outputSchema: z.object({
        slotId: z.string(),
        status: z.literal("selected"),
      }),
    },
    async ({ slotId }) => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();
        const cart = await context.mutations.withCart(async () => {
          try {
            return await client.cart.setDeliverySlot(slotId);
          } catch (error) {
            try {
              const current = await client.cart.getCart();
              if (current.selected_slot?.slot_id === slotId) return current;
            } catch {
              // Preserve the original mutation failure when reconciliation fails.
            }
            throw error;
          }
        });
        if (cart.selected_slot?.slot_id !== slotId) {
          throw new Error("Picnic did not select the requested delivery slot.");
        }

        return {
          content: [
            { type: "text", text: `Delivery slot ${slotId} selected.` },
          ],
          structuredContent: { slotId, status: "selected" as const },
        };
      } catch (err) {
        logError("set_delivery_slot", err);
        const message = publicErrorMessage(err);
        return {
          content: [
            { type: "text", text: `Failed to set delivery slot: ${message}` },
          ],
          isError: true,
        };
      }
    },
  );
}
