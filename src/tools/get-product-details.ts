import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getPicnicClient, validateAuth } from "./client.js";
import { sellingUnitIdSchema } from "./schemas.js";
import { formatPrice, logError } from "./utility.js";

export function registerGetProductDetails(server: McpServer) {
  server.registerTool(
    "get_product_details",
    {
      title: "Get Product Details",
      description:
        "Get full product details including brand, price, allergens, bundles, and similar products.",
      inputSchema: z.object({
        productId: sellingUnitIdSchema.describe(
          "Product ID from search_products, e.g. 's11295810'",
        ),
      }),
    },
    async ({ productId }) => {
      try {
        await validateAuth();
        const client = getPicnicClient();
        const details = await client.catalog.getProductDetails(productId);

        const price = formatPrice(details.displayPrice);
        const unitPrice = details.unitPrice ? ` (${details.unitPrice})` : "";

        let text = `${details.name}\n`;
        text += `${price}${unitPrice}\n`;
        if (details.brand) text += `Brand: ${details.brand}\n`;
        text += `Quantity: ${details.unitQuantity}\n`;
        if (details.allergens.length > 0)
          text += `Allergens: ${details.allergens.join(", ")}\n`;

        if (details.description) {
          text += `\nDescription:\n${details.description.trim()}\n`;
        }

        if (details.highlights.length > 0) {
          text += `\nHighlights: ${details.highlights.join(", ")}\n`;
        }

        if (details.bundles.length > 0) {
          text += `\nBundles:\n`;
          for (const b of details.bundles) {
            text += `  - ${b.quantity}x at ${formatPrice(b.pricePerUnit)} per unit\n`;
          }
        }

        if (details.similarProducts.length > 0) {
          text += `\nSimilar products:\n`;
          for (const s of details.similarProducts.slice(0, 5)) {
            text += `  - ${s.name} — ${formatPrice(s.displayPrice)} · ID: ${s.id}\n`;
          }
        }

        const infoSections = details.infoSections.filter((s) =>
          s.content.trim(),
        );
        if (infoSections.length > 0) {
          text += `\nDetails:\n`;
          for (const section of infoSections) {
            text += `\n${section.title}:\n${section.content.trim()}\n`;
          }
        }

        return { content: [{ type: "text", text }] };
      } catch (err) {
        logError("get_product_details", err);
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [
            { type: "text", text: `Failed to get product details: ${message}` },
          ],
          isError: true,
        };
      }
    },
  );
}
