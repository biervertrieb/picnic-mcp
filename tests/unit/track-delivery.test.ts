import { describe, it, expect, vi, beforeEach } from "vitest";
import { createTestServer } from "../mocks/test-server.js";

vi.mock("../../src/tools/client.js", () => ({
  getPicnicClient: vi.fn(),
  validateAuth: vi.fn().mockResolvedValue(undefined),
}));

const { getPicnicClient } = await import("../../src/tools/client.js");

import { registerTrackDelivery } from "../../src/tools/deliveries.js";

describe("track_delivery", () => {
  let server: ReturnType<typeof createTestServer>;
  let mockClient: any;

  beforeEach(() => {
    server = createTestServer();
    mockClient = {
      delivery: {
        getDeliveryPosition: vi.fn(),
        getDeliveryScenario: vi.fn(),
      },
    };
    (getPicnicClient as any).mockReturnValue(mockClient);

    registerTrackDelivery(server as any);
  });

  describe("successful tracking", () => {
    it("returns ETA, window, and driver info when both calls succeed", async () => {
      const eta = Date.now() + 30 * 60 * 1000;
      mockClient.delivery.getDeliveryPosition.mockResolvedValue({
        eta: eta,
        eta_window: {
          start: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
          end: new Date(Date.now() + 40 * 60 * 1000).toISOString(),
        },
        scenario_in_progress: true,
      });
      mockClient.delivery.getDeliveryScenario.mockResolvedValue({
        driver: {
          name: "Jan de Vries",
        },
      });

      const result = await server.callTool("track_delivery", { deliveryId: "del_123" });

      expect(result.isError).toBeUndefined();
      const text = result.content[0].text;
      expect(text).toContain("ETA");
      expect(text).toContain("Window");
      expect(text).toContain("En route: Yes");
      expect(text).toContain("Driver: Jan de Vries");
      expect((result as any).structuredContent.partial).toBe(false);
    });

    it("handles missing eta_window gracefully", async () => {
      mockClient.delivery.getDeliveryPosition.mockResolvedValue({
        eta: new Date().toISOString(),
        // Missing eta_window
        scenario_in_progress: false,
      });
      mockClient.delivery.getDeliveryScenario.mockResolvedValue(null);

      const result = await server.callTool("track_delivery", { deliveryId: "del_123" });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Position data incomplete");
      expect((result as any).structuredContent.partial).toBe(true);
    });

    it("handles invalid date formats in position data", async () => {
      mockClient.delivery.getDeliveryPosition.mockResolvedValue({
        eta: "not-a-date",
        eta_window: { start: "bad", end: "also-bad" },
        scenario_in_progress: false,
      });
      mockClient.delivery.getDeliveryScenario.mockResolvedValue(null);

      const result = await server.callTool("track_delivery", { deliveryId: "del_123" });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("ETA: invalid date");
      expect((result as any).structuredContent).toMatchObject({
        eta: null,
        partial: true,
      });
    });
  });

  describe("error handling", () => {
    it("returns error message when position call fails", async () => {
      mockClient.delivery.getDeliveryPosition.mockRejectedValue(new Error("timeout"));
      mockClient.delivery.getDeliveryScenario.mockResolvedValue({
        driver: { name: "Test Driver" },
      });

      const result = await server.callTool("track_delivery", { deliveryId: "del_123" });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Position data unavailable");
      expect(result.content[0].text).toContain("timed out");
    });

    it("returns error message when scenario call fails", async () => {
      mockClient.delivery.getDeliveryPosition.mockResolvedValue({
        eta: new Date().toISOString(),
        eta_window: { start: new Date().toISOString(), end: new Date().toISOString() },
        scenario_in_progress: false,
      });
      mockClient.delivery.getDeliveryScenario.mockRejectedValue(new Error("network error"));

      const result = await server.callTool("track_delivery", { deliveryId: "del_123" });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Driver info unavailable");
      expect(result.content[0].text).toContain("network error");
    });

    it("returns warning when both calls fail", async () => {
      mockClient.delivery.getDeliveryPosition.mockRejectedValue(new Error("timeout"));
      mockClient.delivery.getDeliveryScenario.mockRejectedValue(new Error("timeout"));

      const result = await server.callTool("track_delivery", { deliveryId: "del_123" });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Could not retrieve tracking data");
    });

    it("handles missing driver info gracefully", async () => {
      mockClient.delivery.getDeliveryPosition.mockResolvedValue({
        eta: new Date().toISOString(),
        eta_window: { start: new Date().toISOString(), end: new Date().toISOString() },
        scenario_in_progress: false,
      });
      mockClient.delivery.getDeliveryScenario.mockResolvedValue(null);

      const result = await server.callTool("track_delivery", { deliveryId: "del_123" });

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Driver info not available yet");
    });
  });
});
