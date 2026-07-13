import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getPicnicClient, validateAuth } from "./client.js";
import { formatPrice, logError } from "./utility.js";
import { withCartMutation } from "./mutation-coordinator.js";
import { additiveAnnotations, readOnlyAnnotations } from "./annotations.js";

export function registerGetDeliverySlots(server: McpServer) {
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
        await validateAuth();
        const client = getPicnicClient();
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
          if (isNaN(start.getTime()) || isNaN(end.getTime())) {
            text += `[Invalid slot date]\n`;
            continue;
          }
          const day = start.toLocaleDateString("nl-NL", {
            weekday: "short",
            day: "numeric",
            month: "short",
          });
          const startTime = start.toLocaleTimeString("nl-NL", {
            hour: "2-digit",
            minute: "2-digit",
          });
          const endTime = end.toLocaleTimeString("nl-NL", {
            hour: "2-digit",
            minute: "2-digit",
          });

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
        const message = err instanceof Error ? err.message : String(err);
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

export function registerSetDeliverySlot(server: McpServer) {
  server.registerTool(
    "set_delivery_slot",
    {
      title: "Set Delivery Slot",
      description:
        "Select a delivery slot by its ID. Use get_delivery_slots to find available slot IDs.",
      annotations: additiveAnnotations,
      inputSchema: z.object({
        slotId: z.string().describe("Delivery slot ID from get_delivery_slots"),
      }),
      outputSchema: z.object({
        slotId: z.string(),
        status: z.literal("selected"),
      }),
    },
    async ({ slotId }) => {
      try {
        await validateAuth();
        const client = getPicnicClient();
        const cart = await withCartMutation(() =>
          client.cart.setDeliverySlot(slotId),
        );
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
        const message = err instanceof Error ? err.message : String(err);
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
