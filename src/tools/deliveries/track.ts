import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../../context.js";
import { normalizeUpstreamError } from "../../errors.js";
import { readOnlyAnnotations } from "../annotations.js";
import { externalIdSchema } from "../schemas.js";
import {
  formatTime,
  logError,
  publicErrorMessage,
  toolError,
} from "../utility.js";

export function registerTrackDelivery(server: McpServer, context: AppContext) {
  server.registerTool(
    "track_delivery",
    {
      title: "Track Delivery",
      description:
        "Get live tracking info for a delivery, including the updated delivery window, driver, ETA, and route state.",
      annotations: readOnlyAnnotations,
      inputSchema: z.object({
        deliveryId: externalIdSchema.describe("Delivery ID to track"),
      }),
      outputSchema: z.object({
        deliveryId: z.string(),
        eta: z.number().nullable(),
        windowStart: z.string().nullable(),
        windowEnd: z.string().nullable(),
        driver: z.string().nullable(),
        enRoute: z.boolean().nullable(),
        partial: z.boolean(),
      }),
    },
    async ({ deliveryId }) => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();

        const [position, scenario, delivery] = await Promise.allSettled([
          client.delivery.getDeliveryPosition(deliveryId),
          client.delivery.getDeliveryScenario(deliveryId),
          client.delivery.getDelivery(deliveryId),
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
        const fallbackStart =
          delivery.status === "fulfilled" && delivery.value?.eta2?.start
            ? delivery.value.eta2.start
            : null;
        const fallbackEnd =
          delivery.status === "fulfilled" && delivery.value?.eta2?.end
            ? delivery.value.eta2.end
            : null;
        const fallbackWindowComplete = Boolean(
          fallbackStart &&
            fallbackEnd &&
            !Number.isNaN(new Date(fallbackStart).getTime()) &&
            !Number.isNaN(new Date(fallbackEnd).getTime()),
        );
        const windowStart = positionComplete
          ? positionValue?.eta_window.start ?? null
          : fallbackWindowComplete
            ? fallbackStart
            : null;
        const windowEnd = positionComplete
          ? positionValue?.eta_window.end ?? null
          : fallbackWindowComplete
            ? fallbackEnd
            : null;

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

              if (Number.isNaN(eta.getTime()) || Number.isNaN(windowStart.getTime()) || Number.isNaN(windowEnd.getTime())) {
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
          const message = publicErrorMessage(
            normalizeUpstreamError(position.reason),
          );
          logError("track_delivery.position", position.reason);
          text += `Position data unavailable: ${message}\n`;
        } else {
          text += `Position data incomplete.\n`;
        }

        if (
          !positionComplete &&
          fallbackWindowComplete &&
          fallbackStart &&
          fallbackEnd
        ) {
          text += `Updated window: ${formatTime(new Date(fallbackStart))}-${formatTime(new Date(fallbackEnd))}\n`;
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
          const message = publicErrorMessage(
            normalizeUpstreamError(scenario.reason),
          );
          logError("track_delivery.scenario", scenario.reason);
          text += `Driver info unavailable: ${message}\n`;
        } else {
          text += `\nDriver info not available yet.\n`;
        }

        if (
          position.status === "rejected" &&
          scenario.status === "rejected" &&
          !fallbackWindowComplete
        ) {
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
            eta: positionComplete ? positionValue?.eta ?? null : null,
            windowStart,
            windowEnd,
            driver: driverName || null,
            enRoute:
              position.status === "fulfilled" && positionValue
                ? positionValue.scenario_in_progress
                : null,
            partial: !positionComplete || !scenarioComplete,
          },
        };
      } catch (err) {
        return toolError("track_delivery", "Failed to track delivery", err);
      }
    },
  );
}
