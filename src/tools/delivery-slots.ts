import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getPicnicClient, validateAuth } from "./client.js";
import { formatPrice, logError } from "./utility.js";

export function registerGetDeliverySlots(server: McpServer) {
  server.registerTool(
    "get_delivery_slots",
    {
      title: "Get Delivery Slots",
      description:
        "List available delivery time slots with availability and minimum order values.",
      inputSchema: z.object({}),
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
          };
        }

        for (const slot of result.delivery_slots.slice(0, 10)) {
          const date = new Date(slot.window_start);
          if (isNaN(date.getTime())) {
            text += `[Invalid slot date]\n`;
            continue;
          }
          const day = date.toLocaleDateString("nl-NL", {
            weekday: "short",
            day: "numeric",
            month: "short",
          });
          const time = date.toLocaleTimeString("nl-NL", {
            hour: "2-digit",
            minute: "2-digit",
          });

          const status = slot.is_available ? "Available" : "Unavailable";
          const minOrder =
            slot.minimum_order_value !== undefined
              ? ` (min. order: ${formatPrice(slot.minimum_order_value)})`
              : "";

          text += `${day} ${time} — ${status}${minOrder}\n`;
        }

        if (result.delivery_slots.length > 10) {
          text += `\n... and ${result.delivery_slots.length - 10} more slots.`;
        }

        return { content: [{ type: "text", text }] };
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
      inputSchema: z.object({
        slotId: z.string().describe("Delivery slot ID from get_delivery_slots"),
      }),
    },
    async ({ slotId }) => {
      try {
        await validateAuth();
        const client = getPicnicClient();
        await client.cart.setDeliverySlot(slotId);

        return {
          content: [
            { type: "text", text: `Delivery slot ${slotId} selected.` },
          ],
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
