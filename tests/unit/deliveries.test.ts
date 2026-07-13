import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  asMcpServer,
  createTestContext,
  createTestServer,
  structuredContent,
} from "../mocks/test-server.js";

import {
  registerCancelDelivery,
  registerGetCurrentOrderStatus,
  registerGetDeliveries,
  registerGetDeliveryDetails,
} from "../../src/tools/deliveries.js";

function createMockClient() {
  return {
    delivery: {
      getDeliveries: vi.fn(),
      getDelivery: vi.fn(),
      cancelDelivery: vi.fn(),
    },
  };
}

describe("deliveries", () => {
  let server: ReturnType<typeof createTestServer>;
  let mockClient: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createTestServer();
    mockClient = createMockClient();
    const context = createTestContext(mockClient);

    registerGetDeliveries(asMcpServer(server), context);
    registerGetCurrentOrderStatus(asMcpServer(server), context);
    registerGetDeliveryDetails(asMcpServer(server), context);
    registerCancelDelivery(asMcpServer(server), context);
  });

  describe("get_deliveries", () => {
    it("returns empty message when no deliveries found", async () => {
      mockClient.delivery.getDeliveries.mockResolvedValue([]);

      const result = await server.callTool("get_deliveries", {});

      expect(result.content[0].text).toBe("No deliveries found.");
    });

    it("sorts CURRENT deliveries first and filters invalid dates", async () => {
      mockClient.delivery.getDeliveries.mockResolvedValue([
        {
          status: "COMPLETED",
          delivery_id: "del_1",
          slot: null,
          delivery_time: { start: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(), end: new Date().toISOString() },
          eta2: null,
          orders: [{ total_price: 2500 }],
        },
        {
          status: "CURRENT",
          delivery_id: "del_2",
          slot: { window_start: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), window_end: "" },
          delivery_time: null,
          eta2: null,
          orders: [{ total_price: 3500 }],
        },
      ]);

      const result = await server.callTool("get_deliveries", {});

      expect(result.isError).toBeUndefined();
      // CURRENT should appear first
      const text = result.content[0].text;
      expect(text.indexOf("del_2")).toBeGreaterThanOrEqual(0);
      expect(text.indexOf("del_1")).toBeGreaterThanOrEqual(0);
      expect(text.indexOf("del_2")).toBeLessThan(text.indexOf("del_1"));
    });

    it("handles deliveries with invalid date formats", async () => {
      mockClient.delivery.getDeliveries.mockResolvedValue([
        {
          status: "CURRENT",
          delivery_id: "del_invalid",
          slot: { window_start: "not-a-date", window_end: "" },
          delivery_time: null,
          eta2: null,
          orders: [{ total_price: 0 }],
        },
      ]);

      const result = await server.callTool("get_deliveries", {});

      expect(result.isError).toBeUndefined();
      // Should handle gracefully without throwing
      expect(typeof result.content[0].text).toBe("string");
    });

    it("returns error when SDK throws", async () => {
      mockClient.delivery.getDeliveries.mockRejectedValue(new Error("auth expired"));

      const result = await server.callTool("get_deliveries", {});

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Failed to get deliveries");
    });
  });

  describe("get_current_order_status", () => {
    it("returns an empty status when there are no current orders", async () => {
      mockClient.delivery.getDeliveries.mockResolvedValue([]);

      const result = await server.callTool("get_current_order_status", {});

      expect(result.content[0].text).toBe("No current placed orders.");
      expect(structuredContent(result)).toEqual({
        totalDeliveries: 0,
        totalOrders: 0,
        deliveries: [],
      });
      expect(mockClient.delivery.getDeliveries).toHaveBeenCalledWith([
        "CURRENT",
      ]);
    });

    it("returns every current order grouped by delivery", async () => {
      mockClient.delivery.getDeliveries.mockResolvedValue([
        {
          delivery_id: "delivery_1",
          status: "CURRENT",
          slot: {
            window_start: "2026-07-13T20:10:00.000+02:00",
            window_end: "2026-07-13T22:00:00.000+02:00",
          },
          eta2: {
            start: "2026-07-13T20:44:00.000+02:00",
            end: "2026-07-13T21:04:00.000+02:00",
          },
          orders: [
            {
              id: "408-451-1407",
              status: "CURRENT",
              total_price: 5102,
              cancellation_time: null,
            },
            {
              id: "404-741-1923",
              status: "CURRENT",
              total_price: 697,
              cancellation_time: null,
            },
          ],
        },
      ]);

      const result = await server.callTool("get_current_order_status", {});
      const content = structuredContent(result);

      expect(result.content[0].text).toContain("408-451-1407: CURRENT");
      expect(result.content[0].text).toContain("Updated estimate");
      expect(content).toMatchObject({
        totalDeliveries: 1,
        totalOrders: 2,
      });
      const deliveries = content.deliveries as Array<Record<string, unknown>>;
      expect(deliveries[0]).toMatchObject({
        deliveryId: "delivery_1",
        status: "CURRENT",
        estimatedWindowStart: "2026-07-13T20:44:00.000+02:00",
        estimatedWindowEnd: "2026-07-13T21:04:00.000+02:00",
      });
    });
  });

  describe("get_delivery_details", () => {
    it("returns full details with delivery time for COMPLETED orders", async () => {
      mockClient.delivery.getDelivery.mockResolvedValue({
        status: "COMPLETED",
        delivery_time: {
          start: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
          end: new Date().toISOString(),
        },
        slot: null,
        orders: [
          {
            id: "order_1",
            total_price: 2500,
            checkout_total_price: undefined,
            total_savings: 0,
            deposit_breakdown: [],
            items: [
              {
                display_price: 2500,
                items: [
                  { id: "water", name: "Water", unit_quantity: "6 x 500 ml", price: 150, decorators: [] },
                  { id: "juice", name: "Juice", unit_quantity: "1 l", price: 200, decorators: [{ type: "QUANTITY", quantity: 2 }] },
                ],
              },
            ],
          },
        ],
        returned_containers: [],
      });

      const result = await server.callTool("get_delivery_details", { deliveryId: "del_1" });

      expect(result.isError).toBeUndefined();
      const text = result.content[0].text;
      expect(text).toContain("Delivery del_1");
      expect(text).toContain("Status: COMPLETED");
      expect(text).toContain("Water");
      expect(text).toContain("Juice");
      expect(text.match(/Line total:/g)).toHaveLength(1);
      const orders = structuredContent(result).orders as Array<
        Record<string, unknown>
      >;
      expect(orders[0].itemCount).toBe(3);
    });

    it("returns slot info for CURRENT deliveries", async () => {
      mockClient.delivery.getDelivery.mockResolvedValue({
        status: "CURRENT",
        delivery_time: null,
        slot: {
          window_start: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          window_end: new Date(Date.now() + 26 * 60 * 60 * 1000).toISOString(),
        },
        eta2: {
          start: "2026-07-13T20:44:00.000+02:00",
          end: "2026-07-13T21:04:00.000+02:00",
        },
        orders: [],
        returned_containers: [],
      });

      const result = await server.callTool("get_delivery_details", { deliveryId: "del_2" });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Slot");
      expect(result.content[0].text).toContain("Updated estimate");
      expect(structuredContent(result).estimatedWindow).toEqual({
        start: "2026-07-13T20:44:00.000+02:00",
        end: "2026-07-13T21:04:00.000+02:00",
      });
    });

    it("handles invalid date formats in delivery details", async () => {
      mockClient.delivery.getDelivery.mockResolvedValue({
        status: "CURRENT",
        delivery_time: null,
        slot: {
          window_start: "invalid-date",
          window_end: "also-invalid",
        },
        orders: [],
        returned_containers: [],
      });

      const result = await server.callTool("get_delivery_details", { deliveryId: "del_invalid" });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Slot date unavailable");
    });

    it("returns error when SDK throws", async () => {
      mockClient.delivery.getDelivery.mockRejectedValue(new Error("delivery not found"));

      const result = await server.callTool("get_delivery_details", { deliveryId: "del_nonexistent" });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Failed to get delivery details");
    });
  });

  describe("cancel_delivery", () => {
    const delivery = {
      status: "CURRENT",
      slot: {
        slot_id: "slot_1",
        window_start: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
        window_end: "",
        cut_off_time: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      },
      delivery_time: null,
      orders: [
        {
          id: "order_1",
          status: "CURRENT",
          cancellable: true,
          cancellation_time: null,
          total_price: 2500,
          items: [
            {
              display_price: 2500,
              items: [{ id: "milk", name: "Milk", unit_quantity: "", price: 2500, decorators: [] }],
            },
          ],
        },
      ],
    };

    function getConfirmationToken(text: string): string {
      const token = text.match(/Confirmation token: ([0-9a-f-]+)/)?.[1];
      if (!token) throw new Error("Confirmation token missing from response");
      return token;
    }

    it("shows a state-bound cancellation preview", async () => {
      mockClient.delivery.getDelivery.mockResolvedValue(delivery);

      const result = await server.callTool("cancel_delivery", { deliveryId: "del_1" });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Cancel delivery del_1");
      expect(result.content[0].text).toContain("Confirmation token:");
      expect(mockClient.delivery.cancelDelivery).not.toHaveBeenCalled();
    });

    it("rejects cancellation after the deadline", async () => {
      mockClient.delivery.getDelivery.mockResolvedValue({
        ...delivery,
        slot: {
          ...delivery.slot,
          cut_off_time: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
        },
      });

      const result = await server.callTool("cancel_delivery", { deliveryId: "del_2" });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("deadline");
      expect(result.content[0].text).not.toContain("Confirmation token:");
    });

    it("rejects a non-cancellable order", async () => {
      mockClient.delivery.getDelivery.mockResolvedValue({
        ...delivery,
        orders: [{ ...delivery.orders[0], cancellable: false }],
      });

      const result = await server.callTool("cancel_delivery", {
        deliveryId: "del_1",
      });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("not cancellable");
      expect(result.content[0].text).not.toContain("Confirmation token:");
    });

    it("executes cancellation when token and delivery state match", async () => {
      mockClient.delivery.getDelivery.mockResolvedValue(delivery);
      mockClient.delivery.cancelDelivery.mockResolvedValue(undefined);

      const preview = await server.callTool("cancel_delivery", {
        deliveryId: "del_1",
      });
      const confirmationToken = getConfirmationToken(preview.content[0].text);
      const result = await server.callTool("cancel_delivery", {
        deliveryId: "del_1",
        confirmationToken,
      });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Delivery del_1 has been cancelled");
      expect(mockClient.delivery.cancelDelivery).toHaveBeenCalledWith("del_1");
    });

    it("rejects cancellation when delivery becomes completed after preview", async () => {
      mockClient.delivery.getDelivery
        .mockResolvedValueOnce(delivery)
        .mockResolvedValueOnce({ ...delivery, status: "COMPLETED" });

      const preview = await server.callTool("cancel_delivery", {
        deliveryId: "del_1",
      });
      const confirmationToken = getConfirmationToken(preview.content[0].text);
      const result = await server.callTool("cancel_delivery", {
        deliveryId: "del_1",
        confirmationToken,
      });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("status COMPLETED");
      expect(mockClient.delivery.cancelDelivery).not.toHaveBeenCalled();
    });

    it("rejects cancellation when item quantities change after preview", async () => {
      mockClient.delivery.getDelivery
        .mockResolvedValueOnce(delivery)
        .mockResolvedValueOnce({
          ...delivery,
          orders: [
            {
              ...delivery.orders[0],
              items: [
                {
                  ...delivery.orders[0].items[0],
                  items: [
                    {
                      ...delivery.orders[0].items[0].items[0],
                      decorators: [{ type: "QUANTITY", quantity: 2 }],
                    },
                  ],
                },
              ],
            },
          ],
        });

      const preview = await server.callTool("cancel_delivery", {
        deliveryId: "del_1",
      });
      const confirmationToken = getConfirmationToken(preview.content[0].text);
      const result = await server.callTool("cancel_delivery", {
        deliveryId: "del_1",
        confirmationToken,
      });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("state changed");
      expect(mockClient.delivery.cancelDelivery).not.toHaveBeenCalled();
    });

    it("returns error when cancellation fails", async () => {
      mockClient.delivery.getDelivery.mockResolvedValue(delivery);
      mockClient.delivery.cancelDelivery.mockRejectedValue(new Error("already delivered"));

      const preview = await server.callTool("cancel_delivery", {
        deliveryId: "del_1",
      });
      const confirmationToken = getConfirmationToken(preview.content[0].text);
      const result = await server.callTool("cancel_delivery", {
        deliveryId: "del_1",
        confirmationToken,
      });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Failed to cancel delivery");
    });

    it("reconciles an ambiguous cancellation response", async () => {
      mockClient.delivery.getDelivery
        .mockResolvedValueOnce(delivery)
        .mockResolvedValueOnce(delivery)
        .mockResolvedValueOnce({
          ...delivery,
          status: "CANCELLED",
          orders: [
            {
              ...delivery.orders[0],
              status: "CANCELLED",
              cancellation_time: new Date().toISOString(),
            },
          ],
        });
      mockClient.delivery.cancelDelivery.mockRejectedValue(new Error("timeout"));

      const preview = await server.callTool("cancel_delivery", {
        deliveryId: "del_1",
      });
      const confirmationToken = getConfirmationToken(preview.content[0].text);
      const result = await server.callTool("cancel_delivery", {
        deliveryId: "del_1",
        confirmationToken,
      });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("has been cancelled");
      expect(mockClient.delivery.cancelDelivery).toHaveBeenCalledOnce();
    });
  });
});
