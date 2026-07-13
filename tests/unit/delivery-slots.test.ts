import { describe, it, expect, vi, beforeEach } from "vitest";
import { createTestServer } from "../mocks/test-server.js";

vi.mock("../../src/tools/client.js", () => ({
  getPicnicClient: vi.fn(),
  validateAuth: vi.fn().mockResolvedValue(undefined),
}));

const { getPicnicClient } = await import("../../src/tools/client.js");

import { registerGetDeliverySlots, registerSetDeliverySlot } from "../../src/tools/delivery-slots.js";

describe("delivery slots", () => {
  let server: ReturnType<typeof createTestServer>;
  let mockClient: any;

  beforeEach(() => {
    server = createTestServer();
    mockClient = {
      cart: {
        getDeliverySlots: vi.fn(),
        setDeliverySlot: vi.fn(),
      },
    };
    (getPicnicClient as any).mockReturnValue(mockClient);

    registerGetDeliverySlots(server as any);
    registerSetDeliverySlot(server as any);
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
            window_start: future,
            is_available: true,
            minimum_order_value: 2500,
          },
          {
            window_start: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
            is_available: false,
            minimum_order_value: undefined,
          },
        ],
      });

      const result = await server.callTool("get_delivery_slots", {});

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Available delivery slots");
      // Should contain availability status
      expect(result.content[0].text).toMatch(/Available|Unavailable/);
    });

    it("handles invalid date formats gracefully", async () => {
      mockClient.cart.getDeliverySlots.mockResolvedValue({
        delivery_slots: [
          {
            window_start: "not-a-date",
            is_available: true,
          },
        ],
      });

      const result = await server.callTool("get_delivery_slots", {});

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("[Invalid slot date]");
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
      mockClient.cart.setDeliverySlot.mockResolvedValue(undefined);

      const result = await server.callTool("set_delivery_slot", { slotId: "slot_123" });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Delivery slot slot_123 selected");
    });

    it("returns error when SDK throws", async () => {
      mockClient.cart.setDeliverySlot.mockRejectedValue(new Error("slot not available"));

      const result = await server.callTool("set_delivery_slot", { slotId: "slot_invalid" });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Failed to set delivery slot");
    });
  });
});
