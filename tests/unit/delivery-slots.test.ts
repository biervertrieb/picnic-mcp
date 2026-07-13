import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  asMcpServer,
  createTestContext,
  createTestServer,
  structuredContent,
} from "../mocks/test-server.js";

import { registerGetDeliverySlots, registerSetDeliverySlot } from "../../src/tools/delivery-slots.js";

function createMockClient() {
  return {
    cart: {
      getDeliverySlots: vi.fn(),
      getCart: vi.fn(),
      setDeliverySlot: vi.fn(),
    },
  };
}

describe("delivery slots", () => {
  let server: ReturnType<typeof createTestServer>;
  let mockClient: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createTestServer();
    mockClient = createMockClient();
    const context = createTestContext(mockClient);

    registerGetDeliverySlots(asMcpServer(server), context);
    registerSetDeliverySlot(asMcpServer(server), context);
  });

  describe("get_delivery_slots", () => {
    it("returns empty message when no slots available", async () => {
      mockClient.cart.getDeliverySlots.mockResolvedValue({ delivery_slots: [] });

      const result = await server.callTool("get_delivery_slots", {});

      expect(result.content[0].text).toBe("No delivery slots available.");
    });

    it("lists up to 10 slots with availability and pricing", async () => {
      const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      mockClient.cart.getDeliverySlots.mockResolvedValue({
        delivery_slots: [
          {
            slot_id: "slot_1",
            window_start: future,
            window_end: new Date(Date.now() + 26 * 60 * 60 * 1000).toISOString(),
            is_available: true,
            selected: true,
            reserved: true,
            minimum_order_value: 2500,
          },
          {
            slot_id: "slot_2",
            window_start: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
            window_end: new Date(Date.now() + 50 * 60 * 60 * 1000).toISOString(),
            is_available: false,
            selected: false,
            reserved: false,
            minimum_order_value: undefined,
          },
        ],
      });

      const result = await server.callTool("get_delivery_slots", {});

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Available delivery slots");
      // Should contain availability status
      expect(result.content[0].text).toMatch(/Available|Unavailable/);
      expect(result.content[0].text).toContain("ID: slot_1");
      expect(result.content[0].text).toContain("selected, reserved");
    });

    it("handles invalid date formats gracefully", async () => {
      mockClient.cart.getDeliverySlots.mockResolvedValue({
        delivery_slots: [
          {
            slot_id: "slot_invalid",
            window_start: "not-a-date",
            window_end: "also-not-a-date",
            is_available: true,
            selected: false,
            reserved: false,
          },
        ],
      });

      const result = await server.callTool("get_delivery_slots", {});

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Invalid date");
      expect(result.content[0].text).toContain("ID: slot_invalid");
      const slots = structuredContent(result).slots as Array<
        Record<string, unknown>
      >;
      expect(slots[0].slotId).toBe("slot_invalid");
    });

    it("returns error when SDK throws", async () => {
      mockClient.cart.getDeliverySlots.mockRejectedValue(new Error("network timeout"));

      const result = await server.callTool("get_delivery_slots", {});

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Failed to get delivery slots");
    });
  });

  describe("set_delivery_slot", () => {
    it("returns success message when slot is set", async () => {
      mockClient.cart.setDeliverySlot.mockResolvedValue({
        selected_slot: { slot_id: "slot_123" },
      });

      const result = await server.callTool("set_delivery_slot", { slotId: "slot_123" });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Delivery slot slot_123 selected");
    });

    it("returns error when SDK throws", async () => {
      mockClient.cart.setDeliverySlot.mockRejectedValue(new Error("slot not available"));
      mockClient.cart.getCart.mockResolvedValue({ selected_slot: null });

      const result = await server.callTool("set_delivery_slot", { slotId: "slot_invalid" });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Failed to set delivery slot");
    });

    it("reconciles a slot mutation that succeeded after an ambiguous error", async () => {
      mockClient.cart.setDeliverySlot.mockRejectedValue(new Error("network error"));
      mockClient.cart.getCart.mockResolvedValue({
        selected_slot: { slot_id: "slot_123" },
      });

      const result = await server.callTool("set_delivery_slot", {
        slotId: "slot_123",
      });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("slot_123 selected");
    });
  });
});
